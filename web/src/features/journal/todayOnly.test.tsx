import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { deviceDb, isToday, journalRepo, quickRepo } from '@/data/device/db';

const DAY = 24 * 3_600_000;

beforeEach(async () => {
  server.use(...signedInHandlers());
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

describe('only today can be changed', () => {
  it('knows which day it is', () => {
    const now = new Date(2026, 11, 19, 18, 0);
    expect(isToday(new Date(2026, 11, 19, 0, 1).getTime(), now)).toBe(true);
    expect(isToday(new Date(2026, 11, 18, 23, 59).getTime(), now)).toBe(false);
  });

  it('today’s page can be edited; an earlier day’s cannot', async () => {
    await journalRepo.add('Today, slowly.');
    await deviceDb.journal.add({ id: 'old', date: Date.now() - 2 * DAY, text: 'Two days back.', ctx: null });
    const user = userEvent.setup();
    renderApp('/journal?tab=notebook');
    expect(await screen.findByText('Two days back.')).toBeInTheDocument();
    const edits = screen.getAllByRole('button', { name: /^Edit the page from/ });
    expect(edits).toHaveLength(1);

    await user.click(edits[0]!);
    const box = screen.getByRole('textbox', { name: 'Change this page' });
    await user.clear(box);
    await user.type(box, 'Today, slowly, then all at once.');
    await user.click(screen.getByRole('button', { name: 'Save page' }));
    await waitFor(async () => expect((await deviceDb.journal.toArray()).map((p) => p.text)).toContain('Today, slowly, then all at once.'), { timeout: 3000 });
    expect(await screen.findByText('Today, slowly, then all at once.', {}, { timeout: 3000 })).toBeInTheDocument();

    // and the store itself refuses an earlier day, whatever asks
    expect(await journalRepo.edit('old', { text: 'Changed?' })).toBe(false);
    expect((await deviceDb.journal.get('old'))!.text).toBe('Two days back.');
  });

  it('today’s sticky note can be edited; an earlier day’s cannot', async () => {
    await quickRepo.add('Buy bread');
    await deviceDb.quick.add({ id: 'old', date: Date.now() - DAY - 60_000, text: 'Yesterday’s thing' });
    const user = userEvent.setup();
    renderApp('/journal?tab=notes');
    expect(await screen.findByText('Yesterday’s thing')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Note: Yesterday’s thing' }));
    expect(await screen.findByRole('button', { name: 'Post it' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Note: Buy bread' }));
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const box = screen.getByRole('textbox', { name: 'Change this note' });
    await user.clear(box);
    await user.type(box, 'Buy bread and eggs');
    await user.click(within(box.closest('form')!).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.getByText('Buy bread and eggs')).toBeInTheDocument());

    expect(await quickRepo.edit('old', 'Changed?')).toBe(false);
  });
});
