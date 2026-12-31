import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

it('friends see you in a space only if you switch it on, as you join or later', async () => {
  server.use(...signedInHandlers());
  const join = vi.spyOn(api, 'joinSpace');
  renderApp('/spaces');
  const card = (await screen.findByRole('heading', { name: 'Slow mornings' })).closest('article') as HTMLElement;
  await userEvent.click(within(card).getByRole('button', { name: 'Slow mornings' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Slow mornings' }));
  const on = sheet.getByRole('switch', { name: 'Let my friends see I’m here' });
  expect(on).not.toBeChecked();
  await userEvent.click(on);
  await userEvent.click(sheet.getByRole('button', { name: /oin$/ }));
  await waitFor(() => expect(join.mock.lastCall?.[1]).toMatchObject({ shown: true }));

  await userEvent.click(await screen.findByRole('button', { name: 'More for Slow mornings' }));
  const menu = within(await screen.findByRole('dialog', { name: 'Slow mornings' }));
  const now = menu.getByRole('switch', { name: 'Let my friends see I’m here' });
  expect(now).toBeChecked();
  await userEvent.click(now);
  await waitFor(() => expect(db.spaces.find((s) => s.title === 'Slow mornings')!.shown).toBe(false));
});
