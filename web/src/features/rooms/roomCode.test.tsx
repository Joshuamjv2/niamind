import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { mockTiming } from '@/data/api/mockDb';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { useRoomUi } from './roomStore';
import { press } from '@/test/press';

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
  Object.assign(
    db.rooms.find((r) => r.id === 'r1')!,
    { private: true, locked: true, code: '482913' },
  );
});
afterEach(() => api.leaveRoom());

const inside = () => screen.findByRole('region', { name: 'Late night, no talking required' });

it('a link with the code walks straight in, and the code leaves the address', async () => {
  const { router } = renderApp('/rooms/r1?code=482913');
  await inside();
  await waitFor(() => expect(router.state.location.searchStr).toBe(''));
  expect(await api.currentRoom()).toBe('r1');
});

it('anyone else’s link, or an old code, asks for it', async () => {
  const { router } = renderApp('/rooms/r1?code=111111');
  const door = within(await screen.findByRole('region', { name: 'A private room' }));
  expect(router.state.location.search).toEqual({ code: 'ask' });
  await userEvent.type(door.getByLabelText('The room’s code'), '222222');
  await userEvent.click(door.getByRole('button', { name: 'Come in' }));
  expect(await door.findByRole('alert')).toHaveTextContent('That code doesn’t open a room.');
  await userEvent.type(door.getByLabelText('The room’s code'), '482913');
  await userEvent.click(door.getByRole('button', { name: 'Come in' }));
  await inside();
});

it('tapping one in the app asks for it too', async () => {
  renderApp('/');
  await screen.findAllByRole('button', { name: /^Start something/ });
  act(() => useRoomUi.getState().askJoin('r1'));
  const sheet = within(await screen.findByRole('dialog', { name: /^Join Late night/ }));
  expect(sheet.getByText('Type the 6-digit code to come in')).toBeInTheDocument();
  await userEvent.type(sheet.getByLabelText('The room’s code'), '482913');
  await userEvent.click(sheet.getByRole('button', { name: 'Come in' }));
  await inside();
});

it('opening one: only its host has the code, shares it and can change it', async () => {
  renderApp('/out-there?space=night');
  await userEvent.click((await screen.findAllByRole('button', { name: 'Open a room' }))[0]!);
  const sheet = within(await screen.findByRole('dialog', { name: 'Open a room' }));
  await userEvent.type(await sheet.findByLabelText('Room name'), 'Altos only');
  await userEvent.click(sheet.getByRole('button', { name: 'Private' }));
  await press(() => sheet.getByRole('button', { name: 'Open the room' }));
  const r = within(await screen.findByRole('region', { name: 'Altos only' }));
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  await userEvent.click(r.getByRole('button', { name: 'Invite' }));
  await userEvent.click(await screen.findByRole('button', { name: /^Share a link/ }));
  await waitFor(() =>
    expect((writeText.mock.lastCall as unknown as string[] | undefined)?.[0]).toMatch(/\/rooms\/r\d+$/),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Copy code' })); // passed on apart from the link
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('482913'));
  await userEvent.keyboard('{Escape}');
  await userEvent.click(r.getByRole('button', { name: /^Host tools/ }));
  expect(r.getByText('482 913')).toBeInTheDocument();
  await userEvent.click(r.getByRole('button', { name: 'New code' }));
  await waitFor(() => expect(r.queryByText('482 913')).toBeNull());
  vi.unstubAllGlobals();
});
