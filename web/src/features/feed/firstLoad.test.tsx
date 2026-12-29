import { screen, waitFor } from '@testing-library/react';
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
