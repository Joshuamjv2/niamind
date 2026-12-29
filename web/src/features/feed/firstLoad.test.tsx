import { screen, waitFor } from '@testing-library/react';
import { db } from '@/data/api/mock/state';
import { api, type Space } from '@/data/api';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

it('the empty feed waits for the suggestions above it, so it doesn’t show in one place and then jump', async () => {
  server.use(...signedInHandlers());
  const [one] = await api.spaces();
  vi.spyOn(api, 'spaces').mockResolvedValue([one!]);
  vi.spyOn(api, 'feed').mockResolvedValue([]);
  let answer: (s: Space[]) => void = () => undefined;
  const asked = vi.spyOn(api, 'spacesForYou').mockReturnValue(new Promise((r) => (answer = r)));
  renderApp('/out-there');
  await waitFor(() => expect(asked).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'No posts yet' })).toBeNull();
  answer([]);
  expect(await screen.findByRole('region', { name: 'No posts yet' })).toBeInTheDocument();
});

it('a space’s dot goes once you’ve looked, and is still gone after a reload', async () => {
  server.use(...signedInHandlers());
  const night = db.spaces.find((s) => s.id === 'night')!;
  Object.assign(night, { fresh: true, live: false });
  const first = renderApp('/out-there?space=night');
  const tab = () => screen.findByRole('button', { name: 'Night owls' });
  expect(await tab()).toBeInTheDocument();
  await waitFor(() => expect(night.fresh).toBe(false));
  first.unmount();
  renderApp('/out-there');
  expect(await tab()).toBeInTheDocument(); // not "Night owls, new posts"
});
