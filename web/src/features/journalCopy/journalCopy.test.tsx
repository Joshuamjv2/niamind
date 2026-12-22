import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { deviceDb, journalRepo } from '@/data/device/db';
import { mockJournal } from '@/data/api/journal';
import { lockKey, newKey } from '@/data/journal/lock';
import { resetJournalCopy } from '@/data/journal/sync';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { useCopySheet } from './copyStore';

beforeEach(async () => {
  server.use(...signedInHandlers());
  await resetJournalCopy();
  useCopySheet.setState({ step: null });
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});
const dialog = (name: string) => screen.findByRole('dialog', { name });
const tap = async (name: string | RegExp, within_?: HTMLElement) =>
  userEvent.click(await (within_ ? within(within_) : screen).findByRole('button', { name }));

it('keeps a copy from Settings: whose it is, the code, then copied', async () => {
  await journalRepo.add('Dear me');
  renderApp('/settings');
  await tap('Keep a copy in my account');
  await tap('Keep a copy', await dialog('Keep a copy of your journal'));
  await tap('It’s mine', await dialog('Is this your journal?'));
  const box = await dialog('Your journal code');
  expect(box.querySelector('[tabindex="-1"]')).toHaveFocus();
  expect(within(box).getByTestId('journal-code').textContent!.split(' ')).toHaveLength(5);
  await tap('Continue', box);
  expect(within(box).getByRole('alert')).toHaveTextContent('Save your code first');
  await userEvent.click(within(box).getByRole('checkbox', { name: 'I’ve saved my code' }));
  await tap('Continue', box);
  await tap('Done', await dialog('Your journal is ready'));
  expect(mockJournal.held!.items.size).toBe(1);
  expect(await screen.findByText(/^Copied today at/)).toBeInTheDocument();

  await tap('Stop keeping a copy');
  await tap('Stop', await dialog('Stop keeping a copy?'));
  expect(await screen.findByText('Only on this device.')).toBeInTheDocument();
  expect(mockJournal.held).toBeNull();
  expect(await deviceDb.journal.count()).toBe(1);
});

it('an empty journal skips “whose is it”, and their own code has to be long enough', async () => {
  renderApp('/settings');
  await tap('Keep a copy in my account');
  await tap('Keep a copy', await dialog('Keep a copy of your journal'));
  const box = await dialog('Your journal code');
  await tap('Choose my own instead', box);
  const field = within(box).getByRole('textbox', { name: 'Your own code' });
  await userEvent.type(field, 'short');
  await tap('Continue', box);
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription(/at least 12 characters/);
});

it('opens on a new device from the journal: wrong code, no code, right code', async () => {
  mockJournal.held = { copy: { ...(await lockKey(newKey(), 'river lamp mango quiet stone')), id: crypto.randomUUID(), seq: 0, items: 0, updated_at: '' }, items: new Map() };
  renderApp('/journal');
  await tap('Open it');
  const box = await dialog('Open your journal');
  const field = within(box).getByRole('textbox', { name: 'Your journal code' });
  await userEvent.type(field, 'river lamp mango quiet stove');
  await tap('Open', box);
  await waitFor(() => expect(field).toHaveAccessibleDescription(/That code doesn’t open it/));
  await tap('I don’t have my code', box);
  await tap('Back', await dialog('No code?'));
  const back = await dialog('Open your journal');
  await userEvent.click(within(back).getByRole('textbox', { name: 'Your journal code' }));
  await userEvent.paste('River Lamp Mango Quiet Stone');
  await tap('Open', back);
  await tap('Done', await dialog('Your journal is ready'));
  await waitFor(() => expect(screen.queryByText('Your journal is locked on this device.')).toBeNull());
});

it('a lost code can only delete the copy, after making sure', async () => {
  mockJournal.held = { copy: { ...(await lockKey(newKey(), 'river lamp mango quiet stone')), id: crypto.randomUUID(), seq: 0, items: 0, updated_at: '' }, items: new Map() };
  await journalRepo.add('written here');
  renderApp('/journal');
  await tap('Open it');
  await tap('It’s mine', await dialog('Is this your writing?'));
  await tap('I don’t have my code', await dialog('Open your journal'));
  await tap('Start a new journal', await dialog('No code?'));
  expect(mockJournal.held).not.toBeNull();
  await tap('Delete the copy', await dialog('Start a new journal?'));
  await waitFor(() => expect(mockJournal.held).toBeNull());
  expect(await deviceDb.journal.count()).toBe(1);
});
