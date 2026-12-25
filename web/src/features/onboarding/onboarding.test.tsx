import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { useRoomUi } from '@/features/rooms/roomStore';
import { pendingJoin, rememberJoin } from '@/features/spaces/pendingJoin';
import { press } from '@/test/press';

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
});
afterEach(async () => {
  await api.leaveRoom();
  localStorage.clear();
});

describe('someone new', () => {
  it('goes straight to the welcome: Home never draws first', async () => {
    const empty = vi.spyOn(api, 'spaces').mockResolvedValue([]);
    const drawn: string[] = [];
    const seen = new MutationObserver(() => {
      if (document.querySelector('h1.sr-only')?.textContent === 'Home') drawn.push('home');
    });
    seen.observe(document.body, { childList: true, subtree: true });
    const { router } = renderApp('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'));
    expect(await screen.findByText('Step 1 of 5')).toBeInTheDocument();
    seen.disconnect();
    expect(drawn).toEqual([]);
    empty.mockRestore();
  });

  it('someone already in a space goes Home, and is not checked again', async () => {
    const { router } = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(Object.keys(localStorage).some((k) => k.startsWith('niamind.welcomed.'))).toBe(true);
  });
});

describe('the welcome', () => {
  it('pick spaces, join them, then step into a room that is on', async () => {
    const { router } = renderApp('/welcome');
    expect(await screen.findByText('Step 1 of 5')).toBeInTheDocument();
    expect(screen.getByText('Your circle')).toBeInTheDocument(); // the four ideas, once
    await userEvent.click(screen.getByRole('button', { name: 'Make my face' }));
    expect(screen.getByText('Step 2 of 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Give me one' })); // keeps the plain face
    expect(screen.getByText('Step 3 of 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Skip' })); // no interests
    expect(screen.getByText('Step 4 of 5')).toBeInTheDocument();
    expect(screen.queryByText('Picked for you')).not.toBeInTheDocument();
    const go = screen.getByRole('button', { name: 'Tick a space to join' });
    expect(go).toBeDisabled();
    // pretend the late-night room is on in Money worries, a space this account has not joined yet
    const real = await api.rooms();
    const spy = vi
      .spyOn(api, 'rooms')
      .mockImplementation(async () => real.map((r) => (r.id === 'r1' ? { ...r, spaceId: 'money' } : r)));
    await userEvent.click(await screen.findByRole('button', { name: /Money worries/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Join 1 space' }));

    expect(await screen.findByText('Some people are around right now.')).toBeInTheDocument();
    expect((await api.spaces()).map((s) => s.id)).toContain('money');
    spy.mockRestore();
    expect(screen.getByRole('button', { name: 'Join The porch' })).toBeInTheDocument(); // always there, last
    await userEvent.click(await screen.findByRole('button', { name: 'Join Late night, no talking required' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/rooms/r1`));
    expect(await api.currentRoom()).toBe('r1');
    expect(localStorage.getItem('niamind.welcomed.u-1') ?? localStorage.length).toBeTruthy();
  });

  it('with nothing on in your spaces, you start in your own space', async () => {
    const { router } = renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Make my face' }));
    await userEvent.click(screen.getByRole('button', { name: 'Give me one' }));
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await userEvent.click(await screen.findByRole('button', { name: /Faith and doubt/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Join 1 space' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByText('Some people are around right now.')).not.toBeInTheDocument();
  });

  it('came from a space’s page: that space is ticked, first, and counted as from its page', async () => {
    rememberJoin('faith');
    const join = vi.spyOn(api, 'joinSpace');
    const { router } = renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Make my face' }));
    await userEvent.click(screen.getByRole('button', { name: 'Give me one' }));
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    const first = (await screen.findAllByRole('button', { pressed: true }))[0]!;
    expect(first).toHaveAccessibleName(/Faith and doubt/);
    await userEvent.click(screen.getByRole('button', { name: 'Join 1 space' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(join).toHaveBeenCalledWith('faith', { agreeRules: false, via: 'page' });
    expect(pendingJoin()).toBeNull();
  });

  it('came from a space’s page but skipped: still lands on that space', async () => {
    rememberJoin('morning');
    const { router } = renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/space/morning'));
  });

  it('what brings you here: picks and your own words, then spaces that fit come first, nothing ticked', async () => {
    renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Make my face' }));
    await userEvent.click(screen.getByRole('button', { name: 'Give me one' }));
    expect(screen.getByRole('heading', { name: 'What brings you here?' })).toBeInTheDocument();
    expect(await screen.findByText('What’s going on')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Faith' }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add your own' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Your own' }), 'Chess{Enter}');
    expect(screen.getByRole('button', { name: /Chess, your own/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Show me spaces' }));

    expect(await screen.findByText('Picked for you')).toBeInTheDocument();
    expect(screen.getByText('More spaces')).toBeInTheDocument();
    const faith = screen.getByRole('button', { name: /Faith and doubt/ });
    expect(faith).toHaveAttribute('aria-pressed', 'false'); // nothing ticked for you
    expect(within(faith).getByText('Faith')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tick a space to join' })).toBeDisabled();
    await waitFor(async () => expect(await api.interests()).toEqual({ topics: ['faith'], own: ['Chess'] }));
  });

  it('can be skipped', async () => {
    const { router } = renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('choosing a space', () => {
  it('opening a room in a space you are not in joins you to it first', async () => {
    renderApp('/');
    useRoomUi.getState().startRoom(null);
    const sheet = await screen.findByRole('dialog', { name: 'Open a room' });
    await userEvent.type(within(sheet).getByLabelText('Room name'), 'Money talk');
    await userEvent.click(await within(sheet).findByRole('button', { name: /^In which space/ }));
    expect(await within(sheet).findByRole('button', { name: /^Animals.*You’re in/ })).toBeInTheDocument(); // yours are there too
    await userEvent.type(await within(sheet).findByRole('searchbox', { name: 'Find a space' }), 'money');
    await userEvent.click(await within(sheet).findByRole('button', { name: /^Money worries.*You’ll join/ }));
    expect(within(sheet).getByText('You’ll join Money worries when you do this.')).toBeInTheDocument();
    await press(() => within(sheet).getByRole('button', { name: 'Open the room' }));
    await waitFor(async () => expect((await api.spaces()).map((s) => s.id)).toContain('money'));
    await waitFor(async () => {
      const id = await api.currentRoom();
      expect((await api.roomView(id!))?.room).toMatchObject({ title: 'Money talk', spaceId: 'money' });
    });
  });

  it('posting picks one of your spaces by default, and any of them can be chosen', async () => {
    renderApp('/');
    useRoomUi.getState().compose(null);
    const sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    await userEvent.click(await within(sheet).findByRole('button', { name: /^In which space/ }));
    // every space you are in, not only favourites
    await userEvent.click(await within(sheet).findByRole('button', { name: /^Animals/ }));
    expect(within(sheet).getByRole('button', { name: 'In which space: Animals' })).toBeInTheDocument();
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'What you want to say' }), 'The cat approves.');
    await press(() => within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(async () =>
      expect((await api.feed('pets', [])).some((p) => p.text === 'The cat approves.')).toBe(true),
    );
  });
});
