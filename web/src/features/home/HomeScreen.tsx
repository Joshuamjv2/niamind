import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api, qk } from '@/data/api';
import { Avatar, Button, Dot, useToast } from '@/ui';
import { affirmRepo, draftRepo, journalRepo, quickRepo, todoRepo, type JournalPage, type Todo } from '@/data/device/db';
import { SparkIcon, PauseIcon, PlayIcon, CheckIcon, CloseIcon } from '@/app/shell/icons';
import { clip, pageDate, remText } from '@/features/journal/dates';
import { toggleAffirmation, usePlayer } from '@/features/journal/affirmationAudio';
import { useNoteToSelf, type NoteToSelf } from '@/features/journal/noteToSelf';
import { FRESH, useWriting } from '@/features/journal/draftStore';
import { keepLook } from '@/features/journal/look';
import { IDLE_MS, lastPlace } from '@/features/journal/lastPlace';
import { LiveRooms } from '@/features/rooms/LiveRooms';
import { SpaceTiles } from '@/features/spaces/SpaceTiles';
import { HomeSection, Marker } from './HomeSection';
import { YourPosts, useMyPosts } from './YourPosts';
import { useFolds, type Fold } from './folds';

/**
 * Home, in the order of a day: you first (your note to self, then your journal: your to-dos if you have any,
 * else your notebook), then your people
 * (from friends), then everything out there (rooms and spaces). Your posts move up to you when something new
 * happened on them. Every section folds (tap its name) to calm the screen, and stays folded next time.
 * On wide screens the rooms on now also sit on the right.
 */

type Moment = { label: string; prompt: string; hint: string };
const momentsFor = (aff: string): Moment[] => [
  { label: 'a blank page', prompt: 'Anything you want to put down?', hint: 'Start anywhere.' },
  { label: 'a silly one', prompt: 'If your mood were a weather forecast, what would it say?', hint: 'Scattered showers, clearing by evening...' },
  { label: 'a silly one', prompt: 'Which snack would you appoint as your emotional support animal?', hint: 'A very loyal biscuit, maybe.' },
  { label: 'a silly one', prompt: 'If your phone could only tell the truth about today, what would it say?', hint: 'Be as honest as the phone.' },
  { label: 'something to think about', prompt: 'What did you need today that you didn’t ask for?', hint: 'Take your time.' },
  { label: 'something to think about', prompt: 'What’s one small thing you’re quietly proud of?', hint: 'It can be tiny.' },
  { label: 'something to think about', prompt: 'Who would you like to hear from, and what would you want them to say?', hint: 'You don’t have to send it.' },
  { label: 'with your note to self', prompt: `Your note to self says “${aff}”. Did today agree?`, hint: 'Write what you notice.' },
];

const linkBtn = 'min-h-11 bg-transparent p-0 text-[15px] font-bold text-link';

function AffirmationCard({ n }: { n: NoteToSelf }) {
  const say = useToast((s) => s.say);
  const { note, pinned, own } = n;
  const playing = usePlayer((s) => s.playingId === note.id);
  const next = () => {
    const i = own.findIndex((a) => a.id === note.id);
    const other = own[(i + 1) % own.length];
    if (other) void affirmRepo.setShown(other.id);
  };
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-mustard p-3.5 shadow-[3px_3px_0_var(--color-shadow)]">
      {pinned ? null : <p className="m-0 mb-1.5 text-[13px] font-bold">A note for today</p>}
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-12 flex-none place-items-center rounded-[14px] border-[1.5px] border-ink bg-paper"><SparkIcon size={30} /></span>
        <p className="m-0 min-w-0 flex-1 font-hand text-[26px] font-semibold leading-none">{note.text}</p>
      </div>
      {playing ? (
        <>
          <div className="nm-pop mt-3 flex items-center gap-2.5">
            <span aria-hidden="true" className="nm-breathe block size-4 flex-none rounded-full bg-ink" />
            <p className="m-0 text-sm font-bold">Saying it slowly.</p>
          </div>
          <div className="mt-2 h-[5px] overflow-hidden rounded-[3px] bg-ink/20"><div className="nm-fill h-full bg-ink" /></div>
        </>
      ) : null}
      <div className="mt-3 flex items-center gap-2">
        <button type="button" aria-label={playing ? 'Pause your note to self' : 'Play your note to self'} onClick={() => toggleAffirmation(note)} className="grid size-[52px] flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal shadow-[2px_2px_0_var(--color-shadow)]">
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {pinned ? (
          <>
            {own.length > 1 ? <button type="button" onClick={next} className="min-h-11 bg-transparent px-3 text-[15px] font-bold underline">Show another</button> : null}
            <Link to="/journal" search={{ tab: 'line' }} className="ml-auto inline-flex min-h-11 items-center px-1.5 text-[15px] font-bold underline">Manage</Link>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={async () => {
                const id = await affirmRepo.add(note.text);
                if (id) await affirmRepo.setShown(id);
                say('Pinned. It stays here until you change it.');
              }}
              className="min-h-11 bg-transparent px-3 text-[15px] font-bold underline"
            >
              Pin it
            </button>
            <Link to="/journal" search={{ tab: 'line' }} className="ml-auto inline-flex min-h-11 items-center px-1.5 text-[15px] font-bold underline">Write your own</Link>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Your journal on Home. Your to-dos when you have some; otherwise your notebook (with a line saying there are no
 * to-dos, and a way to add one). A page you walked away from always comes back first.
 */
function Journal({ aff, todos }: { aff: string; todos: Todo[] }) {
  const pending = todos.filter((t) => !t.done).length;
  const [pick, setPick] = useState<'todos' | 'notebook' | null>(null);
  const [resumed, setResumed] = useState(false);
  // a page you walked away from comes back first, even when you have to-dos
  const left = useLiveQuery(() => draftRepo.hasLeft(Date.now() - IDLE_MS), [], false);
  const writing = useWriting((s) => s.writing && !!s.text.trim());
  const view = pick ?? (resumed || left || writing || pending === 0 ? 'notebook' : 'todos');
  const place = lastPlace() ?? 'notebook';
  return (
    <div className="flex flex-col gap-2">
      {view === 'todos' ? <Today todos={todos} /> : <Notebook aff={aff} resumed={resumed} onResumed={setResumed} />}
      <div className="flex flex-wrap items-center gap-x-4 px-1">
        {view === 'notebook' ? (
          pending ? (
            <button type="button" className={linkBtn} onClick={() => setPick('todos')}>Your to-dos ({pending})</button>
          ) : (
            <>
              <span className="text-[15px] text-muted">No to-dos.</span>
              <Link to="/journal" search={{ tab: 'todo' }} className={`${linkBtn} inline-flex items-center`}>+ Add a to-do</Link>
            </>
          )
        ) : (
          <button type="button" className={linkBtn} onClick={() => setPick('notebook')}>Write in your notebook</button>
        )}
        <Link to="/journal" search={{ tab: place }} className={`${linkBtn} inline-flex items-center`}>Open your journal</Link>
      </div>
    </div>
  );
}

/** A page to write on: the one you walked away from, or a gentle prompt. */
function Notebook({ aff, resumed, onResumed }: { aff: string; resumed: boolean; onResumed: (on: boolean) => void }) {
  const say = useToast((s) => s.say);
  const moments = useMemo(() => momentsFor(aff), [aff]);
  const [i, setI] = useState(() => Math.floor(Math.random() * moments.length));
  const { text, look, voice, set } = useWriting();
  const pages = useLiveQuery(() => journalRepo.recent(1), [], [] as JournalPage[]);
  const m = moments[i]!;

  // pick up a page you walked away from, if it was recent; leaving Home keeps it the same way
  useEffect(() => {
    let live = true;
    if (!useWriting.getState().text.trim() && !useWriting.getState().voice) {
      void draftRepo.takeLeft(Date.now() - IDLE_MS).then((d) => {
        if (!live || !d) return;
        set({ writing: true, text: d.text, ...(d.look ? { look: d.look } : {}), voice: d.voice });
        onResumed(true);
      });
    }
    return () => {
      live = false;
      const w = useWriting.getState();
      if (w.writing && (w.text.trim() || w.voice)) void draftRepo.add(w.text, keepLook(w.look), w.voice, true);
      w.set(FRESH);
    };
  }, [set, onResumed]);

  const done = () => {
    set(FRESH);
    onResumed(false);
  };

  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]">
      <p className="nm-heading first-letter:uppercase">{resumed ? 'where you left off' : m.label}</p>
      {resumed ? null : <h2 className="mb-3 mt-1 font-display text-[23px] font-bold leading-[1.1] tracking-tight">{m.prompt}</h2>}
      <textarea
        className={`nm-field nm-lined ${resumed ? 'mt-2' : ''}`}
        aria-label={resumed ? 'Your page' : 'Your answer'}
        rows={3}
        placeholder={m.hint}
        value={text}
        onChange={(e) => set({ writing: true, text: e.target.value })}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={!text.trim() && !voice}
          onClick={async () => {
            await journalRepo.add(resumed ? text : `${m.prompt}\n${text.trim()}`, null, keepLook(look), voice);
            done();
            say('Saved to your notebook. Private to you.');
          }}
        >
          Save to notebook
        </Button>
        {resumed ? null : (
          <Button
            variant="secondary"
            onClick={async () => {
              await quickRepo.add(m.prompt);
              done();
              say('Saved in your notes for later.');
            }}
          >
            Save for later
          </Button>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4">
        {resumed ? null : <button type="button" className={linkBtn} onClick={() => { setI((n) => (n + 1) % moments.length); set(FRESH); }}>Another one</button>}
        <Link to="/journal" search={{ tab: 'album' }} className={`${linkBtn} inline-flex items-center`}>Your album</Link>
      </div>
      {pages[0] ? (
        <Link to="/journal" search={{ tab: 'notebook' }} className="mt-2 block border-t-2 border-ink/20 pt-2.5 text-left text-ink no-underline">
          <span className="block text-[13px] font-bold text-muted">{pageDate(pages[0].date)} in your notebook</span>
          <span className="mt-0.5 block truncate text-base leading-snug">{clip(pages[0].text || 'A voice note', 120)}</span>
        </Link>
      ) : null}
    </div>
  );
}

/** Today's reminders first, then the rest; a few at most so Home never turns into a long list. */
export function todayFirst(todos: Todo[], today: string): Todo[] {
  const due = (t: Todo) => !t.done && !!t.rem && (t.rem.kind === 'daily' || t.rem.date <= today);
  return [...todos].sort((a, b) => Number(a.done) - Number(b.done) || Number(due(b)) - Number(due(a)));
}

function Today({ todos }: { todos: Todo[] }) {
  const done = todos.filter((t) => t.done).length;
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const shown = todayFirst(todos, today).slice(0, 4);
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-peach px-4 py-2 shadow-[3px_3px_0_var(--color-shadow)]">
      <div className="flex min-h-[30px] items-center justify-between pt-1">
        <span className="text-[13px] font-bold uppercase tracking-wide text-muted">To-do</span>
        {todos.length ? <span className="nm-muted text-[13px] font-bold">{done} of {todos.length} done</span> : null}
      </div>
      {shown.map((t) => (
        <div key={t.id} className="flex items-center gap-1 border-b-[1.5px] border-dashed border-ink/20">
          <button type="button" aria-label={(t.done ? 'Mark not done: ' : 'Mark done: ') + t.text} aria-pressed={t.done} onClick={() => todoRepo.toggle(t.id)} className="-ml-2.5 grid h-12 w-11 flex-none place-items-center bg-transparent">
            <span className="grid size-6 place-items-center rounded-lg border-[1.5px] border-ink" style={{ background: t.done ? 'var(--color-mint)' : 'var(--color-paper)' }}>
              <span style={{ opacity: t.done ? 1 : 0 }}><CheckIcon /></span>
            </span>
          </button>
          <span className="min-w-0 flex-1 py-1">
            <span className="block text-[17px] font-bold leading-tight [overflow-wrap:anywhere]" style={{ textDecoration: t.done ? 'line-through' : 'none', opacity: t.done ? 0.55 : 1 }}>{t.text}</span>
            {t.rem ? <span className="nm-muted mt-px block text-[13px] font-semibold">{remText(t.rem)}</span> : null}
          </span>
          <button type="button" aria-label={`Remove: ${t.text}`} onClick={() => todoRepo.remove(t.id)} className="-mr-2.5 grid h-11 w-10 flex-none place-items-center bg-transparent text-muted"><CloseIcon size={14} /></button>
        </div>
      ))}
      {todos.length === 0 ? <p className="nm-muted mb-1.5 mt-1 text-base">Nothing on your list. A fresh page.</p> : null}
      <div className="flex min-h-11 items-center justify-between">
        <Link to="/journal" search={{ tab: 'todo' }} className="inline-flex min-h-11 items-center text-[15px] font-bold text-link">+ Add a to-do</Link>
        {todos.length > 4 ? <Link to="/journal" search={{ tab: 'todo' }} className="nm-muted inline-flex min-h-11 items-center text-[13px]">+ {todos.length - 4} more in your journal</Link> : null}
      </div>
    </div>
  );
}

export function HomeScreen() {
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const asking = circle?.requests ?? [];
  const note = useNoteToSelf();
  const todos = useLiveQuery(() => todoRepo.list(), [], [] as Todo[]);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const { data: myPosts = [] } = useMyPosts();
  const mineNew = myPosts.some((p) => p.newLikes + p.newComments > 0);
  const [open, toggle] = useFolds();
  const fold = (k: Fold) => ({ open: open[k], onToggle: () => toggle(k) });
  const openTodos = todos.filter((t) => !t.done).length;

  const posts = (
    <HomeSection label="your posts" marker={<Marker colour="var(--color-lavender)" />} {...fold('posts')} badge={myPosts.length || undefined} dot={mineNew}>
      <YourPosts posts={myPosts} spaces={spaces} />
    </HomeSection>
  );

  return (
    <div>
      {/* the page's name for screen readers; the logo above already says where you are */}
      <h1 className="sr-only">Home</h1>
      <div className="mt-0.5 flex flex-col gap-2.5">
        <HomeSection label="note to self" marker={<SparkIcon />} {...fold('note')}>
          {note ? <AffirmationCard n={note} /> : <div aria-hidden="true" className="min-h-[148px]" />}
        </HomeSection>
        <HomeSection label="your journal" marker={<Marker colour="var(--color-mint)" />} {...fold('journal')} badge={openTodos ? `${openTodos} to do` : undefined}>
          <Journal aff={note?.note.text ?? 'your note to self'} todos={todos} />
        </HomeSection>
        {mineNew ? posts : null}
        <HomeSection label="from friends" marker={<Marker colour="var(--color-mustard)" />} {...fold('friends')} badge={waiting.length + asking.length || undefined} dot={waiting.length > 0}>
          {waiting.length + asking.length === 0 ? <p className="nm-muted m-0">Nothing waiting. That is fine too.</p> : null}
          <div className="flex flex-col gap-2">
            {waiting.map((l) => (
              <Link key={l.id} to="/letters/$id" params={{ id: l.id }} className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline">
                <Avatar a={l.person.avatar} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">A letter from {l.person.name}</span>
                  <span className="nm-muted block text-[13px]">{l.when}. Open it when you’re ready.</span>
                </span>
                <Dot label="Unread" />
              </Link>
            ))}
            {asking.map((r) => (
              <Link key={r.id} to="/circle" className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline">
                <Avatar a={r.person.avatar} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{r.person.name} asked to be friends</span>
                  <span className="nm-muted block text-[13px]">You are both in {r.via}</span>
                </span>
              </Link>
            ))}
          </div>
        </HomeSection>
        <HomeSection label="on now: rooms and spaces" marker={<Marker colour="var(--color-lavender)" />} {...fold('live')}>
          <SpaceTiles />
          <LiveRooms bare heading="Live now, and coming up" className="mt-4 xl:hidden" />
        </HomeSection>
        {mineNew ? null : posts}
      </div>
    </div>
  );
}
