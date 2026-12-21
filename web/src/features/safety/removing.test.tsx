import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';

beforeEach(() => server.use(...signedInHandlers()));

describe('taking someone out of a space', () => {
  it('a keeper removes someone from their space, with a reason for the team', async () => {
    db.spaces.find((s) => s.id === 'night')!.canEdit = true;
    const remove = vi.spyOn(api, 'removeFromSpace');
    renderApp('/out-there');
    const c = (await screen.findByText(/It has not stopped raining/)).closest('article') as HTMLElement;
    await userEvent.click(within(c).getByRole('button', { name: 'More for Amina’s post' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Amina’s post' })).getByRole('button', { name: 'Remove Amina from Night owls' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remove Amina from Night owls?' });
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'Why, for the Niamind team (optional)' }), 'Third time.');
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

  it('the person removed can ask the team to look, once', async () => {
    db.spaces.find((s) => s.id === 'money')!.removed = 'removed';
    renderApp('/space/money');
    expect(await screen.findByText('You were removed from this space.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ask the team to look at this' }));
    const sheet = await screen.findByRole('dialog', { name: 'Ask the team to look at this' });
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'Add a few words (optional)' }), 'It was a joke between friends.');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('The Niamind team is looking at it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask the team to look at this' })).toBeNull();
  });
});

describe('the team', () => {
  it('sees removals people asked about, and lets them back or keeps them out', async () => {
    const calls: string[] = [];
    let list = [
      {
        space: 'night', space_title: 'Night owls', person: { id: 'a1', name: 'Amina', handle: '@amina' }, by: { id: 'k1', name: 'Kito', handle: '@kito' },
        note: 'Third time.', appeal: 'It was a joke.', removed_at: '2026-12-20T10:00:00Z', appealed_at: '2026-12-20T12:00:00Z',
      },
    ];
    server.use(
      ...signedInHandlers({ is_staff: true }),
      http.get(`${API}/v1/admin/reports`, () =>
        HttpResponse.json([
          { kind: 'person', id: 'a1', reasons: ['Unkind or bullying'], danger: false, count: 1, excerpt: '', place: '', person: { id: 'a1', name: 'Amina', handle: '@amina' }, notes: [], held: false, first_at: '2026-12-20T10:00:00Z', reporters: [], from_keeper: true },
        ]),
      ),
      http.get(`${API}/v1/admin/removals`, () => HttpResponse.json(list)),
      http.post(`${API}/v1/admin/removals/:space/:person/:action`, ({ params }) => {
        calls.push(`${String(params.action)} ${String(params.space)} ${String(params.person)}`);
        list = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/team');
    const reports = await screen.findByRole('region', { name: /Reports/ });
    expect(await within(reports).findByText('From a keeper')).toBeInTheDocument();
    expect(await within(reports).findByText('“It was a joke.”')).toBeInTheDocument();
    expect(within(reports).getByText(/By Kito \(@kito\)/)).toBeInTheDocument();
    await userEvent.click(within(reports).getByRole('button', { name: 'Let them back' }));
    await waitFor(() => expect(calls).toEqual(['undo night a1']));
    await waitFor(() => expect(within(reports).queryByText('Removals to look at')).toBeNull());
  });
});
