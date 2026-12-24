import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { ME } from '@/mocks/data';
import { useCreate } from '@/features/create/createStore';

beforeEach(() => {
  server.use(...signedInHandlers());
  useCreate.getState().closeAll();
});

describe('taking someone out of a space', () => {
  it('a keeper removes someone from their space, with a reason only keepers see', async () => {
    db.spaces.find((s) => s.id === 'night')!.canEdit = true;
    const remove = vi.spyOn(api, 'removeFromSpace');
    renderApp('/out-there');
    const c = (await screen.findByText(/It has not stopped raining/)).closest('article') as HTMLElement;
    await userEvent.click(within(c).getByRole('button', { name: 'More for Amina’s post' }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Amina’s post' })).getByRole('button', {
        name: 'Remove Amina from Night owls',
      }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Remove Amina from Night owls?' });
    await userEvent.type(
      within(sheet).getByRole('textbox', { name: 'Why, just for the keepers (optional)' }),
      'Third time.',
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('night', 'amina', 'Third time.'));
    expect(await screen.findByText('Amina is out of Night owls.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/It has not stopped raining/)).toBeNull());
  });

  it('is not offered in spaces you don’t look after', async () => {
    renderApp('/out-there');
    const c = (await screen.findByText(/It has not stopped raining/)).closest('article') as HTMLElement;
    await userEvent.click(within(c).getByRole('button', { name: 'More for Amina’s post' }));
    const menu = await screen.findByRole('dialog', { name: 'Amina’s post' });
    expect(within(menu).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('can ask from Find a space too, where the pop-up is', async () => {
    const money = db.spaces.find((s) => s.id === 'money')!;
    const before = { ...money };
    money.removed = 'removed';
    renderApp('/spaces');
    await screen.findByRole('heading', { name: 'Find a space' });
    act(() => useCreate.getState().previewJoin(before)); // lists don't say you were removed; the space itself does
    const box = await screen.findByRole('dialog', { name: money.title });
    await userEvent.click(await within(box).findByRole('button', { name: 'Ask to come back' }));
    expect(within(box).queryByRole('button', { name: /join/i })).toBeNull();
    const ask = await screen.findByRole('dialog', { name: `Ask the keepers of ${money.title}` });
    await userEvent.click(within(ask).getByRole('button', { name: 'Send' }));
    expect(await within(box).findByText('You asked to come back. The keepers will answer.')).toBeInTheDocument();
  });

  it('the person removed can ask the keepers to come back, once', async () => {
    const money = db.spaces.find((s) => s.id === 'money')!;
    money.removed = 'removed';
    renderApp('/space/money');
    expect(await screen.findByText('You were removed from this space.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ask to come back' }));
    const sheet = await screen.findByRole('dialog', { name: `Ask the keepers of ${money.title}` });
    await userEvent.type(
      within(sheet).getByRole('textbox', { name: 'Add a few words (optional)' }),
      'It was a joke between friends.',
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('You asked to come back. The keepers will answer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask to come back' })).toBeNull();
  });
});

describe('keepers answering', () => {
  const ask = {
    person: { id: 'brian', name: 'Brian', handle: '@brian', avatar: ME.avatar },
    words: 'I was having a rough week.',
    reason: 'Kept mocking posts',
    removedAt: '2026-12-03T10:00:00Z',
  };

  it('see who asked on the space page, and let them back in', async () => {
    const night = db.spaces.find((s) => s.id === 'night')!;
    night.canEdit = true;
    night.asking = [ask];
    const answer = vi.spyOn(api, 'answerAsking');
    renderApp('/out-there?space=night');
    expect(await screen.findByText('Brian asked to come back')).toBeInTheDocument();
    expect(screen.getByText('“I was having a rough week.”')).toBeInTheDocument();
    expect(screen.getByText(/Kept mocking posts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Let back in' }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith('night', 'brian', true));
    await waitFor(() => expect(screen.queryByText('Brian asked to come back')).toBeNull());
  });

  it('say no only after making sure', async () => {
    const night = db.spaces.find((s) => s.id === 'night')!;
    night.canEdit = true;
    night.asking = [ask];
    const answer = vi.spyOn(api, 'answerAsking');
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'No' }));
    const sure = await screen.findByRole('dialog', { name: 'Say no to Brian?' });
    expect(answer).not.toHaveBeenCalled();
    await userEvent.click(within(sure).getByRole('button', { name: 'Say no' }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith('night', 'brian', false));
  });

  it('shows nothing to people who don’t look after the space', async () => {
    db.spaces.find((s) => s.id === 'night')!.asking = [ask];
    renderApp('/out-there?space=night');
    await screen.findByRole('heading', { name: 'Night owls', level: 1 });
    expect(screen.queryByText('Brian asked to come back')).toBeNull();
  });
});

describe('the team’s Handled list', () => {
  it('undoes a removal and a suspension', async () => {
    const calls: string[] = [];
    const base = {
      reasons: ['Unkind or bullying'],
      danger: false,
      count: 1,
      place: '',
      notes: [],
      held: false,
      first_at: '2026-12-19T10:00:00Z',
      reporters: [],
    };
    let handled = [
      {
        ...base,
        kind: 'post',
        id: 'p1',
        excerpt: 'A post that was fine',
        person: { id: 'a1', name: 'Amina', handle: '@amina' },
        status: 'removed',
        handled_at: '2026-12-21T09:00:00Z',
        undo: 'put_back',
      },
      {
        ...base,
        kind: 'person',
        id: 'k1',
        excerpt: 'Kito',
        person: { id: 'k1', name: 'Kito', handle: '@kito' },
        status: 'suspended',
        handled_at: '2026-12-20T09:00:00Z',
        undo: 'lift',
      },
      {
        ...base,
        kind: 'comment',
        id: 'c1',
        excerpt: 'old',
        person: { id: 'a1', name: 'Amina', handle: '@amina' },
        status: 'kept',
        handled_at: '2026-12-18T09:00:00Z',
        undo: null,
      },
    ];
    server.use(
      ...signedInHandlers({ is_staff: true }),
      http.get(`${API}/v1/admin/reports`, () => HttpResponse.json([])),
      http.get(`${API}/v1/admin/reports/handled`, () => HttpResponse.json(handled)),
      http.post(`${API}/v1/admin/reports/:kind/:id/:how`, ({ params }) => {
        calls.push(`${String(params.how)} ${String(params.id)}`);
        handled = handled.map((g) => (g.id === params.id ? { ...g, status: 'kept', undo: null } : g));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/team/reports');
    const box = await screen.findByRole('region', { name: 'Handled' });
    const items = await within(box).findAllByRole('listitem');
    expect(items.map((li) => li.textContent?.slice(0, 14))).toEqual([
      'RemovedPost · ',
      'SuspendedPerso',
      'Nothing wrongC',
    ]);
    await userEvent.click(within(box).getByRole('button', { name: 'Put it back' }));
    await userEvent.click(within(box).getByRole('button', { name: 'Lift suspension' }));
    await waitFor(() => expect(calls).toEqual(['put-back p1', 'lift k1']));
    await waitFor(() => expect(within(box).queryByRole('button', { name: 'Put it back' })).toBeNull());
  });
});
