import { ConfirmRow } from '@/features/auth/ConfirmRow';
import { EmojiBar } from '@/features/emoji/EmojiBar';
import { InBox } from '@/features/emoji/inBox';
import { useToBox, useWithCodes } from '@/features/emoji/data';
import { useEffect, useState, useRef } from 'react';
import { sharedLine } from '@/features/circle/RequestCard';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Avatar, Button, DidNotLoad, Dot, emptyLink, EmptyPage, EmptyRow, Tabs, useToast, Waiting } from '@/ui';
import {
  affirmRepo,
  draftRepo,
  journalRepo,
  quickRepo,
  todoRepo,
  type JournalPage,
  type Todo,
  useLiveQuery,
} from '@/data/journal/book';
import { SparkIcon, PauseIcon, PlayIcon, CheckIcon, CloseIcon } from '@/app/shell/icons';
import { pageDate, remText } from '@/features/journal/dates';
import { needsOpening } from '@/features/journal/lockStore';
import { toggleAffirmation, usePlayer } from '@/features/journal/affirmationAudio';
import { useNoteToSelf, type NoteToSelf } from '@/features/journal/noteToSelf';
import { useJournal } from '@/data/journal/keeper';
import { LockedOnHome } from '@/features/journal/JournalLock';
import { FRESH, putAway, useWriting } from '@/features/journal/draftStore';
import { keepLook } from '@/features/journal/look';
import { IDLE_MS, lastPlace } from '@/features/journal/lastPlace';
import { LiveRooms } from '@/features/rooms/LiveRooms';
import { SpacesForYou } from '@/features/spaces/SpacesForYou';
import { SpaceTiles } from '@/features/spaces/SpaceTiles';
import { SEND_LINES } from '@/features/feed/sendLines';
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
        <span
          aria-hidden="true"
          className="grid size-12 flex-none place-items-center rounded-[14px] border-[1.5px] border-ink bg-paper"
        >
          <SparkIcon size={30} />
        </span>
        <p className="m-0 min-w-0 flex-1 font-hand text-[26px] font-semibold leading-none">{note.text}</p>
      </div>
      {playing ? (
        <>
          <div className="nm-pop mt-3 flex items-center gap-2.5">
            <span aria-hidden="true" className="nm-breathe block size-4 flex-none rounded-full bg-ink" />
            <p className="m-0 text-sm font-bold">Saying it slowly.</p>
          </div>
          <div className="mt-2 h-[5px] overflow-hidden rounded-[3px] bg-ink/20">
            <div className="nm-fill h-full bg-ink" />
          </div>
        </>
      ) : null}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          aria-label={playing ? 'Pause your note to self' : 'Play your note to self'}
          onClick={() => toggleAffirmation(note)}
          className="grid size-[52px] flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal shadow-[2px_2px_0_var(--color-shadow)]"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {pinned ? (
          <>
            {own.length > 1 ? (
              <button
                type="button"
                onClick={next}
                className="min-h-11 bg-transparent px-3 text-[15px] font-bold underline"
              >
                Show another
              </button>
            ) : null}
            <Link
              to="/journal"
              search={{ tab: 'line' }}
              className="ml-auto inline-flex min-h-11 items-center px-1.5 text-[15px] font-bold underline"
            >
              Manage
            </Link>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={async () => {
                if (needsOpening()) return;
                const id = await affirmRepo.add(note.text);
                if (id) await affirmRepo.setShown(id);
                say('Pinned. It stays here until you change it.');
              }}
              className="min-h-11 bg-transparent px-3 text-[15px] font-bold underline"
            >
              Pin it
            </button>
            <Link
              to="/journal"
              search={{ tab: 'line' }}
              className="ml-auto inline-flex min-h-11 items-center px-1.5 text-[15px] font-bold underline"
            >
              Write your own
            </Link>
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
/**
 * Your journal on Home: today's page to write on (or your to-dos) under two quiet tabs, then Notes and the
 * album as plain links, and a clear way into the whole journal.
 */
function Journal({ todos }: { todos: Todo[] }) {
  const pending = todos.filter((t) => !t.done).length;
  const [pick, setPick] = useState<'todos' | 'notebook' | null>(null);
  const [resumed, setResumed] = useState(false);
  // a page you walked away from comes back first, even when you have to-dos
  const left = useLiveQuery(() => draftRepo.hasLeft(Date.now() - IDLE_MS), [], false);
  const writing = useWriting((s) => s.writing && !!s.text.trim());
  const notes = useLiveQuery(() => quickRepo.list(), [], []).length;
  const pages = useLiveQuery(() => journalRepo.recent(1), [], [] as JournalPage[]);
  const view = pick ?? (resumed || left || writing || pending === 0 ? 'notebook' : 'todos');
  // the big button opens the journal where you were (Note to self has its own card above)
  const was = lastPlace();
  const place = was && was !== 'line' ? was : 'notebook';
  const quiet = 'inline-flex min-h-11 items-center text-[14px] font-bold text-link no-underline';
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-paper px-4 pb-4 pt-1 shadow-[3px_3px_0_var(--color-shadow)]">
      <Tabs
        label="Journal sections"
        className="mb-1"
        items={[
          { k: 'notebook', label: 'Notebook', name: 'Write in your notebook' },
          { k: 'todos', label: pending ? `To-do · ${pending}` : 'To-do', name: `Your to-dos (${pending})` },
        ]}
        value={view}
        onChange={setPick}
      />
      {view === 'todos' ? <Today todos={todos} /> : <Notebook resumed={resumed} onResumed={setResumed} />}
      <div className="mt-1 flex items-center gap-4">
        <Link
          to="/journal"
          search={{ tab: 'notes' }}
          className={quiet}
          aria-label={`Your notes${notes ? ` (${notes})` : ''}`}
        >
          Notes{notes ? ` · ${notes}` : ''}
        </Link>
        <Link to="/journal" search={{ tab: 'album' }} className={quiet} aria-label="Your album">
          Album
        </Link>
        {view === 'notebook' && !writing && pages[0] ? (
          <Link
            to="/journal"
            search={{ tab: 'notebook' }}
            className="ml-auto inline-flex min-h-11 items-center text-[13px] font-semibold text-muted no-underline"
          >
            Last page · {pageDate(pages[0].date)}
          </Link>
        ) : null}
      </div>
      <Link
        to="/journal"
        search={{ tab: place }}
        className="nm-press mt-2 flex min-h-11 items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-ink px-4 text-[15px] font-bold text-paper no-underline"
      >
        Open your journal
        <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}

/** A blank page to write on, or the one you walked away from. */
function Notebook({ resumed, onResumed }: { resumed: boolean; onResumed: (on: boolean) => void }) {
  const say = useToast((s) => s.say);
  const { text, look, voice, set } = useWriting();
  const codes = useWithCodes();
  const back = useToBox();
  const toBox = useRef(back);
  useEffect(() => void (toBox.current = back));
  const box = useRef<HTMLTextAreaElement>(null);

  // pick up a page you walked away from, if it was recent; leaving Home keeps it the same way
  useEffect(() => {
    if (!useWriting.getState().text.trim() && !useWriting.getState().voice) {
      // all in one go: between leaving the drafts and arriving here it must never be nowhere
      const d = draftRepo.takeLeft(Date.now() - IDLE_MS);
      if (d) {
        set({ writing: true, text: toBox.current(d.text), ...(d.look ? { look: d.look } : {}), voice: d.voice });
        onResumed(true);
      }
    }
    return () => void putAway();
  }, [set, onResumed]);

  const done = () => {
    set(FRESH);
    onResumed(false);
  };
  const started = !!text.trim() || !!voice;

  return (
    <div className="mt-3">
      {resumed ? <p className="nm-heading">where you left off</p> : null}
      <textarea
        ref={box}
        className="nm-lined mt-1 block w-full border-0 bg-transparent p-0 text-[17px] text-ink placeholder:text-muted"
        // no box around it while typing: the lines are enough
        style={{ backgroundColor: 'transparent', outline: 'none' }}
        aria-label="Your page"
        rows={3}
        placeholder="Start anywhere."
        value={text}
        onChange={(e) => set({ writing: true, text: e.target.value })}
      />
      <InBox box={() => box.current} text={text} />
      {started ? (
        <EmojiBar into={() => box.current} className="mt-3">
          <Button
            onClick={async () => {
              await journalRepo.add(codes(text), null, keepLook(look), voice);
              done();
              say('Saved to your notebook. Private to you.');
            }}
          >
            Save to notebook
          </Button>
          <button type="button" className={linkBtn} onClick={done}>
            Clear
          </button>
        </EmojiBar>
      ) : null}
    </div>
  );
}

/** Today's reminders first, then the rest; a few at most so Home never turns into a long list. */
function todayFirst(todos: Todo[], today: string): Todo[] {
  const due = (t: Todo) => !t.done && !!t.rem && (t.rem.kind === 'daily' || t.rem.date <= today);
  return [...todos].sort((a, b) => Number(a.done) - Number(b.done) || Number(due(b)) - Number(due(a)));
}

function Today({ todos }: { todos: Todo[] }) {
  const done = todos.filter((t) => t.done).length;
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const shown = todayFirst(todos, today).slice(0, 4);
  return (
    <div className="mt-2">
      <div className="flex min-h-[30px] items-center justify-between">
        <span className="nm-heading">To-do</span>
        {todos.length ? (
          <span className="nm-muted text-[13px] font-bold">
            {done} of {todos.length} done
          </span>
        ) : null}
      </div>
      {shown.map((t) => (
        <div key={t.id} className="flex items-center gap-1 border-b-[1.5px] border-dashed border-ink/20">
          <button
            type="button"
            aria-label={(t.done ? 'Mark not done: ' : 'Mark done: ') + t.text}
            aria-pressed={t.done}
            onClick={() => todoRepo.toggle(t.id)}
            className="-ml-2.5 grid h-12 w-11 flex-none place-items-center bg-transparent"
          >
            <span
              className="grid size-6 place-items-center rounded-lg border-[1.5px] border-ink"
              style={{ background: t.done ? 'var(--color-mint)' : 'var(--color-paper)' }}
            >
              <span style={{ opacity: t.done ? 1 : 0 }}>
                <CheckIcon />
              </span>
            </span>
          </button>
          <span className="min-w-0 flex-1 py-1">
            <span
              className="block text-[17px] font-bold leading-tight [overflow-wrap:anywhere]"
              style={{ textDecoration: t.done ? 'line-through' : 'none', opacity: t.done ? 0.55 : 1 }}
            >
              {t.text}
            </span>
            {t.rem ? <span className="nm-muted mt-px block text-[13px] font-semibold">{remText(t.rem)}</span> : null}
          </span>
          <button
            type="button"
            aria-label={`Remove: ${t.text}`}
            onClick={() => todoRepo.remove(t.id)}
            className="-mr-2.5 grid h-11 w-10 flex-none place-items-center bg-transparent text-muted"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      ))}
      {todos.length === 0 ? (
        <EmptyRow art="todo" line="A clear list">
          <Link to="/journal" search={{ tab: 'todo' }} className={emptyLink}>
            Add a to-do
          </Link>
        </EmptyRow>
      ) : null}
      {todos.length === 0 ? null : (
        <div className="flex min-h-11 items-center justify-between">
          <Link
            to="/journal"
            search={{ tab: 'todo' }}
            className="inline-flex min-h-11 items-center text-[15px] font-bold text-link"
          >
            + Add a to-do
          </Link>
          {todos.length > 4 ? (
            <Link
              to="/journal"
              search={{ tab: 'todo' }}
              className="nm-muted inline-flex min-h-11 items-center text-[13px]"
            >
              + {todos.length - 4} more in your journal
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function HomeScreen() {
  const got = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const { data: letters = [], isPending: lettersComing } = got;
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);
  const people = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const circle = people.data;
  const asking = circle?.requests ?? [];
  const posted = useQuery({ queryKey: qk.sentToMe, queryFn: api.sentToMe });
  const { data: sent = [], isPending: sentComing } = posted;
  const fromFriends = [got, people, posted];
  const failed = fromFriends.find((x) => x.error)?.error;
  const note = useNoteToSelf();
  const journal = useJournal((s) => s.status);
  const todos = useLiveQuery(() => todoRepo.list(), [], [] as Todo[]);
  const { data: spaces = [], isSuccess: spacesKnown } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const written = useMyPosts();
  const myPosts = written.data ?? [];
  const mineNew = myPosts.some((p) => p.newLikes + p.newComments > 0);
  const [open, toggle] = useFolds();
  const fold = (k: Fold) => ({ open: open[k], onToggle: () => toggle(k) });
  const openTodos = todos.filter((t) => !t.done).length;

  const posts = (
    <HomeSection
      label="your posts"
      marker={<Marker colour="var(--color-lavender)" />}
      {...fold('posts')}
      badge={myPosts.length || undefined}
      dot={mineNew}
    >
      {written.error && !written.data ? (
        <DidNotLoad error={written.error} again={written.refetch} className="mt-1" />
      ) : (
        <YourPosts posts={myPosts} spaces={spaces} />
      )}
    </HomeSection>
  );

  return (
    <div>
      {/* the page's name for screen readers; the logo above already says where you are */}
      <h1 className="sr-only">Home</h1>
      <div className="mt-0.5 flex flex-col gap-2.5">
        <ConfirmRow />
        {/* no space yet: that comes first, or there's nobody here but you */}
        {spacesKnown && !spaces.length ? <SpacesForYou className="mb-1 mt-2" /> : null}
        <HomeSection label="note to self" marker={<SparkIcon />} {...fold('note')}>
          {note ? <AffirmationCard n={note} /> : <div aria-hidden="true" className="min-h-[148px]" />}
        </HomeSection>
        <HomeSection
          label="your journal"
          marker={<Marker colour="var(--color-mint)" />}
          {...fold('journal')}
          badge={openTodos ? `${openTodos} to do` : undefined}
        >
          {journal === 'locked' ? (
            <LockedOnHome />
          ) : journal === 'loading' || journal === 'none' ? (
            <div aria-hidden="true" className="min-h-[260px]" />
          ) : (
            <Journal todos={todos} />
          )}
        </HomeSection>
        {mineNew ? posts : null}
        <HomeSection
          label="from friends"
          marker={<Marker colour="var(--color-mustard)" />}
          {...fold('friends')}
          badge={sent.length + waiting.length + asking.length || undefined}
          dot={sent.length + waiting.length > 0}
        >
          {sent.length + waiting.length + asking.length === 0 ? (
            failed ? (
              <DidNotLoad
                error={failed}
                again={() => Promise.all(fromFriends.filter((x) => x.error).map((x) => x.refetch()))}
                className="mt-1"
              />
            ) : lettersComing || sentComing || !circle ? (
              <Waiting as="list" n={2} className="mt-1" />
            ) : circle.friends.length ? (
              <EmptyPage art="letter" line="Write to someone you miss">
                <Link to="/letters/new" search={{}} className={emptyLink}>
                  Write a letter
                </Link>
              </EmptyPage>
            ) : (
              <EmptyPage art="friends" line="Your people go here">
                <Link to="/out-there" search={{}} className={emptyLink}>
                  Go to your spaces
                </Link>
              </EmptyPage>
            )
          ) : null}
          <div className="flex flex-col gap-2">
            {sent.map((s) => (
              <Link
                key={s.id}
                to="/sent/$id"
                params={{ id: s.id }}
                className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline"
              >
                <Avatar a={s.sender.avatar} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{s.sender.name} sent you a post</span>
                  {s.line ? <span className="nm-muted block text-[13px]">{SEND_LINES[s.line]}</span> : null}
                </span>
                <Dot label="Unread" />
              </Link>
            ))}
            {waiting.map((l) => (
              <Link
                key={l.id}
                to="/letters/$id"
                params={{ id: l.id }}
                className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline"
              >
                <Avatar a={l.person.avatar} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">A letter from {l.person.name}</span>
                  <span className="nm-muted block text-[13px]">{l.when}. Open it when you’re ready.</span>
                </span>
                <Dot label="Unread" />
              </Link>
            ))}
            {asking.map((r) => (
              <Link
                key={r.id}
                to="/circle"
                className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline"
              >
                <Avatar a={r.person.avatar} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{r.person.name} asked to be friends</span>
                  <span className="nm-muted block text-[13px]">{sharedLine(r)}</span>
                </span>
              </Link>
            ))}
          </div>
        </HomeSection>
        <HomeSection
          label="on now: rooms and spaces"
          marker={<Marker colour="var(--color-lavender)" />}
          {...fold('live')}
        >
          <SpaceTiles />
          <LiveRooms bare heading="Live now, and coming up" className="mt-4 xl:hidden" />
        </HomeSection>
        {mineNew ? null : posts}
      </div>
    </div>
  );
}
