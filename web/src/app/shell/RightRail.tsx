import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Dot } from '@/ui';
import { LiveRooms } from '@/features/rooms/LiveRooms';

const card = 'rounded-2xl border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]';
const head = 'm-0 mb-2 text-xs font-bold uppercase tracking-wider text-muted';

/** Wide screens only (1280px+): the rooms on right now and what is waiting from friends, without leaving the page. */
export function RightRail() {
  const { data: letters = [] } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const waiting = letters.filter((l) => l.dir === 'in' && !l.opened);

  const { data: sent = [] } = useQuery({ queryKey: qk.sentToMe, queryFn: api.sentToMe });

  return (
    <aside
      aria-label="Around you"
      className="nm-scroll hidden h-dvh w-[300px] flex-none flex-col gap-4 py-5 pb-8 pl-1 pr-2 xl:flex"
    >
      <LiveRooms />

      <section className={card}>
        <h2 className={head}>From friends</h2>
        {waiting.length + sent.length === 0 ? (
          <p className="m-0 text-muted">Nothing waiting. That is fine too.</p>
        ) : null}
        {sent.map((s) => (
          <Link key={s.id} to="/sent/$id" params={{ id: s.id }} className="flex min-h-12 items-center gap-3">
            <span className="font-bold leading-tight">{s.sender.name} sent you a post</span>
            <span className="ml-auto">
              <Dot label="Unread" />
            </span>
          </Link>
        ))}
        {waiting.map((l) => (
          <Link key={l.id} to="/letters/$id" params={{ id: l.id }} className="flex min-h-12 items-center gap-3">
            <span className="font-bold leading-tight">A letter from {l.person.name}</span>
            <span className="ml-auto">
              <Dot label="Unread" />
            </span>
          </Link>
        ))}
      </section>
    </aside>
  );
}
