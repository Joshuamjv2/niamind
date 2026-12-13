import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Dot, SpaceTile } from '@/ui';

const card = 'rounded-2xl border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]';
const head = 'm-0 mb-2 text-xs font-bold uppercase tracking-wider text-muted';

/** Wide screens only (1280px+): what is open right now and what is waiting, without leaving the page. */
export function RightRail() {
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const live = spaces.filter((s) => s.live);
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);

  return (
    <aside aria-label="Around you" className="nm-scroll hidden h-dvh w-[300px] flex-none flex-col gap-4 py-5 pb-8 pl-1 pr-2 xl:flex">
      <section className={card}>
        <h2 className={head}>Live now</h2>
        {live.length === 0 ? <p className="m-0 text-muted">Nothing is live. That is fine too.</p> : null}
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {live.map((s) => (
            <li key={s.id}>
              <Link to="/out-there" search={{ space: s.id }} className="flex min-h-14 items-center gap-3 rounded-xl py-1">
                <SpaceTile initial={s.initial} colour={s.colour} size={44} round />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{s.title.split(',')[0]}</span>
                  <span className="block truncate text-sm text-muted">{s.activity}</span>
                </span>
                <Dot label="Live now" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className={head}>From friends</h2>
        {waiting.length === 0 ? <p className="m-0 text-muted">Nothing waiting. That is fine too.</p> : null}
        {waiting.map((l) => (
          <Link key={l.id} to="/letters/$id" params={{ id: l.id }} className="flex min-h-12 items-center gap-3">
            <span className="font-bold leading-tight">A letter from {l.person.name}</span>
            <span className="ml-auto"><Dot label="Unread" /></span>
          </Link>
        ))}
      </section>
    </aside>
  );
}
