import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { journalApi, mockJournal } from '@/data/api/journal';
import { LEGACY, PhoneJournal } from '@/data/device/db';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

beforeEach(async () => {
  server.use(...signedInHandlers());
  await journalApi.save([{ id: 'p1', kind: 'journal', row: { id: 'p1', date: 1, text: 'Dear me', ctx: null } }]);
});
const dialog = async (name: string) => within(await screen.findByRole('dialog', { name }));
const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));

it('lock it from the journal itself, close it, open it, take the lock off', async () => {
  renderApp('/journal?tab=notebook');
  expect(await screen.findByText('Dear me')).toBeInTheDocument();
  await click('Lock');
  let box = await dialog('Choose your lock');
  await userEvent.type(box.getByLabelText('Something easy to remember'), 'tea');
  expect(box.getByRole('button', { name: 'Lock my journal' })).toBeDisabled();
  await userEvent.type(box.getByLabelText('Something easy to remember'), 's');
  await userEvent.click(box.getByRole('button', { name: 'Lock my journal' }));
  await waitFor(() => expect(mockJournal.word).toBe('teas'));

  await click('Lock');
  box = await dialog('Your journal’s lock');
  await userEvent.click(box.getByRole('button', { name: 'Close it now' }));
  const word = await screen.findByLabelText('Your lock');
  expect(screen.queryByText('Dear me')).toBeNull();
  await userEvent.type(word, 'nope');
  await click('Open');
  expect(await screen.findByText('That isn’t it. Try again.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Your lock'), 'teas');
  await click('Open');
  expect(await screen.findByText('Dear me')).toBeInTheDocument();

  await click('Lock');
  box = await dialog('Your journal’s lock');
  await userEvent.click(box.getByRole('button', { name: 'Take the lock off' }));
  await waitFor(() => expect(mockJournal.word).toBeNull());
});

it('locked: Home shows none of it; forgotten, the emailed code takes the lock off', async () => {
  await journalApi.save([
    { id: 't1', kind: 'todos', row: { id: 't1', date: 1, text: 'Call Mum', done: false, rem: null } },
    { id: 'n1', kind: 'affirmations', row: { id: 'n1', date: 1, text: 'You are enough' } },
    { id: 'shown', kind: 'kv', row: { id: 'shown', date: 1, value: 'n1' } },
  ]);
  mockJournal.word = 'teas';
  const { router } = renderApp('/');
  const open = await screen.findByRole('link', { name: /Open your journal/ });
  for (const t of ['Call Mum', 'You are enough']) expect(screen.queryByText(t)).toBeNull();
  await userEvent.click(open);
  await click('Forgot it?');
  await userEvent.click((await dialog('Forgot your lock?')).getByRole('button', { name: /Email me a code/ }));
  const box = await dialog('Check your email');
  await userEvent.type(box.getByLabelText('The code from the email'), '123456');
  await userEvent.click(box.getByRole('button', { name: 'Take the lock off' }));
  expect(await screen.findByText('Dear me')).toBeInTheDocument();
  await router.navigate({ to: '/' });
  expect(await screen.findByText('You are enough')).toBeInTheDocument();
});

it('asks once about a journal still on the phone; put off, it waits in the journal', async () => {
  const old = new PhoneJournal(LEGACY);
  await old.journal.add({ id: 'old1', date: Date.now(), text: 'From before', ctx: null });
  const first = renderApp('/journal?tab=notebook');
  const box = await dialog('Move your journal to your account?');
  expect(box.getByText('1 page, the last from today.')).toBeInTheDocument();
  await userEvent.click(box.getByRole('button', { name: 'Not now' }));
  first.unmount();
  renderApp('/journal?tab=notebook');
  const card = await screen.findByRole('region', { name: 'Not in your account yet' });
  expect(screen.queryByRole('dialog', { name: 'Move your journal to your account?' })).toBeNull();
  await userEvent.click(within(card).getByRole('button', { name: 'Move it' }));
  await userEvent.click((await dialog('Move your journal to your account?')).getByRole('button', { name: 'Move it' }));
  expect(await screen.findByText('From before')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Not in your account yet' })).toBeNull());
  await old.delete();
});
