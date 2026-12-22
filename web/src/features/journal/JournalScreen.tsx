import { useEffect } from 'react';
import { AlbumScreen } from '@/features/album/AlbumScreen';
import { lastPlace, rememberPlace } from './lastPlace';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useToast, Hint, Tabs } from '@/ui';
import { draftRepo } from '@/data/device/db';
import { BackIcon } from '@/app/shell/icons';
import { FRESH, useWriting } from './draftStore';
import { keepLook } from './look';
import { NotebookTab } from './NotebookTab';
import { NotesTab } from './NotesTab';
import { TodoTab } from './TodoTab';
import { AffirmationTab } from './AffirmationTab';
import { LockedNote } from '@/features/journalCopy/CopyCard';

// the five sections (Note to self also opens from its card on Home)
export const JOURNAL_TABS = [
  { k: 'notebook', label: 'Notebook' },
  { k: 'notes', label: 'Notes' },
  { k: 'todo', label: 'To-do' },
  { k: 'album', label: 'Album' },
  { k: 'line', label: 'Note to self' },
] as const;
export type JournalTab = (typeof JOURNAL_TABS)[number]['k'];

/**
 * Your journal: notebook, notes, to-dos, album and notes to self. All of it stays on this device (with a locked
 * copy in your account, if you chose one) except the album, which your friends can see. It opens where you left off, unless you have been away a long while.
 */
export function JournalScreen() {
  const { tab: asked } = useSearch({ from: '/_app/journal' });
  const navigate = useNavigate();
  // kept posts live on your profile now: old links go there
  const tab: JournalTab = asked === 'kept' ? 'notebook' : (asked ?? lastPlace() ?? 'notebook');
  useEffect(() => {
    if (asked === 'kept') void navigate({ to: '/profile', search: { tab: 'kept' }, replace: true });
  }, [asked, navigate]);
  useEffect(() => rememberPlace(tab), [tab]);

  // Walking away with half a page written saves it as a draft instead of losing it.
  useEffect(
    () => () => {
      const { writing, text, look, voice, set } = useWriting.getState();
      if (writing && (text.trim() || voice)) {
        void draftRepo.add(text, keepLook(look), voice, true);
        useToast.getState().say('Saved as a draft.');
      }
      set(FRESH);
    },
    [],
  );

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-2.5 pt-3.5 md:min-h-12">
        <Link to="/" aria-label="Back to Home" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">{tab === 'line' ? 'Note to self' : 'Your journal'}</h1>
      </header>
      <Tabs
        label="Journal sections"
        className="mb-4"
        items={JOURNAL_TABS.map((t) => ({ k: t.k, label: t.label }))}
        value={tab}
        onChange={(k) => void navigate({ to: '/journal', search: { tab: k }, replace: true })}
      />
      {tab === 'album' ? null : <LockedNote />}
      {tab === 'album' ? null : <Hint id="journal" className="nm-muted mb-3 text-[15px]">Private to you, unless you post it.</Hint>}
      {tab === 'notebook' ? <NotebookTab /> : null}
      {tab === 'notes' ? <NotesTab /> : null}
      {tab === 'todo' ? <TodoTab /> : null}
      {tab === 'album' ? <AlbumScreen who="me" embedded /> : null}
      {tab === 'line' ? <AffirmationTab /> : null}
    </div>
  );
}
