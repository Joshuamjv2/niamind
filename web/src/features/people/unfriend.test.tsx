import { screen, waitFor, within } from '@testing-library/react';
import { api } from '@/data/api';
import { PEOPLE } from '@/mocks/data';
import { signedInHandlers } from '@/test/api';
import { press } from '@/test/press';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { usePersonSheet } from './personSheetStore';

const sam = PEOPLE.find((p) => p.id === 'sam')!;

it('a friend can be let go, once you say you’re sure', async () => {
  server.use(...signedInHandlers());
  vi.spyOn(api, 'personCard').mockResolvedValue({ person: sam, relation: 'friends', shared: [] });
  const gone = vi.spyOn(api, 'unfriend').mockResolvedValue(true);
  renderApp('/');
  await screen.findByRole('main');
  usePersonSheet.getState().open(sam.id);
  await press(() => screen.getByRole('button', { name: 'Unfriend' }));
  const sure = within(await screen.findByRole('dialog', { name: `Unfriend ${sam.name}?` }));
  expect(gone).not.toHaveBeenCalled();
  await press(() => sure.getByRole('button', { name: 'Unfriend' }));
  await waitFor(() => expect(gone).toHaveBeenCalledWith(sam.id));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  vi.restoreAllMocks();
});

it('your own card: your face opens big, and its pencil changes it', async () => {
  server.use(...signedInHandlers());
  vi.spyOn(api, 'personCard').mockResolvedValue({ person: sam, relation: 'me', shared: [] });
  renderApp('/');
  await screen.findByRole('main');
  usePersonSheet.getState().open(sam.id);
  const card = within(await screen.findByRole('dialog', { name: sam.name }));
  await press(() => card.getByRole('button', { name: /face bigger$/ }));
  await press(() => screen.getByRole('button', { name: 'Change your face' }));
  expect(await screen.findByRole('dialog', { name: 'Make your face' })).toBeInTheDocument();
  vi.restoreAllMocks();
});
