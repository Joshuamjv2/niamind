import { screen, waitFor, within } from '@testing-library/react';
import { rememberRoom } from './RoomEnded';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { mockTiming } from '@/data/api/mockDb';
import { book, emptyBook } from '@/data/journal/book';
import { press } from '@/test/press';

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
});
afterEach(async () => {
  await api.leaveRoom();
  emptyBook();
});

const room = () => screen.findByRole('region', { name: 'Late night, no talking required' }).catch(() => null);

async function joinLateNight() {
  const out = renderApp('/out-there?space=night');
  await userEvent.click(await screen.findByRole('button', { name: /Late night, no talking required.*7 here/ }));
  const sheet = await screen.findByRole('dialog', { name: 'Join Late night, no talking required' });
  expect(within(sheet).getByText('Hosted by Kito')).toBeInTheDocument();
  expect(
    within(sheet).getByText('You’ll come in as a listener. Only the host sees you until you choose to speak.'),
  ).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole('button', { name: 'Join the room' }));
  await waitFor(() => expect(out.router.state.location.pathname).toBe('/rooms/r1'));
  return out;
}

describe('the pretend server', () => {
  it('lets you be in one room at a time', async () => {
    await api.joinRoom('r0');
    await api.joinRoom('r1');
    expect(await api.currentRoom()).toBe('r1');
    const rooms = await api.rooms();
    expect(rooms.find((r) => r.id === 'r0')!.here).toBe(6);
    expect(rooms.find((r) => r.id === 'r1')!.here).toBe(8);
  });
  it('keeps the porch first and refuses full or unstarted rooms', async () => {
    expect((await api.rooms())[0]!.title).toBe('The porch');
    await expect(api.joinRoom('r2')).rejects.toThrow('full');
    await expect(api.joinRoom('r3')).rejects.toThrow('not_started');
  });
  it('shows chat only from when you came in, but pins always', async () => {
    await api.joinRoom('r1');
    const v = (await api.roomView('r1'))!;
    expect(v.messages).toEqual([]);
    expect(v.pins.map((p) => p.text)).toEqual(['House rule: no advice unless someone asks for it.']);
  });
  it('listeners cannot write; only hosts pin', async () => {
    await api.joinRoom('r1');
    await expect(api.sendRoomMessage('hi')).rejects.toThrow('listening');
    await api.speak();
    await api.sendRoomMessage('hi');
    const m = (await api.roomView('r1'))!.messages[0]!;
    await expect(api.setPinned(m.id, true)).rejects.toThrow('not_host');
  });
});

describe('a room', () => {
  it('shows what you say at once, keeps the order, and says so if it did not get there', async () => {
    await joinLateNight();
    const r = within((await room())!);
    await userEvent.click(r.getByRole('button', { name: 'Join the conversation' }));
    const box = await r.findByRole('textbox', { name: 'Write a message' });
    const real = api.sendRoomMessage;
    let go = () => {};
    const slow = vi
      .spyOn(api, 'sendRoomMessage')
      .mockImplementationOnce(async (t) => {
        await new Promise<void>((ok) => (go = ok));
        return real(t);
      })
      .mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await userEvent.type(box, 'First{Enter}');
    await userEvent.type(box, 'Second{Enter}');
    expect(r.getAllByText('Sending…')).toHaveLength(2);
    expect(slow).toHaveBeenCalledTimes(1); // the second waits its turn
    go();
    expect(await r.findByRole('button', { name: 'First' })).toBeInTheDocument();
    expect(await r.findByText('Not sent')).toBeInTheDocument();
    await waitFor(() => expect(r.getAllByText('First')).toHaveLength(1));
    await userEvent.click(r.getByRole('button', { name: 'Try again' }));
    expect(await r.findByRole('button', { name: 'Second' })).toBeInTheDocument();
    await waitFor(() => expect(r.queryByText('Sending…')).toBeNull());
    expect(r.getAllByText('Second')).toHaveLength(1);
    expect(db.roomMsgs.r1!.slice(-2).map((m) => m.text)).toEqual(['First', 'Second']);
  });

  it('you listen, then join the conversation and speak, and can keep a line', async () => {
    await joinLateNight();
    const r = (await room())!;
    expect(within(r).getByText('You’re listening in. Only the host can see you until you speak.')).toBeInTheDocument();
    await userEvent.click(within(r).getByRole('button', { name: 'Join the conversation' }));
    await userEvent.type(await within(r).findByRole('textbox', { name: 'Write a message' }), 'Evening, all.');
    await userEvent.click(within(r).getByRole('button', { name: 'Send' }));
    await userEvent.click(await within(r).findByRole('button', { name: 'Evening, all.' }));
    await userEvent.click(within(r).getByRole('button', { name: 'Keep in my notebook' }));
    await waitFor(async () =>
      expect((await book.journal.toArray())[0]?.ctx).toEqual({
        roomId: 'r1',
        title: 'Late night, no talking required',
      }),
    );
  });

  it('a late joiner sees pins and shared notes', async () => {
    await joinLateNight();
    const r = (await room())!;
    expect(within(r).getByText('It starts from here')).toBeInTheDocument();
    // pins and shared notes live together in Kept
    await userEvent.click(within(r).getByRole('button', { name: /^Kept · \d+$/ }));
    expect(within(r).getByText('House rule: no advice unless someone asks for it.')).toBeInTheDocument();
    expect(within(r).getByText(/three things that went fine/)).toBeInTheDocument();
  });

  it('back keeps you in the room, with the yellow bar; Leave on the bar leaves', async () => {
    const { router } = await joinLateNight();
    await userEvent.click(within((await room())!).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/rooms/r1'));
    const bar = await screen.findByRole('region', { name: 'You are in a room' });
    expect(within(bar).getByText('Late night, no talking required')).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'You are in a room' })).not.toBeInTheDocument());
    expect(await api.currentRoom()).toBeNull();
  });

  it('a note from the notebook can be shared to the room', async () => {
    await joinLateNight();
    const r = (await room())!;
    await userEvent.click(within(r).getByRole('button', { name: /^Kept/ }));
    expect(within(r).queryByRole('button', { name: 'Write a note' })).toBeNull(); // not while listening
    await userEvent.click(within(r).getByRole('button', { name: /^Chat/ }));
    await userEvent.click(within(r).getByRole('button', { name: 'Join the conversation' }));
    await userEvent.click(within(r).getByRole('button', { name: /^Kept/ }));
    await userEvent.click(await within(r).findByRole('button', { name: 'Write a note' }));
    const sheet = await screen.findByRole('dialog', { name: 'Notebook' });
    expect(within(sheet).getByText(/In “Late night, no talking required”/)).toBeInTheDocument();
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'Write a note' }), 'One good thing: soup.');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save and share to this room' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(await within(r).findByText('One good thing: soup.')).toBeInTheDocument();
    expect((await book.journal.toArray())[0]?.ctx?.roomId).toBe('r1');
  });

  it('a full room offers the line; a later room offers a reminder', async () => {
    const { router } = renderApp('/out-there?space=scared');
    await userEvent.click(await screen.findByRole('button', { name: /Pitch practice.*Full/ }));
    let sheet = await screen.findByRole('dialog', { name: 'Join Pitch practice' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Join the line' }));
    expect(await within(sheet).findByRole('button', { name: 'Leave the line' })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Not now' }));
    await router.navigate({ to: '/out-there', search: { space: 'night' } });
    await userEvent.click(await screen.findByRole('button', { name: /Write-it-out hour.*Starts 9 pm/ }));
    sheet = await screen.findByRole('dialog', { name: 'Join Write-it-out hour' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'You’re going. Tap to undo' }));
    expect(await within(sheet).findByRole('button', { name: 'I’ll be there' })).toBeInTheDocument();
  });
});

describe('hosting', () => {
  it('opens a room, pins a line, changes the size and closes it', async () => {
    mockTiming.closeMs = 999_999;
    const { router } = renderApp('/out-there?space=night');
    // the space page's own button (the rooms list on the right has one too, for any space)
    await userEvent.click(
      (await within(await screen.findByRole('main')).findAllByRole('button', { name: 'Open a room' }))[0]!,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Open a room' });
    await userEvent.type(await within(sheet).findByLabelText('Room name'), 'Sunday check-in');
    await userEvent.type(within(sheet).getByLabelText('What it’s about'), 'One good thing');
    await userEvent.click(within(sheet).getByRole('button', { name: 'More people' }));
    expect(within(sheet).getByRole('button', { name: '1 hour', pressed: true })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: '30 min' }));
    await press(() => within(sheet).getByRole('button', { name: 'Open the room' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/rooms\/r\d+$/), { timeout: 3000 });

    const r = await screen.findByRole('region', { name: 'Sunday check-in' });
    expect(within(r).getByText(/ends in 30 min/)).toBeInTheDocument();
    expect(within(r).queryByRole('region', { name: 'Add time' })).not.toBeInTheDocument();
    // About: what it's for, who's at the table, and the host can change it
    await userEvent.click(within(r).getByRole('button', { name: 'About' }));
    expect(within(r).getByText('One good thing')).toBeInTheDocument();
    expect(within(within(r).getByRole('region', { name: 'At the table' })).getByText('Host')).toBeInTheDocument();
    await userEvent.click(within(r).getByRole('button', { name: 'Edit' }));
    const about = within(await screen.findByRole('dialog', { name: 'What it’s about' }));
    await userEvent.clear(about.getByLabelText('What it’s about'));
    await userEvent.type(about.getByLabelText('What it’s about'), 'Two good things');
    await userEvent.click(about.getByRole('button', { name: 'Save' }));
    expect(await within(r).findByText('Two good things')).toBeInTheDocument();
    await userEvent.click(within(r).getByRole('button', { name: 'Chat' }));
    await userEvent.type(within(r).getByRole('textbox', { name: 'Write a message' }), 'Welcome in.');
    await userEvent.click(within(r).getByRole('button', { name: 'Send' }));
    await userEvent.click(await within(r).findByRole('button', { name: 'Welcome in.' }));
    await userEvent.click(within(r).getByRole('button', { name: 'Pin' }));
    expect(await within(r).findByText('Pinned')).toBeInTheDocument();

    await userEvent.click(within(r).getByRole('button', { name: /^Host tools/ }));
    expect(within(r).getByText('Up to 9 people')).toBeInTheDocument();
    await userEvent.click(within(r).getByRole('button', { name: 'More people' }));
    expect(await within(r).findByText('Up to 10 people')).toBeInTheDocument();
    await userEvent.click(within(r).getByRole('button', { name: 'Close the room' }));
    await waitFor(() => expect(r).toHaveTextContent(/This room closes in \d+:\d\d/));
  });

  it('when the countdown ends, everyone sees the room has ended and the room bar goes', async () => {
    mockTiming.closeMs = 1_500;
    renderApp('/out-there?space=night');
    await userEvent.click(
      (await within(await screen.findByRole('main')).findAllByRole('button', { name: 'Open a room' }))[0]!,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Open a room' });
    await userEvent.type(await within(sheet).findByLabelText('Room name'), 'Short one');
    await userEvent.type(within(sheet).getByLabelText('What it’s about'), 'Quick hello');
    await press(() => within(sheet).getByRole('button', { name: 'Open the room' }));
    const r = await screen.findByRole('region', { name: 'Short one' }, { timeout: 3000 });
    await userEvent.click(within(r).getByRole('button', { name: /^Host tools/ }));
    await userEvent.click(within(r).getByRole('button', { name: 'Close the room' }));
    await waitFor(() => expect(r).toHaveTextContent(/This room closes in 0:0[12]/));
    // you stayed until the end: a proper goodbye, with the way back to the room's space
    expect(await screen.findByText('the room has closed', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Thank you for staying until the end.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Short one' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Night owls' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'You are in a room' })).not.toBeInTheDocument());
  });

  it('a room opened after it closed says which room it was, and what is on now', async () => {
    rememberRoom({ id: 'gone', title: 'Sunday reset', spaceId: 'night', spaceName: 'Night owls' });
    renderApp('/rooms/gone');
    expect(await screen.findByText('this room has closed')).toBeInTheDocument();
    // one way to open a room on the page, not two
    expect(within(screen.getByRole('main')).getAllByRole('button', { name: 'Open a room' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Sunday reset' })).toBeInTheDocument();
    expect(screen.getByText('It was in Night owls. Nothing in it was kept.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Open now in Night owls' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Night owls' })).toBeInTheDocument();
  });
});

describe('posting', () => {
  it('posts styled words to a space; it shows in the feed and in your posts', async () => {
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'Post here' }));
    const sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    await userEvent.type(
      within(sheet).getByRole('textbox', { name: 'What you want to say' }),
      'Made it through Tuesday.',
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Proud' }));
    await press(() => within(sheet).getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Made it through Tuesday.')).toBeInTheDocument();
    const mine = await api.myPosts();
    expect(mine[0]).toMatchObject({ text: 'Made it through Tuesday.', spaceId: 'night', mood: 'Proud' });
  });

  it('posts a list', async () => {
    renderApp('/out-there?space=scared');
    await userEvent.click(await screen.findByRole('button', { name: 'Post here' }));
    const sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'List' }));
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'List title' }), 'Tiny wins');
    await userEvent.type(
      within(sheet).getByRole('textbox', { name: 'List items, one per line' }),
      'Slept{Enter}Ate{Enter}',
    );
    await press(() => within(sheet).getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Tiny wins')).toBeInTheDocument();
  });

  it('a host can choose to say yes to added time; then others ask, and the host answers', async () => {
    const id = await api.openRoom({
      title: 'Ask first',
      topic: '',
      spaceId: 'night',
      cap: 4,
      minutes: 15,
      hostApprovesTime: true,
    });
    const real = Date.now.bind(Date);
    const later = vi.spyOn(Date, 'now').mockImplementation(() => real() + 8 * 60_000); // 7 minutes left
    const view = api.roomView.bind(api);
    try {
      // seen by someone who isn't a host: they ask
      const guest = vi.spyOn(api, 'roomView').mockImplementation(async (rid) => {
        const v = await view(rid);
        return v && { ...v, isHost: false };
      });
      const ask = vi.spyOn(api, 'moreRoomTime').mockResolvedValue({ endsAt: real() + 7 * 60_000, asked: true });
      const { unmount } = renderApp(`/rooms/${id}`);
      let r = await screen.findByRole('region', { name: 'Ask first' });
      const add = within(r).getByRole('region', { name: 'Add time' });
      expect(within(add).getByText('Still talking? Ask the host for more time.')).toBeInTheDocument();
      await userEvent.click(within(add).getByRole('button', { name: '+ 30 min' }));
      expect(await screen.findByText('Asked the host.')).toBeInTheDocument();
      expect(ask).toHaveBeenCalledWith(30);
      unmount();
      guest.mockRestore();
      ask.mockRestore();

      // the host sees the ask and says yes
      vi.spyOn(api, 'roomView').mockImplementation(async (rid) => {
        const v = await view(rid);
        return v && { ...v, timeAsk: { minutes: 30, by: { ...v.room.hosts[0]!, id: 'kito', name: 'Kito' } } };
      });
      const answer = vi.spyOn(api, 'answerRoomTime').mockResolvedValue(undefined);
      renderApp(`/rooms/${id}`);
      r = await screen.findByRole('region', { name: 'Ask first' });
      const asked = within(r).getByRole('region', { name: 'Asked for more time' });
      expect(within(asked).getByText('Kito asked for 30 min more.')).toBeInTheDocument();
      await userEvent.click(within(asked).getByRole('button', { name: 'Yes' }));
      await waitFor(() => expect(answer).toHaveBeenCalledWith(true));
    } finally {
      vi.restoreAllMocks();
      later.mockRestore();
    }
  });

  it('opening a room: added time is anyone’s unless you choose to say yes first', async () => {
    const open = vi.spyOn(api, 'openRoom');
    renderApp('/out-there?space=night');
    await userEvent.click(
      (await within(await screen.findByRole('main')).findAllByRole('button', { name: 'Open a room' }))[0]!,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Open a room' });
    expect(
      await within(sheet).findByRole('button', { name: 'Anyone inside adds it', pressed: true }),
    ).toBeInTheDocument();
    await userEvent.type(await within(sheet).findByLabelText('Room name'), 'Careful one');
    await userEvent.click(within(sheet).getByRole('button', { name: 'I say yes first' }));
    await press(() => within(sheet).getByRole('button', { name: 'Open the room' }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(open.mock.calls[0]![0]).toMatchObject({ title: 'Careful one', hostApprovesTime: true });
    open.mockRestore();
  });

  it('in a room’s last minutes, anyone inside can add time', async () => {
    const id = await api.openRoom({ title: 'Short one', topic: '', spaceId: 'night', cap: 4, minutes: 15 });
    const real = Date.now.bind(Date);
    const later = vi.spyOn(Date, 'now').mockImplementation(() => real() + 8 * 60_000); // 7 minutes left
    try {
      renderApp(`/rooms/${id}`);
      const r = await screen.findByRole('region', { name: 'Short one' });
      const add = within(r).getByRole('region', { name: 'Add time' });
      expect(within(add).getByText('This room ends in 7 min.')).toBeInTheDocument();
      await userEvent.click(within(add).getByRole('button', { name: '+ 30 min' }));
      expect(await screen.findByText('Added 30 min.')).toBeInTheDocument();
      await waitFor(() => expect(within(r).queryByRole('region', { name: 'Add time' })).not.toBeInTheDocument());
      expect(within(r).getByText(/ends in 37 min/)).toBeInTheDocument();
      expect((await api.rooms()).find((x) => x.id === id)!.spaceName).toBe('Night owls');
    } finally {
      later.mockRestore();
    }
  });
});
