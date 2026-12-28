import { screen, within } from '@testing-library/react';
import { api } from '@/data/api';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

it('a space still waiting for people: no posting, just inviting', async () => {
  server.use(...signedInHandlers());
  const [first, ...rest] = await api.spaces();
  vi.spyOn(api, 'spaces').mockResolvedValue([{ ...first!, gathering: true }, ...rest]);
  renderApp(`/out-there?space=${first!.id}`);
  expect(await screen.findByText('Opens when a few more join')).toBeInTheDocument();
  const page = within(screen.getByRole('region', { name: first!.title }));
  expect(page.getByRole('button', { name: 'Invite friends' })).toBeInTheDocument();
  expect(page.queryByRole('button', { name: 'Post here' })).toBeNull();
  expect(page.queryByRole('button', { name: 'Open a room' })).toBeNull();
});
