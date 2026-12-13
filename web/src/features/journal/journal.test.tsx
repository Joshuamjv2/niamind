import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { affirmRepo, deviceDb, draftRepo, journalRepo, quickRepo, todoRepo } from '@/data/device/db';
import { checkReminders } from './useReminders';
import { isoDay } from './dates';
import { FRESH, useWriting } from './draftStore';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  useWriting.getState().set(FRESH); // runs before the screen unmounts, so no stray draft is saved
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

const tabs = () => within(screen.getByRole('navigation', { name: 'Journal sections' }));

describe('device data', () => {
  it('seeds three affirmations once, even if asked twice at the same moment', async () => {
    await Promise.all([affirmRepo.ensureSeed(), affirmRepo.ensureSeed()]);
    expect(await deviceDb.affirmations.count()).toBe(3);
    expect(await affirmRepo.shownId()).toBe((await affirmRepo.list())[0]!.id);
  });

  it('always keeps one affirmation, and moves "showing" when the shown one goes', async () => {
    await affirmRepo.ensureSeed();
    const [a, b, c] = await affirmRepo.list();
    expect(await affirmRepo.remove(a!.id)).toBe(true);
    expect(await affirmRepo.shownId()).toBe(b!.id);
    expect(await affirmRepo.remove(b!.id)).toBe(true);
    expect(await affirmRepo.remove(c!.id)).toBe(false);
    expect(await affirmRepo.list()).toHaveLength(1);
  });

  it('ignores empty text everywhere', async () => {
    await Promise.all([journalRepo.add('  '), draftRepo.add(''), quickRepo.add('\n'), todoRepo.add(' ')]);
    expect(await deviceDb.journal.count() + (await deviceDb.drafts.count()) + (await deviceDb.quick.count()) + (await deviceDb.todos.count())).toBe(0);
  });
});

describe('reminders', () => {
  it('says a due reminder once, not every check', async () => {
    await todoRepo.add('Call Mum', { kind: 'once', date: isoDay(-1), time: '08:00' });
    await todoRepo.add('Not yet', { kind: 'once', date: isoDay(5), time: '08:00' });
    await todoRepo.add('Already done', { kind: 'once', date: isoDay(-1), time: '08:00' });
    const done = (await todoRepo.list()).find((t) => t.text === 'Already done')!;
    await todoRepo.toggle(done.id);

    await checkReminders();
    await checkReminders();
    const fired = (await todoRepo.list()).filter((t) => t.firedKey);
    expect(fired.map((t) => t.text)).toEqual(['Call Mum']);
  });

  it('a changed reminder can fire again', async () => {
    await todoRepo.add('Stretch', { kind: 'once', date: isoDay(-1), time: '08:00' });
    await checkReminders();
    const t = (await todoRepo.list())[0]!;
    expect(t.firedKey).toBeTruthy();
    await todoRepo.setReminder(t.id, { kind: 'once', date: isoDay(-1), time: '09:00' });
    expect((await todoRepo.list())[0]!.firedKey).toBeUndefined();
  });
});

describe('Notebook tab', () => {
  it('writes a page and keeps it', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'A quiet day.');
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(await screen.findByText('A quiet day.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Write a page' })).not.toBeInTheDocument();
    expect(await deviceDb.journal.count()).toBe(1);
  });

  it('keeps a draft, and resuming it puts the words back', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Not finished');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('drafts')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep writing' }));
    expect(screen.getByRole('textbox', { name: 'Write a page' })).toHaveValue('Not finished');
    expect(await deviceDb.drafts.count()).toBe(0);
  });

  it('saves half-written words as a draft when you walk away', async () => {
    const { router } = renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Leaving soon');
    await userEvent.click(screen.getByRole('link', { name: 'Back to Home' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(async () => expect((await deviceDb.drafts.toArray()).map((d) => d.text)).toEqual(['Leaving soon']));
  });

  it('styles a page: paper, handwriting and a mood', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Sunny again');
    await userEvent.click(screen.getByRole('button', { name: 'Make it yours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yellow' }));
    await userEvent.click(screen.getByRole('button', { name: 'Handwritten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Hopeful' }));
    expect((screen.getByRole('textbox', { name: 'Write a page' }) as HTMLElement).style.background).toMatch(/rgb\(245, 194, 66\)|#F5C242/i);
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(await screen.findByText('Feeling hopeful')).toBeInTheDocument();
    const [page] = await deviceDb.journal.toArray();
    expect(page!.look).toMatchObject({ bg: '#F5C242', font: 'hand', mood: 'Hopeful' });
  });

  it('a draft keeps its look', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Later');
    await userEvent.click(screen.getByRole('button', { name: 'Make it yours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lilac' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep writing' }));
    expect((screen.getByRole('textbox', { name: 'Write a page' }) as HTMLElement).style.background).toMatch(/rgb\(228, 221, 245\)|#E4DDF5/i);
  });

  it('a plain page stores no look', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Just words');
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    await waitFor(async () => expect((await deviceDb.journal.toArray())[0]).toBeTruthy());
    expect((await deviceDb.journal.toArray())[0]!.look).toBeUndefined();
  });

  it('deletes a page', async () => {
    await journalRepo.add('Gone soon');
    renderApp('/journal?tab=notebook');
    expect(await screen.findByText('Gone soon')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Delete the page from/ }));
    await waitFor(() => expect(screen.queryByText('Gone soon')).not.toBeInTheDocument());
  });
});

describe('Notes tab', () => {
  it('adds and removes a quick note', async () => {
    renderApp('/journal?tab=notes');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Quick note' }), 'Call Mum back{Enter}');
    expect(await screen.findByText('Call Mum back')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove note' }));
    await waitFor(() => expect(screen.queryByText('Call Mum back')).not.toBeInTheDocument());
  });
});

describe('To-do tab', () => {
  it('adds, ticks and removes a to-do', async () => {
    renderApp('/journal?tab=todo');
    await userEvent.type(await screen.findByRole('textbox', { name: 'New to-do' }), 'Water the plant{Enter}');
    const box = await screen.findByRole('button', { name: 'Mark done: Water the plant' });
    await userEvent.click(box);
    expect(await screen.findByRole('button', { name: 'Mark not done: Water the plant' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Remove: Water the plant' }));
    await waitFor(() => expect(screen.queryByText('Water the plant')).not.toBeInTheDocument());
  });

  it('sets a reminder on a to-do from the sheet', async () => {
    await todoRepo.add('Send the form');
    renderApp('/journal?tab=todo');
    await userEvent.click(await screen.findByRole('button', { name: 'Add a reminder' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Tomorrow' }));
    await userEvent.click(within(sheet).getByRole('button', { name: /Evening/ }));
    expect(within(sheet).getByText('We will remind you tomorrow at 7 pm.')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Tomorrow, 7 pm')).toBeInTheDocument();
    expect((await todoRepo.list())[0]!.rem).toEqual({ kind: 'once', date: isoDay(1), time: '19:00' });
  });

  it('sets a reminder before the to-do exists', async () => {
    renderApp('/journal?tab=todo');
    await userEvent.click(await screen.findByRole('button', { name: 'Set a reminder for this to-do' }));
    const sheet = await screen.findByRole('dialog', { name: 'Remind me' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Every day' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New to-do' }), 'Stretch{Enter}');
    expect(await screen.findByText('Every day, 8 am')).toBeInTheDocument();
  });
});

describe('Affirmation tab', () => {
  it('lists the starter ones, adds one, and chooses what Home shows', async () => {
    renderApp('/journal?tab=line');
    expect(await screen.findByText('Phone in the other room tonight.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note to self' }), 'I am enough today{Enter}');
    expect(await screen.findByText('I am enough today')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show this one: I am enough today' }));
    const row = screen.getByText('I am enough today').closest('.nm-line') as HTMLElement;
    await waitFor(() => expect(within(row).getByText('Showing on Home')).toBeInTheDocument());
    expect(within(row).getByRole('button', { name: 'Showing on Home' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Showing on Home')).toHaveLength(1);
  });
});

describe('Home', () => {
  it('shows the affirmation you chose, and your to-dos and latest page', async () => {
    await todoRepo.add('Book the clinic');
    await journalRepo.add('First page of many');
    renderApp('/');
    expect(await screen.findByText('Small start, still a start.')).toBeInTheDocument();
    expect(await screen.findByText('Book the clinic')).toBeInTheDocument();
    expect(await screen.findByText('First page of many')).toBeInTheDocument();
    expect(screen.getByText('0 of 1 done')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open your journal' })).toHaveAttribute('href', '/journal');
  });

  it('keeps an answer to "a minute to yourself" in the notebook', async () => {
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: /a minute to yourself/ }));
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your answer' }), 'Tea helped.');
    await userEvent.click(screen.getByRole('button', { name: 'Save to notebook' }));
    await waitFor(async () => expect((await deviceDb.journal.toArray())[0]?.text).toMatch(/\nTea helped\.$/));
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('Your journal (the pen)', () => {
  it('opens the journal on the Notebook tab', async () => {
    const { router } = renderApp('/');
    await userEvent.click((await screen.findAllByRole('link', { name: /journal/i }))[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/journal'));
    expect(tabs().getByRole('button', { name: 'Notebook' })).toHaveAttribute('aria-pressed', 'true');
  });
});
