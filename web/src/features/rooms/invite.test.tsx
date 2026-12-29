import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { mockTiming } from '@/data/api/mockDb';
import { useCreate } from '@/features/create/createStore';
import { API, apiError, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { pendingRoom, rememberRoomToJoin } from './pendingRoom';

const ID = '0199a1b2-0000-7000-8000-000000000001';
beforeEach(() => {
  localStorage.clear();
  mockTiming.chatterMs = 999_999;
  server.use(...signedInHandlers());
});
afterEach(async () => {
  useCreate.setState({ inviteRoom: null, inviteFor: null });
  await api.leaveRoom();
});

it('a room’s card invites friends, or shares its page', async () => {
  const sent = vi.spyOn(api, 'inviteToRoom');
  renderApp('/out-there?space=night');
  await userEvent.click((await screen.findAllByRole('button', { name: /Late night, no talking required/ }))[0]!);
  const card = within(await screen.findByRole('dialog', { name: /^Join Late night/ }));
  await userEvent.click(card.getByRole('button', { name: 'Invite' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Invite to this room' }));
  expect(sheet.getByRole('button', { name: /^Share a link/ })).toBeInTheDocument();
  expect(sheet.queryByRole('button', { name: /Write them a letter/ })).toBeNull();
  await userEvent.click(await sheet.findByRole('checkbox', { name: /Sam/ }));
  await userEvent.click(sheet.getByRole('button', { name: /Send 1 invite/ }));
  await waitFor(() => expect(sent).toHaveBeenCalledWith('r1', ['sam']));
});

it('from outside its space: the space first, then into the room', async () => {
  const space = db.spaces.find((s) => !s.joined && s.status === 'open' && !s.private)!;
  const view = vi.spyOn(api, 'roomView').mockResolvedValue(null);
  vi.spyOn(api, 'roomOutside').mockResolvedValue({ title: 'Slow week', spaceId: space.id });
  const went = vi.spyOn(api, 'joinRoom').mockResolvedValue({ waiting: false });
  renderApp(`/rooms/${ID}`);
  expect(await screen.findByRole('heading', { name: space.title })).toBeInTheDocument();
  expect(screen.getByText('Slow week')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /and go to the room$/ }));
  await waitFor(() => expect(went).toHaveBeenCalledWith(ID));
  view.mockRestore();
});

it('not signed in: sign up first, and the room is remembered', async () => {
  server.use(http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'invalid_token')));
  const { router } = renderApp(`/come/${ID}?in=night-owls`);
  await waitFor(() => expect(router.state.location.pathname).toBe('/auth/signup'));
  expect(pendingRoom()).toEqual({ id: ID, in: 'night-owls' });
});

it('signed in with a room waiting: straight there, once', async () => {
  rememberRoomToJoin({ id: ID });
  const { router } = renderApp('/');
  await waitFor(() => expect(router.state.location.pathname).toBe(`/rooms/${ID}`));
  expect(pendingRoom()).toBeNull();
});
