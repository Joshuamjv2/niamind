import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { db, person } from '@/data/api/mock/state';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

const space = (title: string) => db.spaces.find((s) => s.title === title)!;
beforeEach(() => server.use(...signedInHandlers()));

it('a private space: you ask, and can take it back', async () => {
  space('Slow mornings').private = true;
  const ask = vi.spyOn(api, 'askToJoin');
  renderApp('/spaces');
  const card = (await screen.findByRole('heading', { name: 'Slow mornings' })).closest('article')!;
  expect(within(card).getByRole('img', { name: 'Private' })).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: 'Slow mornings' }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Slow mornings' }));
  expect(sheet.queryByRole('button', { name: /^(Agree and join|Join)$/ })).toBeNull();
  await userEvent.type(sheet.getByRole('textbox', { name: 'Add a few words' }), 'Coffee first.');
  await userEvent.click(sheet.getByRole('button', { name: /sk to join$/ }));
  expect(await sheet.findByText('Asked. A keeper will answer.')).toBeInTheDocument();
  expect(ask.mock.lastCall?.[1]).toMatchObject({ words: 'Coffee first.', shown: false });
  await waitFor(() => expect(sheet.getByRole('button', { name: 'Take it back' })).toBeEnabled());
  await userEvent.click(sheet.getByRole('button', { name: 'Take it back' }));
  expect(await sheet.findByRole('button', { name: /sk to join$/ })).toBeInTheDocument();
});

it('its keepers let people in, one or all', async () => {
  const s = space('Night owls');
  const wants = (id: string, words = '') => ({ person: person(id), words, at: new Date().toISOString() });
  Object.assign(s, {
    private: true,
    canEdit: true,
    wantsIn: [wants('sam', 'I sing alto.'), wants('amara'), wants('ruth')],
  });
  const answer = vi.spyOn(api, 'answerAsks');
  renderApp(`/out-there?space=${s.id}`);
  const box = within(await screen.findByRole('region', { name: 'Asking to join' }));
  const sam = within(box.getByRole('listitem', { name: 'Sam' }));
  expect(sam.getByText('I sing alto.')).toBeInTheDocument();
  await userEvent.click(sam.getByRole('button', { name: 'Let in' }));
  await waitFor(() => expect(box.queryByRole('listitem', { name: 'Sam' })).toBeNull());
  await userEvent.click(box.getByRole('button', { name: 'Let everyone in' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Asking to join' })).toBeNull());
  expect(answer.mock.calls.map((c) => c.slice(1))).toEqual([
    [['sam'], true],
    [['amara', 'ruth'], true],
  ]);
});
