import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { book, draftRepo, todoRepo } from '@/data/journal/book';
import { SAFE_MS, useWriting } from '@/features/journal/draftStore';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { half } from './half';

beforeEach(() => server.use(...signedInHandlers()));

it('a half-written letter is there again, to the same person, until it’s sealed', async () => {
  const to = (await api.circle()).friends[0]!;
  const first = renderApp(`/letters/new?to=${to.id}`);
  await screen.findByRole('textbox', { name: 'Your letter' });
  await userEvent.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Dear you, the rain');
  first.unmount();
  renderApp('/letters/new');
  expect(await screen.findByRole('textbox', { name: 'Your letter' })).toHaveValue('Dear you, the rain');
  await waitFor(() => expect(document.querySelector('[aria-pressed=true]')).toHaveTextContent(to.name));
  await userEvent.clear(screen.getByRole('textbox', { name: 'Your letter' }));
  expect(half.newest('u1', 'letter.')).toBeNull();
});

it('is only for whoever wrote it, for three days, and goes when they sign out', () => {
  half.put('u1', 'post', { text: 'hello' });
  expect(half.get('u2', 'post')).toBeNull();
  vi.useFakeTimers({ now: Date.now() + 4 * 24 * 3600_000 });
  expect(half.get('u1', 'post')).toBeNull();
  vi.useRealTimers();
  half.put('u1', 'note', 'milk');
  half.forget('u1');
  expect(half.get('u1', 'note')).toBeNull();
});

it('a journal page is kept as it’s written, once, and saving it leaves no draft behind', async () => {
  renderApp('/journal?tab=notebook');
  await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
  const page = screen.getByRole('textbox', { name: 'Write a page' });
  await userEvent.type(page, 'Rain on');
  await waitFor(() => expect(book.drafts.toArray().map((d) => d.text)).toEqual(['Rain on']), { timeout: SAFE_MS * 3 });
  expect(screen.queryByText('drafts')).toBeNull(); // it's the page in front of you, not another one
  await userEvent.type(page, ' the roof');
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pagehide')); // the app closes
  expect(book.drafts.toArray().map((d) => d.text)).toEqual(['Rain on the roof']);
  await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
  await waitFor(() => expect(book.drafts.toArray()).toEqual([]));
  expect(useWriting.getState().safe).toBeUndefined();
});

it('a page left on Home comes back there, even with things to do', async () => {
  await todoRepo.add('Buy bread');
  draftRepo.keep(undefined, 'Walked home');
  renderApp('/');
  expect(await screen.findByRole('textbox', { name: 'Your page' })).toHaveValue('Walked home');
  expect(screen.getByText('where you left off')).toBeInTheDocument();
});
