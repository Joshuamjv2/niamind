import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { PLAIN_POST } from '@/features/journal/look';
import { useRoomUi } from '@/features/rooms/roomStore';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

/** In one space, still filling up; money and the rest can be joined. */
function onlyWaiting() {
  server.use(...signedInHandlers());
  for (const s of db.spaces) s.joined = false;
  Object.assign(
    db.spaces.find((s) => s.id === 'night')!,
    { joined: true, gathering: true, opensWith: 5, needs: 2 },
  );
}

it('to post you join a space first; then it’s chosen, and what you came with is still there', async () => {
  onlyWaiting();
  renderApp('/journal');
  await screen.findByRole('main');
  act(() => useRoomUi.getState().compose(null, { text: 'From my journal', look: PLAIN_POST }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Post to a space' }));
  expect(await sheet.findByText('Join a space first')).toBeInTheDocument();
  expect(sheet.queryByRole('button', { name: 'Post' })).toBeNull();
  expect(sheet.queryByText('Night owls')).toBeNull();
  const first = (await sheet.findAllByRole('button', { name: /^Join / }))[0]!;
  const title = first.getAttribute('aria-label')!.replace('Join ', '');
  await userEvent.click(first);
  const card = within(await screen.findByRole('dialog', { name: title }));
  await userEvent.click(card.getByRole('button', { name: /join$/i }));
  expect(await sheet.findByRole('button', { name: `In which space: ${title.split(',')[0]}` })).toBeInTheDocument();
  expect(sheet.getByRole('textbox', { name: 'What you want to say' })).toHaveValue('From my journal');
});

it('the same for a room; with nothing to join, find or start one', async () => {
  onlyWaiting();
  vi.spyOn(api, 'spacesForYou').mockResolvedValue([]);
  const { router } = renderApp('/journal');
  await screen.findByRole('main');
  act(() => useRoomUi.getState().startRoom(null));
  const sheet = within(await screen.findByRole('dialog', { name: 'Open a room' }));
  expect(await sheet.findByRole('button', { name: 'Start a space' })).toBeInTheDocument();
  await userEvent.click(sheet.getByRole('button', { name: 'Find a space' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/spaces'));
  expect(useRoomUi.getState().openRoomSpace).toBeUndefined();
});
