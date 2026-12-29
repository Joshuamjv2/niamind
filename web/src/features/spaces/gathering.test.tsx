import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useSpaces } from './store';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { db } from '@/data/api/mock/state';
import { server } from '@/test/server';

it('a space still waiting for people: no posting, just inviting', async () => {
  server.use(...signedInHandlers());
  const [first, ...rest] = await api.spaces();
  vi.spyOn(api, 'spaces').mockResolvedValue([{ ...first!, gathering: true, opensWith: 5, needs: 2 }, ...rest]);
  renderApp(`/out-there?space=${first!.id}`);
  const line = await screen.findByText('2 more people and this space opens');
  // three cards taken, two empty
  const cards = [...line.parentElement!.querySelectorAll('[data-card]')].map((c) => c.getAttribute('data-card'));
  expect(cards).toEqual(['taken', 'taken', 'taken', 'empty', 'empty']);
  const page = within(screen.getByRole('region', { name: first!.title }));
  expect(page.getByRole('button', { name: 'Invite friends' })).toBeInTheDocument();
  expect(page.queryByRole('button', { name: 'Post here' })).toBeNull();
  expect(page.queryByRole('button', { name: 'Open a room' })).toBeNull();
});

it.each([
  ['a post from its own page', (id: string) => useRoomUi.getState().compose(id)],
  ['a room from its own page', (id: string) => useRoomUi.getState().startRoom(id)],
  ['a room from anywhere, when it is a favourite', () => useRoomUi.getState().startRoom(null)],
])('is never picked or offered: %s', async (_, open) => {
  server.use(...signedInHandlers());
  const [first, ...rest] = await api.spaces();
  const waiting = { ...first!, gathering: true, opensWith: 5, needs: 2 };
  const name = new RegExp(waiting.title.split(',')[0]!);
  vi.spyOn(api, 'spaces').mockResolvedValue([waiting, ...rest]);
  useSpaces.setState({ favourites: [waiting.id] });
  renderApp('/journal');
  await screen.findByRole('main');
  act(() => open(waiting.id));
  const pick = await screen.findByRole('button', { name: /^In which space: (?!choose)/ });
  await waitFor(() => expect(pick).not.toHaveAccessibleName(name));
  await userEvent.click(pick);
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name })).toBeNull();
});

it('says how many are missing before and after joining, and doesn’t offer a post', async () => {
  server.use(...signedInHandlers());
  const money = db.spaces.find((s) => s.id === 'money')!;
  Object.assign(money, { gathering: true, opensWith: 5, needs: 3, joined: false });
  const join = api.joinSpace;
  vi.spyOn(api, 'joinSpace').mockImplementation(async (...a) => {
    const r = await join(...a);
    money.needs = 2;
    return r;
  });
  renderApp('/spaces');
  const card = (await screen.findByRole('heading', { name: money.title })).closest('article')!;
  expect(within(card).getByText('3 more to open')).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: 'Have a look' }));
  const sheet = within(await screen.findByRole('dialog', { name: money.title }));
  expect(await sheet.findByText('3 more people and this space opens')).toBeInTheDocument();
  await userEvent.click(sheet.getByRole('button', { name: /join/i }));
  expect(await screen.findByText(`You joined ${money.title}. 2 more people and it opens.`)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Post' })).toBeNull();
  expect(await screen.findByText('2 more people and this space opens')).toBeInTheDocument();
});
