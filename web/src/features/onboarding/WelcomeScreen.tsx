import { howMany } from '@/features/rooms/howMany';
import { useLayoutEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Room } from '@/data/api';
import { useAuth } from '@/features/auth/store';
import { Button, useToast, Waiting } from '@/ui';
import { markWelcomed } from './welcomed';
import { HouseRules } from '@/features/spaces/HouseRules';
import { toOpen } from '@/features/spaces/ToOpen';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { FaceMaker } from '@/features/face/FaceMaker';
import { myFace, useSaveFace } from '@/features/face/myFace';
import { every, useLive } from '@/data/live';
import { pendingLetter } from '@/features/letters/pendingLetter';
import { pendingRoom } from '@/features/rooms/pendingRoom';
import { forgetJoin, pendingJoin } from '@/features/spaces/pendingJoin';
import { TopicPicker } from '@/features/interests/TopicPicker';
import type { Space } from '@/data/api';

const short = (t: string) => t.split(',')[0];

/** The whole app in four words, said once, right at the start. */
const HOW = [
  { word: 'Your journal', mark: 'J', line: 'Notes and to-dos, just for you.', bg: 'var(--color-lavender)' },
  { word: 'Spaces', mark: 'S', line: 'Small groups around something you share.', bg: 'var(--color-mint)' },
  { word: 'Rooms', mark: 'R', line: 'Live chats in a space. Nothing is kept.', bg: 'var(--color-mustard)' },
  { word: 'Your circle', mark: 'C', line: 'Friends you write letters to.', bg: 'var(--color-peach)' },
];

/** Calm steps: how it fits together, your face, what brings you here, spaces that fit, then who is around right now. All can be skipped. */
export function WelcomeScreen() {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [step, setStep] = useState<'how' | 'face' | 'interests' | 'spaces' | 'room'>('how');
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [step]); // each step starts at its top
  const [interests, setInterests] = useState<string[]>([]);
  const [own, setOwn] = useState<string[]>([]);
  const [face, setFace] = useState(() => myFace(user));
  const saveFace = useSaveFace();
  // came from a space's public page: that space is ticked and first
  const [from] = useState(pendingJoin);
  const [picked, setPicked] = useState<string[]>(() => (from ? [from] : []));
  const [busy, setBusy] = useState(false);
  const { data: all = [], isPending } = useQuery({ queryKey: qk.findSpaces(''), queryFn: () => api.findSpaces('') });
  const { data: topics = [] } = useQuery({ queryKey: ['topics'], queryFn: api.topics, staleTime: 3_600_000 });
  const liveOn = useLive((s) => s.on);
  const { data: rooms = [] } = useQuery({
    queryKey: qk.rooms,
    queryFn: api.rooms,
    enabled: step === 'room',
    refetchInterval: every(liveOn, 10_000),
  });
  const open = all
    .filter((s) => s.status === 'open' && !s.private)
    .sort((a, b) => Number(b.id === from) - Number(a.id === from));
  // spaces about what you picked, the most of it first; the rest after (the one you came for stays first)
  const shared = (s: Space) => (s.topics ?? []).filter((t) => interests.includes(t));
  const matching = open
    .filter((s) => s.id === from || shared(s).length > 0)
    .sort((a, b) => Number(b.id === from) - Number(a.id === from) || shared(b).length - shared(a).length);
  const rest = open.filter((s) => !matching.includes(s));
  const topicName = (id: string) => topics.find((t) => t.id === id)?.name ?? id;
  const withRules = open.filter((s) => picked.includes(s.id) && s.rules?.length);
  const isOn = (r: Room) => !r.startsAt && !r.closing && r.here > 0 && r.here < r.cap;
  // rooms in the spaces you just picked first, and the porch, which is always open, last
  const live = [
    ...rooms.filter((r) => isOn(r) && picked.includes(r.spaceId)),
    ...rooms.filter((r) => isOn(r) && r.spaceId === 'open'),
  ];
  const name = user?.display_name?.split(' ')[0];

  const keepFace = () =>
    saveFace.mutate(face, {
      // they came for a room, or to write back: that won't wait for interests
      onSuccess: () => (pendingRoom() || pendingLetter() ? home() : setStep('interests')),
      onError: () => say('Could not save your face just now. Try again.'),
    });
  const home = () => {
    markWelcomed(user?.id);
    // the space they came for, if they haven't joined it here
    const waiting = pendingJoin();
    forgetJoin();
    if (waiting && !pendingRoom())
      void navigate({ to: '/space/$slug', params: { slug: waiting }, search: { via: 'page' } });
    else void navigate({ to: '/' });
  };
  const joinSpaces = async () => {
    setBusy(true);
    try {
      // the house rules of the spaces you picked are shown above the button, so joining agrees to them
      for (const id of picked) {
        await api.joinSpace(id, {
          agreeRules: !!open.find((s) => s.id === id)?.rules?.length,
          via: id === from ? 'page' : undefined,
        });
        if (id === from) forgetJoin();
      }
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      const now = await qc.fetchQuery({ queryKey: qk.rooms, queryFn: api.rooms, staleTime: 0 });
      // Your own space works without anyone else, so that is where you start. A room is offered only
      // when one is actually on in a space you picked.
      if (now.some((r) => isOn(r) && picked.includes(r.spaceId))) setStep('room');
      else {
        say('You’re in. Your spaces will fill up as people post.');
        home();
      }
    } catch {
      say('Could not join just now. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const enter = async (r: Room) => {
    setBusy(true);
    try {
      await api.joinRoom(r.id);
      await qc.invalidateQueries({ queryKey: qk.currentRoom });
      markWelcomed(user?.id);
      void navigate({ to: '/rooms/$id', params: { id: r.id } });
    } catch {
      say('That room just filled up. Try another.');
      void qc.invalidateQueries({ queryKey: qk.rooms });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto min-h-dvh max-w-[560px] px-4 pb-16 pt-8">
      <p className="m-0 text-sm font-bold text-muted">
        Step {{ how: 1, face: 2, interests: 3, spaces: 4, room: 5 }[step]} of 5
      </p>
      {step === 'how' ? (
        <section aria-labelledby="welcome-how">
          <h1 id="welcome-how" className="mb-5 mt-1 font-display text-[26px] font-bold leading-tight tracking-tight">
            Welcome{name ? `, ${name}` : ''}. Four things to know.
          </h1>
          <ul className="m-0 grid list-none gap-2.5 p-0">
            {HOW.map((h) => (
              <li key={h.word} className="flex items-start gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
                <span
                  aria-hidden="true"
                  className="grid size-10 flex-none place-items-center rounded-xl border-[1.5px] border-ink font-display text-lg font-bold"
                  style={{ background: h.bg }}
                >
                  {h.mark}
                </span>
                <span className="min-w-0">
                  <span className="block font-bold">{h.word}</span>
                  <span className="block text-[15px] leading-snug text-muted">{h.line}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button className="flex-1" onClick={() => setStep('face')}>
              Make my face
            </Button>
            <Button variant="quiet" onClick={home}>
              Skip for now
            </Button>
          </div>
        </section>
      ) : step === 'face' ? (
        <section aria-labelledby="welcome-face">
          <h1 id="welcome-face" className="mb-2 mt-1 font-display text-[26px] font-bold leading-tight tracking-tight">
            Now, your face.
          </h1>
          <p className="mb-4 mt-0 text-muted">A drawing that looks like you. It sits next to everything you share.</p>
          <FaceMaker value={face} onChange={setFace} />
          <div className="sticky bottom-0 -mx-4 mt-5 flex flex-wrap items-center gap-3 bg-cream/95 px-4 py-3">
            <Button className="flex-1" disabled={saveFace.isPending} onClick={keepFace}>
              {saveFace.isPending ? 'Saving…' : 'This is me'}
            </Button>
            <Button variant="quiet" onClick={() => setStep('interests')}>
              Give me one
            </Button>
          </div>
        </section>
      ) : step === 'interests' ? (
        <section aria-labelledby="welcome-interests">
          <h1
            id="welcome-interests"
            className="mb-2 mt-1 font-display text-[26px] font-bold leading-tight tracking-tight"
          >
            What brings you here?
          </h1>
          <p className="mb-5 mt-0 text-muted">Pick a few. Only you see these.</p>
          <TopicPicker
            label="What brings you here"
            picked={interests}
            onPicked={setInterests}
            own={own}
            onOwn={setOwn}
          />
          <div className="sticky bottom-0 -mx-4 mt-5 flex flex-wrap items-center gap-3 bg-cream/95 px-4 py-3">
            <Button
              className="flex-1"
              disabled={busy}
              onClick={() => {
                // saved quietly; the spaces step shows what fits either way
                if (interests.length || own.length) void api.setInterests(interests, own).catch(() => undefined);
                setStep('spaces');
              }}
            >
              Show me spaces
            </Button>
            <Button variant="quiet" onClick={() => setStep('spaces')}>
              Skip
            </Button>
          </div>
        </section>
      ) : step === 'spaces' ? (
        <section aria-labelledby="welcome-spaces">
          <h1 id="welcome-spaces" className="mb-4 mt-1 font-display text-[26px] font-bold leading-tight tracking-tight">
            Spaces for you
          </h1>
          {isPending ? <Waiting as="cards" /> : null}
          {matching.length ? (
            <>
              <h2 className="m-0 mb-2 text-[12px] font-extrabold uppercase tracking-[0.07em] text-muted">
                Picked for you
              </h2>
              <SpaceList
                spaces={matching}
                picked={picked}
                setPicked={setPicked}
                why={(s) => shared(s).map(topicName).join(' · ')}
              />
              {rest.length ? (
                <h2 className="m-0 mb-2 mt-5 text-[12px] font-extrabold uppercase tracking-[0.07em] text-muted">
                  More spaces
                </h2>
              ) : null}
            </>
          ) : null}
          <SpaceList spaces={rest} picked={picked} setPicked={setPicked} />
          {withRules.map((s) => (
            <HouseRules key={s.id} rules={s.rules!} title={`${short(s.title)} house rules`} className="mt-4" />
          ))}
          <div className="sticky bottom-0 -mx-4 mt-5 flex flex-wrap items-center gap-3 bg-cream/95 px-4 py-3">
            <Button className="flex-1" disabled={picked.length === 0 || busy} onClick={() => void joinSpaces()}>
              {picked.length === 0
                ? 'Tick a space to join'
                : `${withRules.length ? 'Agree and join' : 'Join'} ${picked.length === 1 ? '1 space' : `${picked.length} spaces`}`}
            </Button>
            <Button variant="quiet" onClick={home}>
              Skip
            </Button>
          </div>
        </section>
      ) : (
        <section aria-labelledby="welcome-room">
          <h1 id="welcome-room" className="mb-2 mt-1 font-display text-[26px] font-bold leading-tight tracking-tight">
            Some people are around right now.
          </h1>
          <p className="mb-5 mt-0 text-muted">
            You come in listening, and only the host sees you until you choose to speak. Leave whenever you like.
          </p>
          <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0">
            {live.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3">
                <span
                  aria-hidden="true"
                  className="grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-teal bg-paper font-display font-bold"
                >
                  {r.here}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{r.title}</span>
                  <span className="block truncate text-sm text-muted">
                    {howMany(r.here)} · {r.topic || 'whatever comes up'}
                  </span>
                </span>
                <Button disabled={busy} aria-label={`Join ${r.title}`} onClick={() => void enter(r)}>
                  Join
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="quiet" className="mt-5" onClick={home}>
            Start in my own space
          </Button>
        </section>
      )}
    </main>
  );
}

/** Spaces to tick. `why`: the picks a space matched, in orange under it. */
function SpaceList({
  spaces,
  picked,
  setPicked,
  why,
}: {
  spaces: Space[];
  picked: string[];
  setPicked: (f: (p: string[]) => string[]) => void;
  why?: (s: Space) => string;
}) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
      {spaces.map((s) => {
        const on = picked.includes(s.id);
        const because = why?.(s);
        return (
          <li key={s.id}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
              className={[
                'flex min-h-16 w-full items-start gap-3 rounded-2xl border-[1.5px] p-3 text-left text-ink',
                on ? 'border-ink bg-mustard/40' : 'border-ink/25 bg-paper',
              ].join(' ')}
            >
              <SpaceBadge space={s} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{short(s.title)}</span>
                {s.about ? <span className="block text-sm leading-snug text-muted">{s.about}</span> : null}
                {toOpen(s) ? <span className="mt-1 block text-[12px] font-bold">{toOpen(s)}</span> : null}
                {because ? <span className="mt-1 block text-[12px] font-bold text-rust">{because}</span> : null}
                {s.rules?.length ? (
                  <span className="mt-1 block text-[12px] font-bold text-muted">
                    {s.rules.length} house {s.rules.length === 1 ? 'rule' : 'rules'}
                  </span>
                ) : null}
              </span>
              <span
                aria-hidden="true"
                className={[
                  'mt-1 grid size-6 flex-none place-items-center rounded-md border-[1.5px] border-ink text-sm font-bold',
                  on ? 'bg-teal text-white' : 'bg-paper',
                ].join(' ')}
              >
                {on ? '✓' : ''}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
