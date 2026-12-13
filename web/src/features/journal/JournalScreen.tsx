import { useEffect } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Chip, useToast, Hint } from '@/ui';
import { draftRepo } from '@/data/device/db';
import { BackIcon } from '@/app/shell/icons';
import { FRESH, useWriting } from './draftStore';
import { keepLook } from './look';
import { NotebookTab } from './NotebookTab';
import { NotesTab } from './NotesTab';
import { TodoTab } from './TodoTab';
import { AlbumTab } from './AlbumTab';
import { AffirmationTab } from './AffirmationTab';

export const JOURNAL_TABS = [
  { k: 'notebook', label: 'Notebook' },
  { k: 'notes', label: 'Notes' },
  { k: 'todo', label: 'To-do' },
  { k: 'album', label: 'Album' },
  { k: 'line', label: 'Note to self' },
] as const;
export type JournalTab = (typeof JOURNAL_TABS)[number]['k'];

/** "Just for you": your notebook, notes, to-dos, album and affirmations. All of it stays on this device. */
export function JournalScreen() {
  const { tab = 'notebook' } = useSearch({ from: '/_app/journal' });
  const navigate = useNavigate();

  // Walking away with half a page written saves it as a draft instead of losing it.
  useEffect(
    () => () => {
      const { writing, text, look, voice, set } = useWriting.getState();
      if (writing && (text.trim() || voice)) {
        void draftRepo.add(text, keepLook(look), voice);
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
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Just for you</h1>
      </header>
      <Hint id="journal" className="nm-muted mb-3 text-[15px]">Private to you. Never shown to anyone else.</Hint>
      <nav aria-label="Journal sections" className="mb-5 flex flex-wrap gap-2">
        {JOURNAL_TABS.map((t) => (
          <Chip key={t.k} pressed={tab === t.k} className="min-h-11 text-[15px]" onClick={() => navigate({ to: '/journal', search: { tab: t.k }, replace: true })}>
            {t.label}
          </Chip>
        ))}
      </nav>
      {tab === 'notebook' ? <NotebookTab /> : null}
      {tab === 'notes' ? <NotesTab /> : null}
      {tab === 'todo' ? <TodoTab /> : null}
      {tab === 'album' ? <AlbumTab /> : null}
      {tab === 'line' ? <AffirmationTab /> : null}
    </div>
  );
}
