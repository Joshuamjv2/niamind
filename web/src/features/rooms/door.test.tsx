import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { db } from '@/data/api/mock/state';

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
});
afterEach(async () => {
  db.doors = {};
  await api.leaveRoom();
});

describe('at the door', () => {
  it('waits for the host, and goes in once let in', async () => {
    db.doors.r1 = { shut: true };
    expect(await api.joinRoom('r1')).toEqual({ waiting: true });
    renderApp('/rooms/r1');
    expect(await screen.findByText('You knocked')).toBeInTheDocument();
    expect(screen.getByText(/^Waiting for \w+ to let you in$/)).toBeInTheDocument();
    db.doors.r1 = {};
    expect(await screen.findByRole('button', { name: 'Leave' }, { timeout: 8000 })).toBeInTheDocument();
  }, 12_000);

  it('someone removed is told once and for all', async () => {
    db.doors.r1 = { removed: ['me'] };
    renderApp('/rooms/r1');
    expect(await screen.findByText('The host removed you from this room')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find another room' })).toBeInTheDocument();
  });
});

describe('hosting', () => {
  it('lets people in, and removes someone from their card', async () => {
    const id = await api.openRoom({ title: 'Tea', topic: '', spaceId: 'night', cap: 8 });
    db.doors[id] = { knocks: ['kito', 'amara'] };
    renderApp(`/rooms/${id}`);
    const door = await screen.findByRole('region', { name: 'At the door' });
    await userEvent.click(within(door).getByRole('button', { name: /^Not now, Amara/ }));
    const kito = within(door).getByRole('button', { name: /^Let Kito/ });
    await waitFor(() => expect(kito).toBeEnabled());
    await userEvent.click(kito);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'At the door' })).toBeNull());
    await userEvent.click(await screen.findByRole('button', { name: 'Host tools' }));
    await userEvent.click((await screen.findAllByRole('button', { name: /^Kito/ })).at(-1)!);
    const card = await screen.findByRole('dialog');
    await userEvent.click(await within(card).findByRole('button', { name: 'Remove from room' }));
    expect(within(card).getByText(/can never come back/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Remove' }));
    await waitFor(async () => expect((await api.roomView(id))!.room.faces.some((f) => f.name === 'Kito')).toBe(false));
  });

  it('can let people come straight in, when opening it or later', async () => {
    const open = vi.spyOn(api, 'openRoom');
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'Open a room' }));
    const sheet = await screen.findByRole('dialog', { name: 'Open a room' });
    await userEvent.type(await within(sheet).findByLabelText('Room name'), 'Tea');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Straight in' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Open the room' }));
    expect(open.mock.calls[0]![0].knock).toBe(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Host tools' }));
    expect(screen.getByRole('button', { name: 'Straight in' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'I let people in' }));
    await waitFor(async () => expect((await api.roomView((await api.currentRoom())!))!.room.knock).toBe(true));
  });
});
