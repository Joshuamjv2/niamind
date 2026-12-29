import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { http, HttpResponse } from 'msw';
import { API, USER, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { quickRepo } from '@/data/journal/book';

beforeEach(() => server.use(...signedInHandlers()));

describe('the bottom bar', () => {
  it('is icons only, named for screen readers, with + in the middle', async () => {
    renderApp('/');
    const bar = await screen.findByRole('navigation', { name: 'Tabs' });
    const names = within(bar)
      .getAllByRole('link')
      .map((l) => l.getAttribute('aria-label'));
    expect(names).toEqual(['Home', 'Search', 'Out there', 'Circle']);
    expect(within(bar).getByRole('button', { name: 'Start something' })).toBeInTheDocument();
    expect(bar).not.toHaveTextContent(/\w/); // no words under the icons
    expect(within(bar).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/updates', 'Updates'],
    ['/settings', 'You'],
    ['/profile', 'You'],
    ['/', null],
  ])('the icons at the top show which one you’re on: %s', async (path, on) => {
    renderApp(path);
    const quick = await screen.findByRole('navigation', { name: 'Quick' });
    const marked = () => within(quick).queryAllByRole('link', { current: 'page' });
    await waitFor(() => expect(marked()).toHaveLength(on ? 1 : 0));
    if (on) expect(marked()[0]).toHaveTextContent(on);
  });

  it('search suggests things before you type: rooms on now, your spaces, your people', async () => {
    const user = userEvent.setup();
    renderApp('/search');
    const main = await screen.findByRole('main');
    const people = await within(main).findByRole('region', { name: 'Your people' });
    expect(within(people).getAllByRole('link').length).toBeGreaterThan(0);
    const spaces = await within(main).findByRole('region', { name: 'Your spaces' });
    expect(within(spaces).getAllByRole('link').length).toBeGreaterThan(0);
    expect(await within(main).findByRole('region', { name: 'Live now' })).toBeInTheDocument();
    // typing replaces them with what you're looking for
    await user.type(screen.getByRole('searchbox'), 'ruth');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Your people' })).not.toBeInTheDocument());
    expect(await screen.findByRole('region', { name: 'People' })).toBeInTheDocument();
  });

  it('big screens have Search in the side menu too', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/');
    const side = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(side)
        .getAllByRole('link')
        .map((l) => l.getAttribute('title')),
    ).toEqual(['Home', 'Search', 'Out there', 'Circle', 'Updates']);
    await user.click(within(side).getByRole('link', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(await screen.findByRole('searchbox')).toBeInTheDocument();
  });

  it('search finds people in your circle and things in your own journal', async () => {
    await quickRepo.add('Call grandma about the garden');
    const user = userEvent.setup();
    const { router } = renderApp('/');
    await user.click(
      within(await screen.findByRole('navigation', { name: 'Tabs' })).getByRole('link', { name: 'Search' }),
    );
    const box = await screen.findByRole('searchbox', { name: 'Search spaces, people, posts, rooms and your journal' });
    await user.type(box, 'garden');
    const found = await screen.findByRole('region', { name: 'Your journal' });
    await user.click(within(found).getByRole('link', { name: /Call grandma/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journal'));

    await user.click(
      within(await screen.findByRole('navigation', { name: 'Tabs' })).getByRole('link', { name: 'Search' }),
    );
    await user.type(await screen.findByRole('searchbox'), 'ruth');
    expect(
      await within(await screen.findByRole('region', { name: 'People' })).findByRole('link', { name: /Ruth/ }),
    ).toBeInTheDocument();

    // spaces you're already in turn up too
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'night');
    expect(
      await within(await screen.findByRole('region', { name: 'Spaces' })).findByRole('link', { name: /Night owls/ }),
    ).toBeInTheDocument();

    // and posts you can see
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'raining');
    expect(
      await within(await screen.findByRole('region', { name: 'Posts' })).findByRole('link', {
        name: /It has not stopped raining/,
      }),
    ).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'zzzzqq');
    expect(await screen.findByText(/Nothing for/)).toBeInTheDocument();
  });

  it('press and hold You for your profile, settings or signing out', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/');
    const you = (await screen.findAllByRole('link', { name: 'You' }))[0]!;
    fireEvent.contextMenu(you);
    const menu = await screen.findByRole('dialog', { name: 'You' });
    expect(within(menu).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: 'Your profile' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));

    fireEvent.contextMenu((await screen.findAllByRole('link', { name: 'You' }))[0]!);
    await user.click(
      within(await screen.findByRole('dialog', { name: 'You' })).getByRole('button', { name: 'Sign out' }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/login'));
  });
});

describe('your profile', () => {
  it('takes a few words and a link', async () => {
    let sent: unknown = null;
    server.use(
      http.patch(`${API}/v1/me/profile`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({
          ...USER,
          profile: { ...USER.profile, bio: 'Slow walks and tea.', link: 'https://example.com/me' },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/profile');
    await user.click(await screen.findByRole('button', { name: 'Edit your bio and link' }));
    const sheet = await screen.findByRole('dialog', { name: 'About you' });
    await user.type(within(sheet).getByRole('textbox', { name: 'A few words' }), 'Slow walks and tea.');
    await user.type(within(sheet).getByRole('textbox', { name: 'A link' }), 'example.com/me');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).not.toBeNull());
    expect(await screen.findByText('Slow walks and tea.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'example.com/me' })).toHaveAttribute('href', 'https://example.com/me');
    // Edit sits on the same row as the tabs, at the far end
    const row = screen.getByRole('navigation', { name: 'Profile' }).parentElement!;
    expect(within(row).getByRole('button', { name: 'Edit your bio and link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Posts', pressed: true })).toBeInTheDocument();
    expect(sent).toEqual({ bio: 'Slow walks and tea.', link: 'example.com/me' });
  });
});

describe('an address the app does not know', () => {
  it('says so and offers the way home', async () => {
    renderApp('/no/such/page');
    expect(await screen.findByRole('heading', { level: 1, name: 'This page isn’t here.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/');
  });
});
