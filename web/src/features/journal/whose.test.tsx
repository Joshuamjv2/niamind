import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { deviceDb } from '@/data/device/db';

it('asks before anything of the journal shows, then opens the app', async () => {
  server.use(...signedInHandlers());
  localStorage.setItem('niamind.welcomed.u1', '1');
  localStorage.setItem('niamind.welcomed.u2', '1');
  await deviceDb.journal.add({ id: 'x', date: Date.now() - 86_400_000, text: 'A private thought', ctx: null });
  renderApp('/journal?tab=notebook');
  expect(await screen.findByRole('heading', { name: 'Is this journal yours?' })).toBeInTheDocument();
  expect(screen.getByText('1 page, the last from yesterday')).toBeInTheDocument();
  expect(screen.queryByText('A private thought')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'No, start mine empty' }));
  expect(await screen.findByRole('heading', { name: 'Your journal' })).toBeInTheDocument();
  expect(screen.queryByText('A private thought')).toBeNull();
  localStorage.clear();
});
