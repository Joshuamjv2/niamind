import { useAuth } from '@/features/auth/store';
import { noteOfTheDay } from '@/features/journal/houseNotes';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api, SPACE_CAP } from '@/data/api';
import { db } from '@/data/api/mock/state';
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
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Post to a space' })).getByRole('button', { name: 'Close' }),
    );

    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Open a room/ }));
    expect(await screen.findByRole('dialog', { name: 'Open a room' })).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Open a room' })).getByRole('button', { name: 'Close' }),
    );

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
  it('a new space waits for the team, and only yours shows', async () => {
    const { id, status } = await api.createSpace({ title: 'Quiet readers', about: ABOUT, colour: '#FFF1C7' });
    expect(status).toBe('waiting');
    expect((await api.findSpaces('quiet readers'))[0]).toMatchObject({ id, status, mine: true, joined: true });
    expect((await api.spaces()).some((s) => s.id === id)).toBe(false);
  });

  it('refuses names that are too short or taken, and keeps a soft cap', async () => {
    await expect(api.createSpace({ title: 'ab', about: ABOUT, colour: '#fff' })).rejects.toThrow('title_short');
    await expect(api.createSpace({ title: 'night owls', about: ABOUT, colour: '#fff' })).rejects.toThrow('title_taken');
    await expect(api.createSpace({ title: 'Fine name', about: 'Too short.', colour: '#fff' })).rejects.toThrow(
      'about_short',
    );
    await api.joinSpace('money');
    await api.joinSpace('faith');
    expect((await api.spaces()).length).toBe(SPACE_CAP);
    await api.leaveSpace('faith');
    await api.joinSpace('faith');
  });
});

describe('Find a space and Start a space', () => {
  it('starts a space: sent to the team, then yours to change, send again or delete', async () => {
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
    expect(await screen.findByText('Sent. We’ll tell you when it’s open.')).toBeInTheDocument();
    const card = async () =>
      within((await screen.findByRole('heading', { name: 'Night shift nurses' })).closest('article') as HTMLElement);
    expect((await card()).getByText('Waiting for approval')).toBeInTheDocument();
    cleanup();

    Object.assign(
      db.spaces.find((s) => s.title === 'Night shift nurses')!,
      {
        status: 'declined',
        no: { reason: 'name', words: 'Is it only for nurses?' },
      },
    );
    renderApp('/spaces');
    expect((await card()).getByText('Not approved')).toBeInTheDocument();
    expect((await card()).getByText('Needs a clearer name.').closest('p')).toHaveTextContent('Is it only for nurses?');
    await userEvent.click((await card()).getByRole('button', { name: 'Edit and send again' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit your space' });
    await userEvent.click(within(edit).getByRole('button', { name: 'Send it again' }));
    await waitFor(async () => expect((await card()).getByText('Waiting for approval')).toBeInTheDocument());

    await userEvent.click((await card()).getByRole('button', { name: 'Delete' }));
    await userEvent.click((await card()).getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Night shift nurses' })).toBeNull());
  });

  it('invites friends to a space from its menu', async () => {
    const invite = vi.spyOn(api, 'inviteToSpace');
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'More for Night owls' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Invite friends' }));
    const sheet = await screen.findByRole('dialog', { name: 'Invite friends' });
    await userEvent.click(await within(sheet).findByRole('checkbox', { name: /Sam/ }));
    await userEvent.click(within(sheet).getByRole('button', { name: /Send 1 invite/ }));
    await waitFor(() => expect(useCreate.getState().inviteFor).toBeNull());
    expect(invite).toHaveBeenCalledWith('night', [expect.any(String)]);
  });

  it('invites someone to Niamind from anywhere, with a letter or a link', async () => {
    const { router } = renderApp('/journal');
    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('button', { name: /Invite someone/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Invite someone' });
    expect(within(sheet).getByRole('button', { name: /Share a link/ })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: /Write them a letter/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/letters/new'));
    expect(await screen.findByRole('textbox', { name: 'Their first name' })).toBeInTheDocument();
  });

  it('a letter from a space brings its invite along', async () => {
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'More for Night owls' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Invite friends' }));
    const sheet = await screen.findByRole('dialog', { name: 'Invite friends' });
    await userEvent.click(within(sheet).getByRole('button', { name: /Write them a letter/ }));
    expect(await screen.findByText('With an invite to Night owls')).toBeInTheDocument();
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
    await userEvent.click(within(money).getByRole('button', { name: 'Money worries' }));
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
});

describe('Home shows spaces and rooms by how many there are', () => {
  it('many spaces: three tiles and All; several rooms: circles', async () => {
    renderApp('/');
    const region = await screen.findByRole('region', { name: 'on now: rooms and spaces' });
    expect(await within(region).findByText('All 10 spaces')).toBeInTheDocument();
    const live = region;
    expect(await within(live).findByRole('button', { name: /The porch.*6 in/ })).toBeInTheDocument();
    // a live room by name, its space, who's in and when it ends
    expect(
      within(live).getByRole('button', {
        name: /Pitch practice.*Starting something, scared · full \(4\) · ends in 7 min/,
      }),
    ).toBeInTheDocument();
    expect(
      within(live).getByRole('button', { name: /Write-it-out hour.*starts 9 pm · you’re going/ }),
    ).toBeInTheDocument();
  });

  it('just two spaces: both tiles and a Find a space tile', async () => {
    for (const id of ['grief', 'work', 'walks', 'garden', 'creative', 'parents', 'pets', 'moving'])
      await api.leaveSpace(id);
    renderApp('/');
    const region = await screen.findByRole('region', { name: 'on now: rooms and spaces' });
    expect(await within(region).findByRole('link', { name: /^Find a space/ })).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: /^Night owls/ })).toBeInTheDocument();
    expect(within(region).getAllByRole('link')).toHaveLength(3);
  });

  it('a space with one room lists it as a row; with none, no rooms at all', async () => {
    const { router } = renderApp('/out-there?space=scared');
    expect(await screen.findByRole('button', { name: /Pitch practice.*Full/ })).toHaveTextContent('Full');
    await router.navigate({ to: '/out-there', search: { space: 'garden' } });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Rooms' })).toBeNull());
    expect(await screen.findByRole('heading', { name: 'Posts' })).toBeInTheDocument();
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
    db.spaces.find((s) => s.id === 'money')!.rules = suggest.rules;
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
