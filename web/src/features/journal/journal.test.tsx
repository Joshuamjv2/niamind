import { noteOfTheDay } from './houseNotes';
import { useAuth } from '@/features/auth/store';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { affirmRepo, book, draftRepo, emptyBook, journalRepo, quickRepo, todoRepo } from '@/data/journal/book';
import { checkReminders } from './useReminders';
import { isoDay } from './dates';
import { FRESH, useWriting } from './draftStore';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  useWriting.getState().set(FRESH); // runs before the screen unmounts, so no stray draft is saved
  emptyBook();
});

const tabs = () => within(screen.getByRole('navigation', { name: 'Journal sections' }));

describe('what the journal keeps', () => {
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
    expect(
      (await book.journal.count()) +
        (await book.drafts.count()) +
        (await book.quick.count()) +
        (await book.todos.count()),
    ).toBe(0);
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
    expect(await book.journal.count()).toBe(1);
  });

  it('keeps your own emojis: their picture on the page, and back in the box to change it', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'lunch ');
    await userEvent.click(screen.getByRole('button', { name: 'Emojis' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find an emoji' }), 'rol');
    await userEvent.click(await screen.findByRole('button', { name: /^rolex/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(await screen.findByRole('img', { name: 'rolex' })).toBeInTheDocument();
    expect((await journalRepo.recent(1))[0]!.text).toMatch(/^lunch :rolex~[a-z0-9]{6}:$/);
    await userEvent.click(screen.getByRole('button', { name: /^Edit the page/ }));
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Change this page' }).value).toHaveLength(7);
  });
  it('keeps a draft, and resuming it puts the words back', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Not finished');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('drafts')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep writing' }));
    expect(screen.getByRole('textbox', { name: 'Write a page' })).toHaveValue('Not finished');
    expect(await book.drafts.count()).toBe(0);
  });

  it('saves half-written words as a draft when you walk away', async () => {
    const { router } = renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Leaving soon');
    await userEvent.click(screen.getByRole('link', { name: 'Back to Home' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    // Home opens your journal with that page, where you left off
    expect(await screen.findByText('where you left off')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your page' })).toHaveValue('Leaving soon');
  });

  it('styles a page: paper, handwriting and a mood', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Sunny again');
    await userEvent.click(screen.getByRole('button', { name: 'Make it yours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yellow' }));
    await userEvent.click(screen.getByRole('button', { name: 'Handwritten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Hopeful' }));
    expect((screen.getByRole('textbox', { name: 'Write a page' }) as HTMLElement).style.background).toMatch(
      /rgb\(245, 194, 66\)|#F5C242/i,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(await screen.findByText('Feeling hopeful')).toBeInTheDocument();
    const [page] = await book.journal.toArray();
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
    expect((screen.getByRole('textbox', { name: 'Write a page' }) as HTMLElement).style.background).toMatch(
      /rgb\(228, 221, 245\)|#E4DDF5/i,
    );
  });

  it('a plain page stores no look', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a page' }), 'Just words');
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    await waitFor(async () => expect((await book.journal.toArray())[0]).toBeTruthy());
    expect((await book.journal.toArray())[0]!.look).toBeUndefined();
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
  it('adds, pins and deletes a quick note', async () => {
    renderApp('/journal?tab=notes');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Quick note' }), 'Call Mum back{Enter}');
    expect(await screen.findByText('Call Mum back')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pin the note “Call Mum back”' }));
    expect(await screen.findByRole('button', { name: 'Unpin the note “Call Mum back”' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Note: Call Mum back' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Call Mum back')).not.toBeInTheDocument());
  });
});

describe('To-do tab', () => {
  it('adds, ticks and removes a to-do', async () => {
    renderApp('/journal?tab=todo');
    await userEvent.type(await screen.findByRole('textbox', { name: 'New to-do' }), 'Water the plant{Enter}');
    const box = await screen.findByRole('button', { name: 'Mark done: Water the plant' });
    await userEvent.click(box);
    expect(await screen.findByRole('button', { name: 'Mark not done: Water the plant' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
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
    expect(
      await screen.findByRole('button', { name: /Showing on Home: a new one from Niamind each day/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Showing on Home')).not.toBeInTheDocument();
  });
});

describe('Home', () => {
  it('starts with you: Niamind’s note for today, your journal, then your to-dos', async () => {
    await todoRepo.add('Book the clinic');
    await todoRepo.add('Call mum', { kind: 'daily', date: '2026-01-01', time: '08:00' });
    await journalRepo.add('First page of many');
    renderApp('/');
    expect(await screen.findByText('A note for today')).toBeInTheDocument();
    expect(screen.getByText(noteOfTheDay(useAuth.getState().user?.id ?? 'me'))).toBeInTheDocument();
    expect(await screen.findByText('0 of 2 done')).toBeInTheDocument();
    // you have to-dos, so your journal shows them (today's first); the notebook is a tap away
    const journal = screen.getByRole('region', { name: 'your journal' });
    expect(
      within(journal)
        .getAllByRole('button', { name: /^Mark done/ })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Mark done: Call mum', 'Mark done: Book the clinic']);
    expect(within(journal).getByRole('link', { name: 'Open your journal' })).toHaveAttribute(
      'href',
      '/journal?tab=notebook',
    );
    await userEvent.click(within(journal).getByRole('button', { name: 'Write in your notebook' }));
    expect(within(journal).getByRole('textbox', { name: 'Your page' })).toBeInTheDocument();
    expect(within(journal).getByRole('button', { name: 'Your to-dos (2)' })).toBeInTheDocument();
    // the last page is a quiet line, not the whole text; notes and the album are plain links into the journal
    expect(await within(journal).findByRole('link', { name: /^Last page · / })).toHaveAttribute(
      'href',
      '/journal?tab=notebook',
    );
    expect(within(journal).getByRole('link', { name: 'Your album' })).toHaveAttribute('href', '/journal?tab=album');
    expect(within(journal).getByRole('link', { name: /^Your notes/ })).toHaveAttribute('href', '/journal?tab=notes');
    const tabs = within(within(journal).getByRole('navigation', { name: 'Journal sections' }));
    expect(tabs.getByRole('button', { name: 'Write in your notebook' })).toHaveAttribute('aria-pressed', 'true');
    // the order: you, then your people, then out there
    const order = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'))
      .filter((n) => ['note to self', 'your journal', 'from friends', 'on now: rooms and spaces'].includes(n ?? ''));
    expect(order).toEqual(['note to self', 'your journal', 'from friends', 'on now: rooms and spaces']);
  });

  it('with no to-dos, your journal opens on the notebook; the to-do ribbon has a way to add one', async () => {
    renderApp('/');
    const journal = await screen.findByRole('region', { name: 'your journal' });
    expect(within(journal).getByRole('textbox', { name: 'Your page' })).toBeInTheDocument();
    expect(within(journal).queryByRole('button', { name: 'Save to notebook' })).not.toBeInTheDocument(); // only once you write
    await userEvent.click(within(journal).getByRole('button', { name: 'Your to-dos (0)' }));
    expect(within(journal).getByText('A clear list')).toBeInTheDocument();
    expect(within(journal).getByRole('link', { name: 'Add a to-do' })).toHaveAttribute('href', '/journal?tab=todo');
  });

  it('folds a section away to calm the screen, and keeps it folded next time', async () => {
    await todoRepo.add('Book the clinic');
    await todoRepo.add('Water the plants');
    const { router } = renderApp('/');
    const head = await screen.findByRole('button', { name: /your journal/ });
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('Book the clinic')).toBeInTheDocument();
    await userEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(within(head).getByText('2 to do')).toBeInTheDocument(); // a small count while folded
    expect(screen.queryByText('Book the clinic')).not.toBeInTheDocument();
    await router.navigate({ to: '/circle' });
    await router.navigate({ to: '/' });
    expect(await screen.findByRole('button', { name: /your journal/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('pins today’s note to keep it', async () => {
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Pin it' }));
    const text = noteOfTheDay(useAuth.getState().user?.id ?? 'me');
    expect(await screen.findByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/journal?tab=line');
    expect(screen.queryByText('A note for today')).not.toBeInTheDocument();
    expect((await affirmRepo.list()).map((a) => a.text)).toEqual([text]);
  });

  it('keeps a page written on Home in the notebook', async () => {
    const { router } = renderApp('/');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your page' }), 'Tea helped.');
    await userEvent.click(screen.getByRole('button', { name: 'Save to notebook' }));
    await waitFor(async () => expect((await book.journal.toArray())[0]?.text).toBe('Tea helped.'));
    expect(router.state.location.pathname).toBe('/');
  });

  it('picks up the page you walked away from', async () => {
    const { router } = renderApp('/');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your page' }), 'Half a thought');
    await router.navigate({ to: '/circle' });
    await router.navigate({ to: '/' });
    expect(await screen.findByText('where you left off')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your page' })).toHaveValue('Half a thought');
    expect(await book.drafts.count()).toBe(0);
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
