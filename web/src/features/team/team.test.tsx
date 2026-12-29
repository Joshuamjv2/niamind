import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { START_FACE } from '@/ui';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

const SPACE = {
  id: 'quiet-readers',
  title: 'Quiet readers',
  initial: 'Q',
  colour: '#FFF1C7',
  about: 'Books, slowly, with tea and no pressure to finish anything.',
  status: 'open',
  joined: false,
  mine: true,
  live: false,
  fresh: false,
  rules: [],
  cover: null,
  photos: [],
  keepers: [{ name: 'Amara', handle: '@amara' }],
  can_edit: true,
  can_delete: true,
  member_count: 12,
  post_count: 40,
};

const KITO = { id: 'k', name: 'Kito', handle: '@kito', avatar: START_FACE };

function teamHandlers(calls: string[]) {
  let keepers = [...SPACE.keepers];
  let gone = false;
  let team = [{ name: 'Quiet Fox', handle: '@quiet_fox', you: true }];
  return [
    ...signedInHandlers({ is_staff: true }),
    http.get(`${API}/v1/admin/team`, () => HttpResponse.json(team)),
    http.post(`${API}/v1/admin/team`, async ({ request }) => {
      const { handle } = (await request.json()) as { handle: string };
      calls.push(`team add ${handle}`);
      team = [...team, { name: 'Kito', handle: `@${handle}`, you: false }];
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API}/v1/admin/team/:handle`, ({ params }) => {
      calls.push(`team remove ${String(params.handle)}`);
      team = team.filter((m) => m.handle !== `@${String(params.handle)}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API}/v1/admin/people`, () => HttpResponse.json([])),
    http.get(`${API}/v1/admin/approving`, () => HttpResponse.json({ on: true })),
    http.get(`${API}/v1/admin/spaces`, () => HttpResponse.json(gone ? [] : [{ ...SPACE, keepers }])),
    http.post(`${API}/v1/admin/spaces/:slug/keepers`, async ({ request }) => {
      const { handle } = (await request.json()) as { handle: string };
      calls.push(`add ${handle}`);
      if (handle === 'nobody')
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Nobody has that handle.', details: {} } },
          { status: 404 },
        );
      keepers = [...keepers, { name: 'Kito', handle: `@${handle}` }];
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API}/v1/admin/spaces/:slug/keepers/:handle`, ({ params }) => {
      calls.push(`remove ${String(params.handle)}`);
      keepers = keepers.filter((k) => k.handle !== `@${String(params.handle)}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API}/v1/spaces/:slug`, ({ params }) => {
      calls.push(`delete ${String(params.slug)}`);
      gone = true;
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

describe('the team page', () => {
  it('finds people, suspends one, and deletes an account once its handle is typed', async () => {
    const calls: string[] = [];
    let suspended = false;
    server.use(
      http.get(`${API}/v1/admin/people`, ({ request }) =>
        HttpResponse.json(
          (new URL(request.url).searchParams.get('q') ?? 'kito') === 'kito' && !calls.includes('delete kito')
            ? [
                {
                  person: { ...KITO, handle: '@kito' },
                  joined: '2026-03-02T10:00:00Z',
                  posts: 4,
                  spaces: 3,
                  reports: 1,
                  upheld: 0,
                  on_team: false,
                  suspended,
                },
              ]
            : [],
        ),
      ),
      http.post(`${API}/v1/admin/people/:handle/:what`, ({ params }) => {
        calls.push(`${String(params.what)} ${String(params.handle)}`);
        suspended = params.what === 'suspend';
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${API}/v1/admin/people/:handle`, ({ params }) => {
        calls.push(`delete ${String(params.handle)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      ...teamHandlers(calls),
    );
    renderApp('/team/people');
    expect(await screen.findByRole('button', { name: /Kito/ })).toBeInTheDocument(); // everyone, before you search
    const field = await screen.findByRole('searchbox', { name: 'Find someone' });
    await userEvent.type(field, 'nobody');
    expect(await screen.findByText('Nobody called “nobody”')).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '@kito');
    await userEvent.click(await screen.findByRole('button', { name: /Kito/ }));
    const card = async () => within(await screen.findByRole('dialog', { name: 'Kito' }));
    expect((await card()).getByText(/3 spaces · 4 posts/)).toHaveTextContent('1 report, nothing wrong');
    await userEvent.click((await card()).getByRole('button', { name: 'Suspend' }));
    await userEvent.click((await card()).getByRole('button', { name: 'Yes, suspend' }));
    await userEvent.click(await (await card()).findByRole('button', { name: 'Lift suspension' }));
    await (await card()).findByRole('button', { name: 'Suspend' });
    await userEvent.click((await card()).getByRole('button', { name: 'Delete' }));
    const sure = (await card()).getByRole('alertdialog', { name: 'Delete Kito’s account?' });
    expect(within(sure).getByRole('button', { name: 'Delete' })).toBeDisabled();
    await userEvent.type(within(sure).getByRole('textbox'), '@kito');
    await userEvent.click(within(sure).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls).toEqual(['suspend kito', 'lift kito', 'delete kito']));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Kito/ })).toBeNull());
  });

  it('approves a space, says no to another, and can stop asking altogether', async () => {
    const calls: unknown[] = [];
    const waiting = (id: string, title: string, at: string) => ({
      ...SPACE,
      id,
      title,
      status: 'waiting',
      started_by: KITO,
      asked_at: at,
    });
    let spaces = [
      waiting('football', 'Football at 2am', '2026-12-20T10:00:00Z'),
      waiting('bakers', 'Sunday bakers', '2026-12-19T10:00:00Z'),
      SPACE,
    ];
    const answer = (id: string) => (spaces = spaces.filter((s) => s.id !== id));
    server.use(
      http.get(`${API}/v1/admin/spaces`, () => HttpResponse.json(spaces)),
      http.post(`${API}/v1/admin/spaces/:slug/approve`, ({ params }) => {
        calls.push(`yes ${String(params.slug)}`);
        answer(String(params.slug));
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(`${API}/v1/admin/spaces/:slug/say-no`, async ({ params, request }) => {
        calls.push(await request.json());
        answer(String(params.slug));
        return new HttpResponse(null, { status: 204 });
      }),
      http.put(`${API}/v1/admin/approving`, async ({ request }) => {
        const body = await request.json();
        calls.push(body);
        return HttpResponse.json(body as object);
      }),
      ...teamHandlers([]),
    );
    renderApp('/team');
    await userEvent.click(await screen.findByRole('link', { name: /Spaces to approve.*Football at 2am.*2/ }));
    const names = (await within(await screen.findByRole('main')).findAllByRole('heading', { level: 2 })).map(
      (h) => h.textContent,
    );
    expect(names).toEqual(['Sunday bakers', 'Football at 2am']); // the longest wait first
    const card = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!);
    expect(card('Sunday bakers').getByText('Kito')).toBeInTheDocument();
    await userEvent.click(card('Sunday bakers').getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sunday bakers' })).toBeNull());

    await userEvent.click(card('Football at 2am').getByRole('button', { name: 'Say no' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Say no to Football at 2am?' }));
    expect(sheet.getByRole('button', { name: 'Say no' })).toBeDisabled(); // it needs a reason
    await userEvent.click(sheet.getByRole('button', { name: 'Needs a clearer name' }));
    await userEvent.type(sheet.getByRole('textbox', { name: 'Add a few words' }), 'Any league?');
    await userEvent.click(sheet.getByRole('button', { name: 'Say no' }));
    expect(await screen.findByText('Nothing waiting')).toBeInTheDocument();

    const ask = screen.getByRole('switch', { name: 'Approve new spaces and names first' });
    expect(ask).toBeChecked();
    await userEvent.click(ask);
    await waitFor(() => expect(ask).not.toBeChecked());
    expect(calls).toEqual(['yes bakers', { reason: 'name', words: 'Any league?' }, { on: false }]);
  });

  it('answers a new name for a space', async () => {
    const calls: unknown[] = [];
    let spaces = [{ ...SPACE, new_title: 'Kitchen table', renamed_by: KITO, renamed_at: '2026-12-20T10:00:00Z' }];
    server.use(
      http.get(`${API}/v1/admin/spaces`, () => HttpResponse.json(spaces)),
      http.post(`${API}/v1/admin/spaces/:slug/name/:answer`, async ({ params, request }) => {
        calls.push([params.answer, await request.json()]);
        spaces = [{ ...SPACE, title: 'Kitchen table' } as never];
        return new HttpResponse(null, { status: 204 });
      }),
      ...teamHandlers([]),
    );
    renderApp('/team');
    await userEvent.click(await screen.findByRole('link', { name: /Spaces to approve.*Kitchen table.*1/ }));
    const names = within(await screen.findByRole('region', { name: 'New names' }));
    expect(names.getByText(SPACE.title)).toBeInTheDocument();
    await userEvent.click(names.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Nothing waiting')).toBeInTheDocument();
    expect(calls).toEqual([['approve', { name: 'Kitchen table' }]]);
  });

  it('sets up Niamind’s own accounts, and never asks for a password', async () => {
    const calls: unknown[] = [];
    let ready = false;
    server.use(
      ...teamHandlers([]),
      http.get(`${API}/v1/admin/team/accounts`, () =>
        HttpResponse.json([
          { handle: '@niamind', name: 'Niamind team', ready },
          { handle: '@niamindhq', name: 'Niamind', ready: true },
        ]),
      ),
      http.get(`${API}/v1/admin/team/accounts/pretending`, () =>
        HttpResponse.json([{ handle: '@john_22', name: 'Niamind Team' }]),
      ),
      http.post(`${API}/v1/admin/team/accounts`, async ({ request }) => {
        const body = (await request.json()) as { email: string };
        calls.push(body);
        if (body.email === 'used@niamind.com')
          return HttpResponse.json(
            {
              error: {
                code: 'email_taken',
                message: 'That email already has an account. Use another one.',
                details: {},
              },
            },
            { status: 409 },
          );
        ready = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/team/us');
    const box = await screen.findByRole('region', { name: 'Niamind’s own accounts' });
    await userEvent.click(await within(box).findByRole('button', { name: 'Set up @niamind' }));
    expect(within(box).queryByRole('button', { name: 'Set up @niamindhq' })).toBeNull();
    expect(box.querySelector('input[type=password]')).toBeNull();
    expect(await within(box).findByText('@john_22')).toBeInTheDocument();
    const email = within(box).getByRole('textbox', { name: 'Email' });
    await userEvent.type(email, 'used@niamind.com');
    await userEvent.click(within(box).getByRole('button', { name: 'Save' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('That email already has an account.');
    await userEvent.clear(email);
    await userEvent.type(email, 'hello@niamind.com');
    await userEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(box).queryByRole('button', { name: 'Set up @niamind' })).toBeNull());
    expect(calls.at(-1)).toEqual({ handle: '@niamind', name: 'Niamind team', email: 'hello@niamind.com' });
  });

  it('adds people to the team and takes them off', async () => {
    const calls: string[] = [];
    server.use(...teamHandlers(calls));
    renderApp('/team/us');
    const people = await screen.findByRole('region', { name: 'On the team' });
    expect(await within(people).findByText('@quiet_fox')).toBeInTheDocument();
    // alone on the team: no way to leave it
    expect(within(people).queryByRole('button', { name: 'Leave the team' })).not.toBeInTheDocument();
    await userEvent.type(within(people).getByRole('combobox', { name: 'Someone to add to the team' }), '@kito');
    await userEvent.click(within(people).getByRole('button', { name: 'Add' }));
    expect(await within(people).findByText('@kito')).toBeInTheDocument();
    await userEvent.click(within(people).getByRole('button', { name: 'Remove' }));
    await userEvent.click(within(within(people).getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(within(people).queryByText('@kito')).not.toBeInTheDocument());
    expect(calls).toEqual(['team add kito', 'team remove kito']);
  });

  it('is linked from Settings for the team only', async () => {
    server.use(...teamHandlers([]));
    renderApp('/settings');
    await userEvent.click(await screen.findByRole('link', { name: 'Open the team page' }));
    expect(await screen.findByRole('heading', { name: 'Niamind team' })).toBeInTheDocument();
  });

  it('is not there for anyone else', async () => {
    server.use(...signedInHandlers());
    const { router } = renderApp('/team');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    renderApp('/settings');
    await screen.findAllByRole('heading', { name: 'Settings' });
    expect(screen.queryByRole('link', { name: 'Open the team page' })).not.toBeInTheDocument();
  });

  it('finds a space, puts people in charge, takes them off, and deletes it', async () => {
    const calls: string[] = [];
    server.use(...teamHandlers(calls));
    renderApp('/team/spaces');
    await screen.findByRole('button', { name: /Quiet readers.*12 people · 40 posts.*Amara/ });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a space' }), 'nothing like it');
    expect(await screen.findByText('No space for “nothing like it”')).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Find a space' }));
    await userEvent.click(screen.getByRole('button', { name: 'Nobody in charge' }));
    expect(screen.queryByRole('button', { name: /Quiet readers/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await userEvent.click(screen.getByRole('button', { name: /Quiet readers/ }));
    const row = await screen.findByRole('dialog', { name: 'Quiet readers' });

    const box = within(row).getByRole('combobox', { name: /Someone to put in charge/ });
    await userEvent.type(box, '@nobody');
    await userEvent.click(within(row).getByRole('button', { name: 'Add' }));
    expect(await within(row).findByRole('alert')).toHaveTextContent('Nobody has that handle.');
    await userEvent.clear(box);
    await userEvent.type(box, 'kito');
    await userEvent.click(within(row).getByRole('button', { name: 'Add' }));
    expect(await within(row).findByText('@kito')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Take Amara off Quiet readers' }));
    // a warning first: nothing happens until their handle is typed
    const sure = within(await screen.findByRole('dialog', { name: 'Remove Amara?' }));
    expect(sure.getByRole('button', { name: 'Remove' })).toBeDisabled();
    await userEvent.type(sure.getByRole('textbox'), 'amara');
    await userEvent.click(sure.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(within(row).queryByText('@amara')).not.toBeInTheDocument());

    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    const confirm = within(row).getByRole('alertdialog', { name: 'Delete Quiet readers?' });
    await userEvent.type(
      within(confirm).getByRole('textbox', { name: /Type Quiet readers to delete it/ }),
      'Quiet readers',
    );
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('The first space goes here')).toBeInTheDocument();
    expect(calls).toEqual(['add nobody', 'add kito', 'remove amara', 'delete quiet-readers']);
  });

  it('has everyone, every space and every room in tabs; a room says where it is and who hosts it', async () => {
    const room = (id: string, title: string, more: object) => ({
      id,
      title,
      topic: '',
      space_id: 'choir',
      space_name: 'Choir practice',
      hosts: [KITO],
      cap: 8,
      here: 4,
      faces: [],
      starts_at: null,
      going: false,
      in_line: false,
      closing: false,
      ...more,
    });
    server.use(
      http.get(`${API}/v1/admin/rooms`, () =>
        HttpResponse.json([
          room('a', 'Altos only', { private: true, let_in: false }),
          room('b', 'The porch', { space_id: 'open', space_name: 'The porch', hosts: [] }),
          room('c', 'Warm-up', { starts_at: '2030-01-01T18:00:00Z', here: 0 }),
        ]),
      ),
      ...teamHandlers([]),
    );
    const { router } = renderApp('/team');
    const tabs = within(await screen.findByRole('navigation', { name: 'Team' }));
    expect(tabs.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'To do',
      'People',
      'Spaces',
      'Rooms',
      'More',
    ]);
    await userEvent.click(tabs.getByRole('button', { name: 'Rooms' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/team/rooms'));
    const page = within(screen.getByRole('main')); // "Live now" beside it lists rooms too
    expect(await page.findByRole('button', { name: /The porch/ })).toBeInTheDocument();
    expect(page.queryByRole('button', { name: /Warm-up/ })).toBeNull();
    await userEvent.type(page.getByRole('searchbox', { name: 'Find a room' }), 'kito');
    expect(page.queryByRole('button', { name: /The porch/ })).toBeNull();
    await userEvent.click(page.getByRole('button', { name: /Altos only.*Private.*Choir practice · Kito/ }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Altos only' }));
    expect(sheet.getByText(/4 here, room for 8/)).toBeInTheDocument();
    expect(sheet.getByRole('link', { name: /@kito/ })).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
    await userEvent.click(page.getByRole('button', { name: 'Coming up' }));
    expect(await page.findByRole('button', { name: /Warm-up/ })).toBeInTheDocument();
  });

  it('changes how many people a new space needs', async () => {
    let need = 3;
    const people = () => [
      { key: 'space_people', label: 'People a new space needs', hint: '', value: need, default: 3, min: 1, max: 8 },
    ];
    server.use(
      ...teamHandlers([]),
      http.get(`${API}/v1/admin/limits`, () => HttpResponse.json(people())),
      http.put(`${API}/v1/admin/limits`, async ({ request }) => {
        need = ((await request.json()) as { values: { space_people: number } }).values.space_people;
        return HttpResponse.json(people());
      }),
    );
    renderApp('/team/approve');
    const box = await screen.findByRole('region', { name: 'People a new space needs' });
    const field = await within(box).findByRole('spinbutton');
    await userEvent.clear(field);
    await userEvent.type(field, '6');
    await userEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(need).toBe(6));
  });

  it('changes the photo limits, within their ranges', async () => {
    const sent: Record<string, number>[] = [];
    let limits = [
      {
        key: 'daily_uploads',
        label: 'Photos one person can upload in a day',
        hint: '',
        value: 20,
        default: 20,
        min: 1,
        max: 500,
      },
      { key: 'per_post', label: 'Photos in one post', hint: '', value: 4, default: 4, min: 1, max: 10 },
    ];
    server.use(
      ...teamHandlers([]),
      http.get(`${API}/v1/admin/limits`, () => HttpResponse.json(limits)),
      http.put(`${API}/v1/admin/limits`, async ({ request }) => {
        const { values } = (await request.json()) as { values: Record<string, number> };
        sent.push(values);
        limits = limits.map((l) => (l.key in values ? { ...l, value: values[l.key]! } : l));
        return HttpResponse.json(limits);
      }),
    );
    renderApp('/team/limits');
    const box = await screen.findByRole('region', { name: 'Photo limits' });
    const daily = await within(box).findByRole('spinbutton', { name: /Photos one person can upload in a day/ });
    expect(daily).toHaveValue(20);
    expect(within(box).getByRole('button', { name: 'Save limits' })).toBeDisabled();

    await userEvent.clear(daily);
    await userEvent.type(daily, '900');
    await userEvent.click(within(box).getByRole('button', { name: 'Save limits' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('pick a number from 1 to 500');
    expect(sent).toEqual([]);

    await userEvent.clear(daily);
    await userEvent.type(daily, '60');
    await userEvent.click(within(box).getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(sent).toEqual([{ daily_uploads: 60 }])); // only what changed
    expect(await within(box).findByText(/Usually 20\./)).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Save limits' })).toBeDisabled();
  });
});
