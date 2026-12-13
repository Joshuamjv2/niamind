import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, SPACE_MIN_MEMBERS, type Space } from '@/data/api';
import { Button, useToast, Hint } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';

function Progress({ n }: { n: number }) {
  const pct = Math.min(100, (n / SPACE_MIN_MEMBERS) * 100);
  return (
    <div className="mt-2.5">
      <div className="h-2 overflow-hidden rounded-full border-[1.5px] border-ink bg-paper" role="progressbar" aria-valuemin={0} aria-valuemax={SPACE_MIN_MEMBERS} aria-valuenow={n} aria-label="People waiting for this space">
        <div className="h-full bg-teal" style={{ width: `${pct}%` }} />
      </div>
      <p className="m-0 mt-1 text-[13px] font-bold">{n} of {SPACE_MIN_MEMBERS} · opens at {SPACE_MIN_MEMBERS}</p>
    </div>
  );
}

function Row({ s }: { s: Space }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const invite = useCreate((x) => x.invite);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      say(done);
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  const forming = s.status === 'forming';
  return (
    <article className="rounded-[20px] border-[1.5px] border-ink p-3.5 shadow-[2px_2px_0_var(--color-shadow)]" style={{ background: s.colour, color: '#1B2240' }}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-[38px] flex-none place-items-center rounded-xl border-2 font-display text-lg font-bold" style={{ borderColor: '#1B2240', background: '#FFFDF8' }}>{s.initial}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="m-0 text-[17px] font-bold leading-tight">{s.title}</h2>
            <span className="rounded-full border-2 px-2 text-[11px] font-bold" style={{ borderColor: '#1B2240', background: forming ? '#FFF1C7' : '#CBEAE4' }}>{s.mine ? 'Yours · forming' : forming ? 'Forming' : 'Open'}</span>
          </div>
          <p className="m-0 mt-1 text-[15px] leading-snug" style={{ color: '#4A5170' }}>{s.about}</p>
        </div>
      </div>
      {forming ? <Progress n={s.members ?? 0} /> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {s.mine ? (
          <Button onClick={() => invite(s.id)}>Invite friends</Button>
        ) : forming ? (
          s.joined ? (
            <Button variant="secondary" disabled={busy} onClick={() => void run(() => api.leaveSpace(s.id), `You left the waiting list for ${s.title}.`)}>On the waiting list · Leave</Button>
          ) : (
            <Button disabled={busy} onClick={() => void run(() => api.joinSpace(s.id), `You’re on the waiting list. ${s.title} opens at ${SPACE_MIN_MEMBERS} people.`)}>Join the waiting list</Button>
          )
        ) : (
          <Button disabled={busy} onClick={() => void run(() => api.joinSpace(s.id), `You joined ${s.title}.`)}>Join</Button>
        )}
      </div>
    </article>
  );
}

/** Find a space: search, join an open one, wait for a forming one, or start your own. */
export function FindSpacesScreen() {
  const [q, setQ] = useState('');
  const startSpace = useCreate((x) => x.startSpace);
  const { data: list = [], isPending } = useQuery({ queryKey: qk.findSpaces(q), queryFn: () => api.findSpaces(q), refetchInterval: 4000 });
  const mine = list.filter((s) => s.mine || (s.joined && s.status === 'forming'));
  const rest = list.filter((s) => !mine.includes(s));

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-1 pt-3.5">
        <Link to="/out-there" aria-label="Back to your spaces" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Find a space</h1>
      </header>
      <Hint id="find-spaces" className="mb-3 text-[15px] leading-snug text-muted">Small communities around everyday life. A new space opens once {SPACE_MIN_MEMBERS} people want it, so nobody walks into an empty room.</Hint>
      <input className="nm-field" type="search" aria-label="Search spaces" placeholder="Try cooking, walks, home" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 rounded-[20px] border-2 border-dashed border-ink p-3.5">
        <p className="m-0 font-bold">Can’t find yours?</p>
        <p className="m-0 mb-2.5 mt-0.5 text-sm text-muted">Start it. Invite a few friends, and it opens when {SPACE_MIN_MEMBERS} people are in.</p>
        <Button onClick={startSpace}>Start a space</Button>
      </div>
      {mine.length ? (
        <>
          <p className="nm-label mb-2 mt-6 text-[21px]">waiting to open</p>
          <div className="flex flex-col gap-3">{mine.map((s) => <Row key={s.id} s={s} />)}</div>
        </>
      ) : null}
      <p className="nm-label mb-2 mt-6 text-[21px]">{q ? 'what we found' : 'you might like'}</p>
      {isPending ? <p className="text-muted">Looking…</p> : null}
      {!isPending && rest.length === 0 ? <p className="text-muted">Nothing matches that yet. You could start it.</p> : null}
      <div className="flex flex-col gap-3">{rest.map((s) => <Row key={s.id} s={s} />)}</div>
    </div>
  );
}
