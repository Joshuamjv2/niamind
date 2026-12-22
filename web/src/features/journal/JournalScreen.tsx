import { useEffect } from 'react';
import { AlbumScreen } from '@/features/album/AlbumScreen';
import { lastPlace, rememberPlace } from './lastPlace';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Button, useToast, Hint, Tabs } from '@/ui';
import { refresh, useJournal } from '@/data/journal/keeper';
import { BackIcon } from '@/app/shell/icons';
import { putAway } from './draftStore';
import { NotebookTab } from './NotebookTab';
import { NotesTab } from './NotesTab';
import { TodoTab } from './TodoTab';
import { AffirmationTab } from './AffirmationTab';
import { LockButton, LockedJournal } from './JournalLock';
import { MoveCard } from './MoveJournal';

// the five sections (Note to self also opens from its card on Home)
const JOURNAL_TABS = [
  { k: 'notebook', label: 'Notebook' },
  { k: 'notes', label: 'Notes' },
  { k: 'todo', label: 'To-do' },
  { k: 'album', label: 'Album' },
  { k: 'line', label: 'Note to self' },
] as const;
type JournalTab = (typeof JOURNAL_TABS)[number]['k'];

/**
 * Your journal: notebook, notes, to-dos, album and notes to self. It's in your account, with a lock on it if you
 * like. It opens where you left off, unless you have been away a long while.
 */
export function JournalScreen() {
  const { tab: asked } = useSearch({ from: '/_app/journal' });
  const navigate = useNavigate();
  const status = useJournal((s) => s.status);
  // kept posts live on your profile now: old links go there
  const tab: JournalTab = asked === 'kept' ? 'notebook' : (asked ?? lastPlace() ?? 'notebook');
  useEffect(() => {
    if (asked === 'kept') void navigate({ to: '/profile', search: { tab: 'kept' }, replace: true });
  }, [asked, navigate]);
  useEffect(() => rememberPlace(tab), [tab]);

  // Walking away with half a page written saves it as a draft instead of losing it.
  useEffect(
    () => () => {
      if (putAway()) useToast.getState().say('Saved as a draft.');
    },
    [],
  );

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-2.5 pt-3.5 md:min-h-12">
        <Link to="/" aria-label="Back to Home" className="-ml-2 grid size-11 flex-none place-items-center text-ink">
          <BackIcon />
        </Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">
          {tab === 'line' ? 'Note to self' : 'Your journal'}
        </h1>
        <LockButton />
      </header>
      {status === 'locked' ? <LockedJournal /> : <Open tab={tab} />}
    </div>
  );
}

function Open({ tab }: { tab: JournalTab }) {
  const navigate = useNavigate();
  const { status, full } = useJournal();
  // the album comes from its own place, so it never has to wait
  const here = tab === 'album' || !['none', 'loading'].includes(status);
  return (
    <>
      <Tabs
        label="Journal sections"
        className="mb-4"
        items={JOURNAL_TABS.map((t) => ({ k: t.k, label: t.label }))}
        value={tab}
        onChange={(k) => void navigate({ to: '/journal', search: { tab: k }, replace: true })}
      />
      {tab === 'album' ? null : <MoveCard />}
      {tab !== 'album' && status === 'offline' ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5"
        >
          <p className="m-0 min-w-0 flex-1 basis-40 font-bold leading-snug">We couldn’t reach your journal.</p>
          <Button variant="secondary" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      ) : null}
      {full ? (
        <p role="alert" className="mb-4 mt-0 font-bold text-rust-deep">
          Your journal is full. Remove a few recordings to make room.
        </p>
      ) : null}
      {here ? null : <p className="nm-muted m-0">One moment…</p>}
      {tab === 'album' ? null : (
        <Hint id="journal" className="nm-muted mb-3 text-[15px]">
          Private to you, unless you post it.
        </Hint>
      )}
      {here && tab === 'notebook' ? <NotebookTab /> : null}
      {here && tab === 'notes' ? <NotesTab /> : null}
      {here && tab === 'todo' ? <TodoTab /> : null}
      {tab === 'album' ? <AlbumScreen who="me" embedded /> : null}
      {here && tab === 'line' ? <AffirmationTab /> : null}
    </>
  );
}
