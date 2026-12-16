import { noteOfTheDay } from './houseNotes';
import { useAuth } from '@/features/auth/store';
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
  it('takes out the old starter notes once, keeping any you recorded your voice on', async () => {
    const old = { date: 1, text: 'Small start, still a start.' };
    await deviceDb.affirmations.bulkAdd([{ id: 's1', ...old }, { id: 's2', date: 2, text: 'Say yes to the walk.', voice: new Blob(['v']) }, { id: 'mine', date: 3, text: 'Mine' }]);
    await affirmRepo.setShown('s1');
    await Promise.all([affirmRepo.tidyStarters(), affirmRepo.tidyStarters()]);
    expect((await affirmRepo.list()).map((a) => a.id)).toEqual(['s2', 'mine']);
    expect(await affirmRepo.shownId()).toBeUndefined(); // back to Niamind's note of the day
    await affirmRepo.add('Small start, still a start.'); // written again later: it stays
    await affirmRepo.tidyStarters();
    expect(await affirmRepo.list()).toHaveLength(3);
  });

  it('pins your first note to Home, and removing the pinned one goes back to the daily note', async () => {
    const a = await affirmRepo.add('First of mine');
    expect(await affirmRepo.shownId()).toBe(a);
    const b = await affirmRepo.add('Second');
    expect(await affirmRepo.shownId()).toBe(a); // only the first pins itself
    await affirmRepo.setShown(b!);
    await affirmRepo.remove(b!);
    expect(await affirmRepo.shownId()).toBeUndefined();
    await affirmRepo.remove(a!);
    expect(await affirmRepo.list()).toEqual([]);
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
    // Home opens your journal with that page, where you left off
    const journal = await screen.findByRole('region', { name: 'Your journal' });
    expect(await within(journal).findByText('Picking up where you left off.')).toBeInTheDocument();
    expect(within(journal).getByRole('textbox', { name: 'Write in your notebook' })).toHaveValue('Leaving soon');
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
  it('starts with Niamind’s daily note, pins your own, and can go back', async () => {
    renderApp('/journal?tab=line');
    const daily = await screen.findByRole('button', { name: /Showing on Home: a new one from Niamind each day/ });
    expect(daily).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/today: “/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note to self' }), 'I am enough today{Enter}');
    expect(await screen.findByText('Added, and it’s on your Home now.')).toBeInTheDocument();
    const row = (await screen.findByText('I am enough today')).closest('.nm-line') as HTMLElement;
    await waitFor(() => expect(within(row).getByText('Showing on Home')).toBeInTheDocument());
    await userEvent.type(screen.getByRole('textbox', { name: 'New note to self' }), 'Water first{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Show this one: Water first' }));
    await waitFor(() => expect(screen.getAllByText('Showing on Home')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'A new one from Niamind each day' }));
    expect(await screen.findByRole('button', { name: /Showing on Home: a new one from Niamind each day/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Showing on Home')).not.toBeInTheDocument();
  });
});

describe('Home', () => {
  it('starts with you: Niamind’s note for today, your journal, then what’s to do', async () => {
    await todoRepo.add('Book the clinic');
    await todoRepo.add('Call mum', { kind: 'daily', date: '2026-01-01', time: '08:00' });
    await journalRepo.add('First page of many');
    renderApp('/');
    const you = await screen.findByRole('region', { name: 'You' });
    const note = await within(you).findByRole('region', { name: 'Note to self' });
    expect(within(note).getByText('A note for today')).toBeInTheDocument();
    expect(within(note).getByText(noteOfTheDay(useAuth.getState().user?.id ?? 'me'))).toBeInTheDocument();
    const todo = within(you).getByRole('region', { name: 'To do' });
    const items = await within(todo).findAllByRole('button', { name: /^Mark done/ });
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual(['Mark done: Call mum', 'Mark done: Book the clinic']); // today's first
    expect(within(you).getByText('First page of many')).toBeInTheDocument();
    // the order of the page: you, then your people, then out there
    const groups = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(groups.filter((g) => ['You', 'Your people', 'Out there'].includes(g ?? ''))).toEqual(['You', 'Your people', 'Out there']);
  });

  it('folds any card away to calm the screen, and keeps it folded next time', async () => {
    await todoRepo.add('Book the clinic');
    await todoRepo.add('Water the plants');
    const { router } = renderApp('/');
    const todo = await screen.findByRole('region', { name: 'To do' });
    const head = within(todo).getByRole('button', { name: /^To do/ });
    expect(head).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(within(todo).queryByRole('textbox', { name: 'Add a to-do' })).not.toBeInTheDocument();
    expect(within(head).getByText('2')).toBeInTheDocument(); // a small count while folded
    const journal = screen.getByRole('region', { name: 'Your journal' });
    expect(within(journal).getByRole('link', { name: 'Open' })).toBeInTheDocument(); // its shortcut stays in reach folded too
    await userEvent.click(within(journal).getByRole('button', { name: /^Your journal/ }));
    expect(within(journal).getByRole('link', { name: 'Open' })).toBeInTheDocument();

    await router.navigate({ to: '/circle' });
    await router.navigate({ to: '/' });
    const again = await screen.findByRole('region', { name: 'To do' });
    expect(within(again).getByRole('button', { name: /^To do/ })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(within(again).getByRole('button', { name: /^To do/ }));
    expect(await within(again).findByRole('textbox', { name: 'Add a to-do' })).toBeInTheDocument();
  });

  it('pins today’s note, or keeps yours', async () => {
    renderApp('/');
    const note = await screen.findByRole('region', { name: 'Note to self' });
    const text = noteOfTheDay(useAuth.getState().user?.id ?? 'me');
    await userEvent.click(within(note).getByRole('button', { name: 'Pin it' }));
    expect(await within(note).findByText('Your note to self')).toBeInTheDocument();
    expect(within(note).getByText(text)).toBeInTheDocument();
    expect((await affirmRepo.list()).map((a) => a.text)).toEqual([text]);
    expect(within(note).getByRole('link', { name: 'Change' })).toHaveAttribute('href', '/journal?tab=line');
  });

  it('writes in your notebook right on Home, with a prompt if you like', async () => {
    renderApp('/');
    const journal = await screen.findByRole('region', { name: 'Your journal' });
    await userEvent.click(within(journal).getByRole('button', { name: 'Give me a prompt' }));
    await userEvent.type(within(journal).getByRole('textbox', { name: 'Write in your notebook' }), 'Tea helped.');
    await userEvent.click(within(journal).getByRole('button', { name: 'Save page' }));
    await waitFor(async () => expect((await deviceDb.journal.toArray())[0]?.text).toMatch(/\?\nTea helped\.$/));
    expect(await screen.findByText('Saved to your notebook. Private to you.')).toBeInTheDocument();
  });

  it('picks up where you left off: the page you walked away from, and the tab', async () => {
    const { router } = renderApp('/');
    const journal = await screen.findByRole('region', { name: 'Your journal' });
    await userEvent.type(within(journal).getByRole('textbox', { name: 'Write in your notebook' }), 'Half a thought');
    await userEvent.click(within(journal).getByRole('button', { name: 'Notes' }));
    await userEvent.type(within(journal).getByRole('textbox', { name: 'Jot a note' }), 'Look up that song{Enter}');
    expect(await within(journal).findByText('Look up that song')).toBeInTheDocument();
    await router.navigate({ to: '/circle' });
    await router.navigate({ to: '/' });
    const again = await screen.findByRole('region', { name: 'Your journal' });
    expect(within(again).getByRole('button', { name: 'Notes', pressed: true })).toBeInTheDocument();
    await userEvent.click(within(again).getByRole('button', { name: 'Notebook' }));
    expect(await within(again).findByText('Picking up where you left off.')).toBeInTheDocument();
    expect(within(again).getByRole('textbox', { name: 'Write in your notebook' })).toHaveValue('Half a thought');
    expect(await deviceDb.drafts.count()).toBe(0);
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
