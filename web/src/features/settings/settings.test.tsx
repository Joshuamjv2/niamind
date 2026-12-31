import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

beforeEach(() => server.use(...signedInHandlers()));

it('is one short list: a line says how it’s set, opens its page, and the arrow comes back', async () => {
  renderApp('/settings');
  await userEvent.click(await screen.findByRole('link', { name: /^Look and feel/ }));
  expect(await screen.findByRole('heading', { name: 'Look and feel' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Dusk/ }));
  await userEvent.click(screen.getByRole('link', { name: 'Back to settings' }));
  expect(await screen.findByRole('link', { name: /Look and feel.*Dusk/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to your profile' })).toBeInTheDocument();
});

it('spaces to join come first on Home until you’re in one', async () => {
  const all = await api.spaces();
  const mine = vi.spyOn(api, 'spaces').mockResolvedValue([]);
  const first = renderApp('/');
  await userEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
  expect(await screen.findByRole('heading', { name: 'Spaces for you' })).toBeInTheDocument();
  first.unmount();
  mine.mockResolvedValue(all);
  renderApp('/');
  expect(await screen.findByRole('link', { name: /Night owls/ })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Spaces for you' })).toBeNull();
  vi.restoreAllMocks();
});
