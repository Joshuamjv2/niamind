import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Avatar, Dot } from '@/ui';

const row = 'flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline';

/** Your people: letters waiting for you and anyone asking to be friends. Calm when there's nothing. */
export function FriendsWidget() {
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);
  const asking = circle?.requests ?? [];

  return (
    <section aria-label="From friends" className="flex flex-col gap-2">
      {waiting.map((l) => (
        <Link key={l.id} to="/letters/$id" params={{ id: l.id }} className={row}>
          <Avatar a={l.person.avatar} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block font-bold">A letter from {l.person.name}</span>
            <span className="nm-muted block text-[13px]">{l.when}. Open it when you’re ready.</span>
          </span>
          <Dot label="Unread" />
        </Link>
      ))}
      {asking.map((r) => (
        <Link key={r.id} to="/circle" className={row}>
          <Avatar a={r.person.avatar} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{r.person.name} asked to be friends</span>
            <span className="nm-muted block text-[13px]">You are both in {r.via}</span>
          </span>
        </Link>
      ))}
      {waiting.length + asking.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 rounded-2xl border-2 border-dashed border-ink/30 px-3.5 py-2.5">
          <p className="m-0 flex-1 text-[15px] text-muted">Nothing waiting. That’s fine too.</p>
          <Link to="/letters/new" className="inline-flex min-h-11 items-center text-[15px] font-bold text-link">Write a letter</Link>
          <Link to="/circle" className="inline-flex min-h-11 items-center text-[15px] font-bold text-link">Your circle</Link>
        </div>
      ) : null}
    </section>
  );
}
