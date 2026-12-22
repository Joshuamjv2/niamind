import { useState } from 'react';
import { KnownHere } from './KnownHere';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, SPACE_MIN_MEMBERS, type Space } from '@/data/api';
import { Button, EmptyPage, useToast, Hint } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';
import { SpaceBadge } from './SpaceBadge';
import { textOn } from '@/ui/contrast';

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
  const { invite, editSpace, previewJoin } = useCreate();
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
  const on = textOn(s.colour);
  // on a deep colour (teal, say) the teal main button would melt into the card: use the outlined one
  const main = on.dark ? 'secondary' : 'primary';
  return (
    <article className="rounded-[20px] border-[1.5px] border-ink p-3.5 shadow-[2px_2px_0_var(--color-shadow)]" style={{ background: s.colour, color: on.ink }}>
      <div className="flex items-start gap-3">
        <SpaceBadge space={{ ...s, colour: '#FFFDF8' }} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="m-0 text-[17px] font-bold leading-tight">{s.title}</h2>
            <span className="rounded-full border-2 px-2 text-[11px] font-bold" style={{ borderColor: '#1B2240', color: '#1B2240', background: forming ? '#FFF1C7' : '#CBEAE4' }}>{s.mine ? 'Yours · forming' : forming ? 'Forming' : 'Open'}</span>
          </div>
          <p className="m-0 mt-1 text-[15px] leading-snug" style={{ color: on.muted }}>{s.about}</p>
          <KnownHere space={s} />
          {s.rules?.length ? <p className="m-0 mt-1.5 text-[13px] font-bold" style={{ color: on.muted }}>{s.rules.length} house {s.rules.length === 1 ? 'rule' : 'rules'}</p> : null}
        </div>
      </div>
      {forming ? <Progress n={s.members ?? 0} /> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {s.mine ? (
          <>
            {forming ? <Button variant={main} onClick={() => invite(s.id)}>Invite friends</Button> : null}
            <Button variant="secondary" onClick={() => editSpace(s)}>Edit</Button>
          </>
        ) : forming ? (
          s.joined ? (
            <Button variant="secondary" disabled={busy} onClick={() => void run(() => api.leaveSpace(s.id), `You left the waiting list for ${s.title}.`)}>On the waiting list · Leave</Button>
          ) : (
            <Button variant={main} disabled={busy} onClick={() => previewJoin(s)}>Join the waiting list</Button>
          )
        ) : (
          <Button variant={main} disabled={busy} onClick={() => previewJoin(s)}>Have a look</Button>
        )}
      </div>
    </article>
  );
}

/** Find a space: search, join an open one, wait for a forming one, or start your own. */
export function FindSpacesScreen() {
  const [q, setQ] = useState('');
  const startSpace = useCreate((x) => x.startSpace);
  const { data: list = [], isPending } = useQuery({ queryKey: qk.findSpaces(q), queryFn: () => api.findSpaces(q), refetchInterval: 15_000 });
  const mine = list.filter((s) => s.mine || (s.joined && s.status === 'forming'));
  const rest = list.filter((s) => !mine.includes(s));

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-1 pt-3.5">
        <Link to="/out-there" aria-label="Back to your spaces" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Find a space</h1>
      </header>
      <Hint id="find-spaces" className="mb-3 text-[15px] leading-snug text-muted">Small communities around everyday life. A new space opens once {SPACE_MIN_MEMBERS} people join it, so nobody walks into an empty room.</Hint>
      <input className="nm-field" type="search" aria-label="Search spaces" placeholder="Try cooking, walks, home" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 rounded-[20px] border-2 border-dashed border-ink p-3.5">
        <p className="m-0 font-bold">Can’t find yours?</p>
        <p className="m-0 mb-2.5 mt-0.5 text-sm text-muted">Start it. Invite a few friends, and it opens when {SPACE_MIN_MEMBERS} people are in.</p>
        <Button onClick={startSpace}>Start a space</Button>
      </div>
      {mine.length ? (
        <>
          <h2 className="nm-heading mb-3 mt-8">Waiting to open</h2>
          <div className="flex flex-col gap-3">{mine.map((s) => <Row key={s.id} s={s} />)}</div>
        </>
      ) : null}
      <h2 className="nm-heading mb-3 mt-8">{q ? 'What we found' : 'You might like'}</h2>
      {isPending ? <p className="text-muted">Looking…</p> : null}
      {!isPending && rest.length === 0 ? <EmptyPage art="search" line={q.trim() ? `No space for “${q.trim()}” yet` : 'You’re in all of them'}><Button onClick={startSpace}>Start a space</Button></EmptyPage> : null}
      <div className="flex flex-col gap-3">{rest.map((s) => <Row key={s.id} s={s} />)}</div>
    </div>
  );
}
