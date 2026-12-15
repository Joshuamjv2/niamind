import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useAuth } from '@/features/auth/store';
import { isWelcomed } from '@/features/onboarding/welcomed';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api, qk } from '@/data/api';
import { Avatar, Button, Dot, useToast } from '@/ui';
import { affirmRepo, journalRepo, pickShown, quickRepo, todoRepo, type Affirmation, type JournalPage, type Todo } from '@/data/device/db';
import { SparkIcon, PauseIcon, PlayIcon, CheckIcon, CloseIcon } from '@/app/shell/icons';
import { clip, pageDate, remText } from '@/features/journal/dates';
import { toggleAffirmation, usePlayer } from '@/features/journal/affirmationAudio';
import { HomeSection, Marker } from './HomeSection';
import { YourPosts, useMyPosts } from './YourPosts';
import { RoomsBlock } from '@/features/rooms/RoomsBlock';
import { SpaceTiles } from '@/features/spaces/SpaceTiles';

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

function AffirmationCard({ list, shown }: { list: Affirmation[]; shown: Affirmation }) {
  const playing = usePlayer((s) => s.playingId === shown.id);
  const next = () => {
    const i = list.findIndex((a) => a.id === shown.id);
    const n = list[(i + 1) % list.length];
    if (n) void affirmRepo.setShown(n.id);
  };
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-mustard p-3.5 shadow-[3px_3px_0_var(--color-shadow)]">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-12 flex-none place-items-center rounded-[14px] border-[1.5px] border-ink bg-paper"><SparkIcon size={30} /></span>
        <p className="m-0 min-w-0 flex-1 font-hand text-[26px] font-semibold leading-none">{shown.text}</p>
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
        <button type="button" aria-label={playing ? 'Pause your note to self' : 'Play your note to self'} onClick={() => toggleAffirmation(shown)} className="grid size-[52px] flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal shadow-[2px_2px_0_var(--color-shadow)]">
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {list.length > 1 ? <button type="button" onClick={next} className="min-h-11 bg-transparent px-3 text-[15px] font-bold underline">Show another</button> : null}
        <Link to="/journal" search={{ tab: 'line' }} className="ml-auto inline-flex min-h-11 items-center px-1.5 text-[15px] font-bold underline">Manage</Link>
      </div>
    </div>
  );
}

function Moment({ aff, onDone }: { aff: string; onDone: () => void }) {
  const say = useToast((s) => s.say);
  const moments = useMemo(() => momentsFor(aff), [aff]);
  const [i, setI] = useState(() => Math.floor(Math.random() * moments.length));
  const [text, setText] = useState('');
  const m = moments[i]!;
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]">
      <p className="nm-heading first-letter:uppercase">{m.label}</p>
      <h2 className="mb-3 mt-1 font-display text-[23px] font-bold leading-[1.1] tracking-tight">{m.prompt}</h2>
      <textarea className="nm-field nm-lined" aria-label="Your answer" rows={3} placeholder={m.hint} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={!text.trim()}
          onClick={async () => {
            await journalRepo.add(`${m.prompt}\n${text.trim()}`);
            setText('');
            onDone();
            say('Saved to your notebook. Private to you.');
          }}
        >
          Save to notebook
        </Button>
        <Button
          variant="secondary"
          onClick={async () => {
            await quickRepo.add(m.prompt);
            setText('');
            onDone();
            say('Saved in your notes for later.');
          }}
        >
          Save for later
        </Button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4">
        <button type="button" className={linkBtn} onClick={() => { setI((n) => (n + 1) % moments.length); setText(''); }}>Another one</button>
        <button type="button" className={[linkBtn, '!font-semibold !text-muted'].join(' ')} onClick={() => { setText(''); onDone(); }}>Not now</button>
      </div>
    </div>
  );
}

function Today({ todos, first }: { todos: Todo[]; first?: JournalPage }) {
  const done = todos.filter((t) => t.done).length;
  const shown = todos.slice(0, 4);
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
        {todos.length > 4 ? <span className="nm-muted text-[13px]">+ {todos.length - 4} more in your journal</span> : null}
      </div>
      {first ? (
        <Link to="/journal" search={{ tab: 'notebook' }} className="block border-t-2 border-ink/20 py-2.5 text-left text-ink no-underline">
          <span className="block text-[13px] font-bold text-muted">{pageDate(first.date)} in your notebook</span>
          <span className="mt-0.5 block truncate text-base leading-snug">{clip(first.text, 120)}</span>
        </Link>
      ) : null}
      <Link to="/journal" className="my-1.5 mb-2 inline-flex min-h-11 items-center justify-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white no-underline shadow-[2px_2px_0_var(--color-shadow)]">Open your journal</Link>
    </div>
  );
}

export function HomeScreen() {
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const asking = circle?.requests ?? [];
  const affs = useLiveQuery(() => affirmRepo.list(), [], [] as Affirmation[]);
  const shownId = useLiveQuery(() => affirmRepo.shownId(), []);
  const todos = useLiveQuery(() => todoRepo.list(), [], [] as Todo[]);
  const pages = useLiveQuery(() => journalRepo.recent(1), [], [] as JournalPage[]);
  const shown = pickShown(affs, shownId);
  const { data: spaces = [], isSuccess: spacesLoaded } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  // someone new (in no space yet) gets the welcome once, on this device
  useEffect(() => {
    if (spacesLoaded && spaces.length === 0 && !isWelcomed(user?.id)) void navigate({ to: '/welcome' });
  }, [spacesLoaded, spaces.length, user?.id, navigate]);
  const { data: myPosts = [] } = useMyPosts();
  const mineNew = myPosts.some((p) => p.newLikes + p.newComments > 0);
  const [open, setOpen] = useState({ aff: true, moment: false, today: true, mine: false, rooms: true, friends: true });
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const openTodos = todos.filter((t) => !t.done).length;

  return (
    <div>
      {/* the page's name for screen readers; the logo above already says where you are */}
      <h1 className="sr-only">Home</h1>
      <div className="mt-2 flex flex-col gap-4">
        <HomeSection label="on now: rooms and spaces" marker={<Marker colour="var(--color-lavender)" />} open={open.rooms} onToggle={() => toggle('rooms')}>
          <SpaceTiles />
          <p className="m-0 mt-4 text-sm font-bold text-muted">Live now, and coming up</p>
          <RoomsBlock home />
        </HomeSection>
        <HomeSection label="from friends" marker={<Marker colour="var(--color-mustard)" />} open={open.friends} onToggle={() => toggle('friends')} badge={waiting.length + asking.length || undefined} dot={waiting.length > 0}>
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
        {shown ? (
          <HomeSection label="note to self" marker={<SparkIcon />} open={open.aff} onToggle={() => toggle('aff')}>
            <AffirmationCard list={affs} shown={shown} />
          </HomeSection>
        ) : null}
        <HomeSection label="your to-dos" marker={<Marker colour="var(--color-peach)" />} open={open.today} onToggle={() => toggle('today')} badge={openTodos || undefined}>
          <Today todos={todos} first={pages[0]} />
        </HomeSection>
        <HomeSection label="a minute to yourself" marker={<Marker colour="var(--color-mint)" />} open={open.moment} onToggle={() => toggle('moment')}>
          <Moment aff={shown?.text ?? 'your note to self'} onDone={() => setOpen((o) => ({ ...o, moment: false }))} />
        </HomeSection>
        <HomeSection label="your posts" marker={<Marker colour="var(--color-lavender)" />} open={open.mine} onToggle={() => toggle('mine')} badge={myPosts.length || undefined} dot={mineNew}>
          <YourPosts posts={myPosts} spaces={spaces} />
        </HomeSection>
      </div>
    </div>
  );
}
