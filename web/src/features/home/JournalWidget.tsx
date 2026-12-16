import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { albumApi, albumKey } from '@/data/api/album';
import { draftRepo, journalRepo, quickRepo, type JournalPage, type QuickNote } from '@/data/device/db';
import { Photo } from '@/features/media/Photo';
import { FRESH, useWriting } from '@/features/journal/draftStore';
import { clip, pageDate } from '@/features/journal/dates';
import { keepLook } from '@/features/journal/look';
import { IDLE_MS, lastPlace, rememberPlace } from '@/features/journal/lastPlace';
import { Button, Chip, useToast } from '@/ui';

type Pane = 'notebook' | 'notes' | 'album';
const PANES: [Pane, string][] = [['notebook', 'Notebook'], ['notes', 'Notes'], ['album', 'Album']];

// A gentle nudge for a blank page; "Give me a prompt" walks through them.
const PROMPTS = [
  'If your mood were a weather forecast, what would it say?',
  'What did you need today that you didn’t ask for?',
  'What’s one small thing you’re quietly proud of?',
  'Who would you like to hear from, and what would you want them to say?',
  'Which snack would you appoint as your emotional support animal?',
  'If your phone could only tell the truth about today, what would it say?',
  'What would you like to remember about this week?',
];

/** Home's open journal: it opens where you left off (the tab, and a page you walked away from). */
export function JournalWidget() {
  const navigate = useNavigate();
  const [pane, setPane] = useState<Pane>(() => {
    const p = lastPlace();
    return p === 'notes' || p === 'album' ? p : 'notebook';
  });
  const pick = (p: Pane) => {
    setPane(p);
    rememberPlace(p);
  };
  return (
    <section aria-labelledby="home-journal" className="rounded-[22px] border-[1.5px] border-ink bg-paper p-3.5 shadow-[3px_3px_0_var(--color-shadow)]">
      <div className="flex items-center gap-2">
        <h2 id="home-journal" className="m-0 flex-1 font-display text-[19px] font-bold tracking-tight">Your journal</h2>
        <Link to="/journal" search={{ tab: pane }} className="inline-flex min-h-11 items-center px-1 text-[15px] font-bold text-link">Open</Link>
      </div>
      <div role="group" aria-label="Journal sections" className="mb-3 mt-1 flex flex-wrap gap-2">
        {PANES.map(([k, label]) => (
          <Chip key={k} pressed={pane === k} className="!min-h-10 text-sm" onClick={() => pick(k)}>{label}</Chip>
        ))}
      </div>
      {pane === 'notebook' ? <NotebookPane /> : null}
      {pane === 'notes' ? <NotesPane /> : null}
      {pane === 'album' ? <AlbumPane onOpen={() => void navigate({ to: '/journal', search: { tab: 'album' } })} /> : null}
    </section>
  );
}

function NotebookPane() {
  const say = useToast((s) => s.say);
  const { text, look, voice, set } = useWriting();
  const pages = useLiveQuery(() => journalRepo.recent(1), [], [] as JournalPage[]);
  const [prompt, setPrompt] = useState<number | null>(null);
  const [resumed, setResumed] = useState(false);

  // Pick up a page you walked away from, if it was recent; walking away from Home keeps it the same way.
  useEffect(() => {
    let live = true;
    if (!useWriting.getState().text.trim() && !useWriting.getState().voice) {
      void draftRepo.takeLeft(Date.now() - IDLE_MS).then((d) => {
        if (!live || !d) return;
        set({ writing: true, text: d.text, ...(d.look ? { look: d.look } : {}), voice: d.voice });
        setResumed(true);
      });
    }
    return () => {
      live = false;
      const w = useWriting.getState();
      if (w.writing && (w.text.trim() || w.voice)) void draftRepo.add(w.text, keepLook(w.look), w.voice, true);
      w.set(FRESH);
    };
  }, [set]);

  const asked = prompt === null ? null : PROMPTS[prompt % PROMPTS.length]!;
  const save = async () => {
    const body = asked ? `${asked}\n${text.trim()}` : text;
    await journalRepo.add(body, null, keepLook(look), voice);
    set(FRESH);
    setPrompt(null);
    setResumed(false);
    say('Saved to your notebook. Private to you.');
  };

  return (
    <div>
      {resumed ? <p className="m-0 mb-1.5 text-[13px] font-bold text-muted">Picking up where you left off.</p> : null}
      {asked ? <p className="m-0 mb-1.5 font-display text-[17px] font-bold leading-snug">{asked}</p> : null}
      <textarea
        className="nm-field nm-lined"
        aria-label="Write in your notebook"
        rows={4}
        placeholder={asked ? 'Take your time.' : 'Start anywhere.'}
        value={text}
        onChange={(e) => set({ writing: true, text: e.target.value })}
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button disabled={!text.trim() && !voice} onClick={() => void save()}>Save page</Button>
        <button type="button" onClick={() => setPrompt((p) => (p === null ? Math.floor(Math.random() * PROMPTS.length) : p + 1))} className="min-h-11 bg-transparent px-1 text-[15px] font-bold text-link">
          {asked ? 'Another prompt' : 'Give me a prompt'}
        </button>
      </div>
      {pages[0] ? (
        <Link to="/journal" search={{ tab: 'notebook' }} className="mt-2 block border-t-2 border-dashed border-line pt-2.5 text-ink no-underline">
          <span className="block text-[13px] font-bold text-muted">{pageDate(pages[0].date)} in your notebook</span>
          <span className="mt-0.5 block truncate text-[15px] leading-snug">{clip(pages[0].text || 'A voice note', 120)}</span>
        </Link>
      ) : null}
    </div>
  );
}

function NotesPane() {
  const [text, setText] = useState('');
  const notes = useLiveQuery(() => quickRepo.list(), [], [] as QuickNote[]);
  const shown = notes.slice(0, 3);
  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void quickRepo.add(text);
          setText('');
        }}
      >
        <input className="nm-field min-w-0 flex-1" aria-label="Jot a note" placeholder="Jot something down" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={!text.trim()} className="px-5">Add</Button>
      </form>
      {notes.length === 0 ? <p className="nm-muted m-0 mt-2.5 text-[15px]">Quick thoughts, things to look up, lines to keep.</p> : null}
      <ul className="m-0 mt-2 list-none p-0">
        {shown.map((n) => (
          <li key={n.id} className="border-b border-dashed border-line py-2 text-[15px] leading-snug [overflow-wrap:anywhere]">{clip(n.text, 140)}</li>
        ))}
      </ul>
      {notes.length > shown.length ? (
        <Link to="/journal" search={{ tab: 'notes' }} className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-link">All {notes.length} notes</Link>
      ) : null}
    </div>
  );
}

function AlbumPane({ onOpen }: { onOpen: () => void }) {
  const { data, isError } = useQuery({ queryKey: albumKey('me'), queryFn: () => albumApi.get('me'), retry: 1 });
  const latest = useMemo(() => (data?.photos ?? []).slice(0, 6), [data]);
  return (
    <div>
      {isError ? <p className="nm-muted m-0 text-[15px]">Your album could not load just now.</p> : null}
      {data && latest.length === 0 ? <p className="nm-muted m-0 text-[15px]">The photos you love, for your friends to see. Add the first one.</p> : null}
      {latest.length ? (
        <ul className="m-0 grid list-none grid-cols-3 gap-1 p-0">
          {latest.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={onOpen} aria-label={`Photo: ${p.words || p.takenOn}. Open your album`} className="block w-full">
                <Photo media={p.photo} ratio="1 / 1" sizes="(min-width: 768px) 200px, 33vw" alt="" frameless rounded="rounded-lg" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onOpen}>{latest.length ? 'Open your album' : 'Add photos'}</Button>
        <span className="text-[13px] text-muted">Only your friends see it.</span>
      </div>
    </div>
  );
}
