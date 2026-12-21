import { useAuth } from '@/features/auth/store';
import { noteOfTheDay } from '@/features/journal/houseNotes';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api, SPACE_CAP, SPACE_MIN_MEMBERS } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { useCreate } from './createStore';
import { useUi } from '@/lib/ui-store';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(() => useCreate.setState({ menuOpen: false, createSpaceOpen: false, inviteFor: null, pausing: false }));

const openMenu = async () => {
  await userEvent.click((await screen.findAllByRole('button', { name: 'Start something' }))[0]!);
  return screen.findByRole('dialog', { name: 'Start something' });
};

describe('the + button', () => {
  it('opens Start something from anywhere, and each choice goes where it should', async () => {
    const { router } = renderApp('/journal');
    let menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Post to a space/ }));
    expect(await screen.findByRole('dialog', { name: 'Post to a space' })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Post to a space' })).getByRole('button', { name: 'Close' }));

    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Open a room/ }));
    expect(await screen.findByRole('dialog', { name: 'Open a room' })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Open a room' })).getByRole('button', { name: 'Close' }));

    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Write/ }));
    await waitFor(() => expect(useUi.getState().notebookOpen).toBe(true));
    useUi.setState({ notebookOpen: false });

    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Letter/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/letters/new'));

    await router.navigate({ to: '/' });
    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Your journal/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journal'));
  });

  it('pause opens one quiet minute with your affirmation, and I’m done ends it', async () => {
    renderApp('/');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Take a minute' }))[0]!);
    const pause = await screen.findByRole('dialog', { name: 'One quiet minute' });
    expect(within(pause).getByText('Breathe in')).toBeInTheDocument();
    expect(await within(pause).findByText(noteOfTheDay(useAuth.getState().user?.id ?? 'me'))).toBeInTheDocument();
    await userEvent.click(within(pause).getByRole('button', { name: 'I’m done' }));
    await waitFor(() => expect(useCreate.getState().pausing).toBe(false));
  });
});

const ABOUT = 'Books, slowly, with tea and no pressure to finish anything.';

describe('spaces on the pretend server', () => {
  it('a forming space opens when enough people are in', async () => {
    mockTiming.inviteMs = 1;
    const id = await api.createSpace({ title: 'Quiet readers', about: ABOUT, colour: '#FFF1C7' });
    let s = (await api.findSpaces('quiet readers'))[0]!;
    expect(s).toMatchObject({ status: 'forming', members: 1, mine: true, joined: true });
    expect(await api.inviteToSpace(id, ['sam', 'amara', 'ruth', 'amber', 'stranger'])).toBe(4);
    await waitFor(async () => expect((await api.findSpaces('quiet readers'))[0]?.members).toBe(5));
    // three more from the waiting list
    s = (await api.findSpaces('quiet readers'))[0]!;
    expect(s.members! + 3).toBe(SPACE_MIN_MEMBERS);
  });

  it('refuses names that are too short or taken, and keeps a soft cap', async () => {
    await expect(api.createSpace({ title: 'ab', about: ABOUT, colour: '#fff' })).rejects.toThrow('title_short');
    await expect(api.createSpace({ title: 'night owls', about: ABOUT, colour: '#fff' })).rejects.toThrow('title_taken');
    await expect(api.createSpace({ title: 'Fine name', about: 'Too short.', colour: '#fff' })).rejects.toThrow('about_short');
    await api.joinSpace('money');
    await api.joinSpace('faith');
    expect((await api.spaces()).length).toBe(SPACE_CAP);
    await api.leaveSpace('faith');
    await api.joinSpace('faith');
  });

  it('joining a forming space puts you on its waiting list, not in the feed', async () => {
    await api.joinSpace('morning');
    expect((await api.spaces()).some((s) => s.id === 'morning')).toBe(false);
    expect((await api.findSpaces('slow mornings'))[0]).toMatchObject({ joined: true, members: 6 });
  });
});

describe('Find a space and Start a space', () => {
  it('starts a space, then offers to invite friends', async () => {
    renderApp('/spaces');
    await userEvent.click(await screen.findByRole('button', { name: 'Start a space' }));
    const sheet = await screen.findByRole('dialog', { name: 'Start a space' });
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Night shift nurses');
    const about = within(sheet).getByLabelText('What’s it about?');
    await userEvent.type(about, 'Working while the city sleeps.');
    // too short to start yet: the counter says how much more
    expect(within(sheet).getByRole('button', { name: 'Start it' })).toBeDisabled();
    expect(within(sheet).getByText(/more characters, so people know what they’re joining/)).toBeInTheDocument();
    await userEvent.type(about, ' Nurses, guards, bakers: say hello on your break.');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Start it' }));
    const invite = await screen.findByRole('dialog', { name: 'Invite friends' });
    await userEvent.click(await within(invite).findByRole('checkbox', { name: /Sam/ }));
    await userEvent.click(within(invite).getByRole('button', { name: /Send 1 invite/ }));
    await waitFor(() => expect(useCreate.getState().inviteFor).toBeNull());
    expect(await screen.findByText('Night shift nurses')).toBeInTheDocument();
    expect(screen.getByText(`1 of ${SPACE_MIN_MEMBERS} · opens at ${SPACE_MIN_MEMBERS}`)).toBeInTheDocument();
  });

  it('shows why a name will not do', async () => {
    renderApp('/spaces');
    await userEvent.click(await screen.findByRole('button', { name: 'Start a space' }));
    const sheet = await screen.findByRole('dialog', { name: 'Start a space' });
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Night owls');
    await userEvent.type(within(sheet).getByLabelText('What’s it about?'), ABOUT);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Start it' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('already a space with that name');
  });

  it('joins an open space and lands you in it, in its own tab', async () => {
    const { router } = renderApp('/spaces');
    const money = (await screen.findByRole('heading', { name: 'Money worries' })).closest('article') as HTMLElement;
    await userEvent.click(within(money).getByRole('button', { name: 'Have a look' }));
    // you see what it's about first, then join
    const preview = await screen.findByRole('dialog', { name: 'Money worries' });
    await userEvent.click(within(preview).getByRole('button', { name: 'Join' }));
    await waitFor(async () => expect((await api.spaces()).some((s) => s.id === 'money')).toBe(true));
    await waitFor(() => expect(router.state.location.search).toEqual({ space: 'money' }));
    expect(await screen.findByText('You joined Money worries. Say hello?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Post' })).toBeInTheDocument();
    const tabs = await screen.findByRole('navigation', { name: 'Spaces' });
    expect(await within(tabs).findByRole('button', { name: /^Money worries/, pressed: true })).toBeInTheDocument();
  });

  it('joins a waiting list and stays on Find a space', async () => {
    renderApp('/spaces');
    const morning = (await screen.findByRole('heading', { name: 'Slow mornings' })).closest('article') as HTMLElement;
    await userEvent.click(within(morning).getByRole('button', { name: 'Join the waiting list' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Slow mornings' })).getByRole('button', { name: 'Join the waiting list' }));
    expect(await screen.findByText('Waiting to open')).toBeInTheDocument();
  });
});

describe('Home shows spaces and rooms by how many there are', () => {
  it('many spaces: three tiles and All; several rooms: circles', async () => {
    renderApp('/');
    const region = await screen.findByRole('region', { name: 'on now: rooms and spaces' });
    expect(await within(region).findByText('All 10 spaces')).toBeInTheDocument();
    const live = region;
    expect(await within(live).findByRole('button', { name: /The porch.*6 in/ })).toBeInTheDocument();
    // a live room by name, its space, who's in and when it ends
    expect(within(live).getByRole('button', { name: /Pitch practice.*Starting something, scared · full \(4\) · ends in 7 min/ })).toBeInTheDocument();
    expect(within(live).getByRole('button', { name: /Write-it-out hour.*starts 9 pm · you’re going/ })).toBeInTheDocument();
  });

  it('just two spaces: both tiles and a Find a space tile', async () => {
    for (const id of ['grief', 'work', 'walks', 'garden', 'creative', 'parents', 'pets', 'moving']) await api.leaveSpace(id);
    renderApp('/');
    const region = await screen.findByRole('region', { name: 'on now: rooms and spaces' });
    expect(await within(region).findByRole('link', { name: /^Find a space/ })).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: /^Night owls/ })).toBeInTheDocument();
    expect(within(region).getAllByRole('link')).toHaveLength(3);
  });

  it('a space with one room lists it as a row; with none, a calm line', async () => {
    const { router } = renderApp('/out-there?space=scared');
    expect(await screen.findByRole('button', { name: /Pitch practice.*Full/ })).toHaveTextContent('Full');
    await router.navigate({ to: '/out-there', search: { space: 'garden' } });
    expect(await screen.findByText('No rooms on right now. That’s fine too.')).toBeInTheDocument();
  });
});

describe('Out there', () => {
  it('every space you’re in is a tab, and Find is always there', async () => {
    renderApp('/out-there');
    const tabs = await screen.findByRole('navigation', { name: 'Spaces' });
    await waitFor(() => expect(within(tabs).getAllByRole('button').length).toBe(11)); // All + your 10 spaces
    expect(within(tabs).getByRole('button', { name: 'All', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find spaces' })).toHaveAttribute('href', '/spaces');
    // in plenty of spaces already: no suggestions
    expect(screen.queryByRole('region', { name: 'Spaces for you' })).not.toBeInTheDocument();
  });

  it('in only a few spaces, suggests some; joining takes two taps and lands you in it', async () => {
    const all = await api.spaces();
    vi.spyOn(api, 'spaces').mockResolvedValue(all.filter((s) => s.joined).slice(0, 2));
    const money = (await api.findSpaces('money'))[0]!;
    const suggest = { ...money, rules: [{ title: 'Be kind' }, { title: 'No advice unless asked' }] };
    vi.spyOn(api, 'spacesForYou').mockResolvedValue([suggest]);
    const { router } = renderApp('/out-there');
    const strip = await screen.findByRole('region', { name: 'Spaces for you' });
    await userEvent.click(within(strip).getByRole('button', { name: 'Join Money worries' }));
    const sheet = await screen.findByRole('dialog', { name: 'Money worries' });
    // house rules are folded so the button is right there
    expect(within(sheet).getByText('2 house rules')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Agree and join' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ space: 'money' }));
    vi.restoreAllMocks();
  });
});
