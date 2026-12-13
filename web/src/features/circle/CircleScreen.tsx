import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Avatar, Button, Dot, FoldSection, useToast, Hint } from '@/ui';
import { StampRow } from '@/features/letters/StampRow';
import { usePersonSheet } from '@/features/people/personSheetStore';

export function CircleScreen() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const openPerson = usePersonSheet((s) => s.open);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.circle });
  const accept = useMutation({ mutationFn: api.acceptRequest, onSuccess: () => { refresh(); say('Added to your circle.'); } });
  const decline = useMutation({ mutationFn: api.declineRequest, onSuccess: refresh });

  return (
    <div>
      <div className="mt-4 flex items-end justify-between gap-3 md:min-h-12 md:items-center">
        <h1 className="m-0 font-display text-[25px] font-bold tracking-tight">Your circle</h1>
        <Link to="/letters/new" search={{}} className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]">Write a letter</Link>
      </div>
      <Hint id="circle" className="mt-2 text-muted">Letters travel only between friends. No messages, no counts.</Hint>
      <div className="mt-4"><StampRow /></div>

      {circle && circle.requests.length > 0 ? (
        <FoldSection title="Asking to be friends">
          {circle.requests.map((r) => (
            <div key={r.id} className="mt-2 flex flex-wrap items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3">
              <Avatar a={r.person.avatar} label={r.person.name} />
              <div className="min-w-0 flex-1">
                <p className="m-0 font-bold">{r.person.name}</p>
                <p className="m-0 text-sm text-muted">You are both in {r.via}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="quiet" aria-label={`Not now, ${r.person.name}`} onClick={() => decline.mutate(r.id)}>Not now</Button>
                <Button aria-label={`Accept ${r.person.name}`} onClick={() => accept.mutate(r.id)}>Accept</Button>
              </div>
            </div>
          ))}
        </FoldSection>
      ) : null}

      <FoldSection title="Letters">
        {letters.length === 0 ? <p className="m-0 text-muted">No letters yet.</p> : null}
        {letters.map((l) => {
          const unread = l.dir === 'in' && !l.opened;
          return (
            <Link key={l.id} to="/letters/$id" params={{ id: l.id }} className="mt-2 flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3">
              <Avatar a={l.person.avatar} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{l.dir === 'in' ? `From ${l.person.name}` : `To ${l.person.name}`}</span>
                <span className="block text-sm text-muted">{l.when}</span>
              </span>
              {unread ? <Dot label="Unread" /> : null}
            </Link>
          );
        })}
      </FoldSection>

      <FoldSection title="Friends">
        {circle && circle.friends.length === 0 ? (
          <p className="m-0 text-muted">Nobody yet. Tap someone’s name on a post or in a room to ask them.</p>
        ) : null}
        <ul className="m-0 grid list-none gap-2 p-0">
          {circle?.friends.map((f) => (
            <li key={f.id} className="flex items-center gap-3">
              <button type="button" aria-label={`About ${f.name}`} onClick={() => openPerson(f.id)} className="flex min-h-11 flex-1 items-center gap-3 bg-transparent p-0 text-left">
                <Avatar a={f.avatar} label={f.name} />
                <span className="font-bold">{f.name}</span>
              </button>
              <Link to="/letters/new" search={{ to: f.id }} className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold">Write</Link>
            </li>
          ))}
        </ul>
        {circle && circle.asked.length > 0 ? (
          <p className="mb-0 mt-3 text-sm text-muted">Waiting to hear back from {circle.asked.map((p) => p.name).join(', ')}.</p>
        ) : null}
      </FoldSection>
    </div>
  );
}
