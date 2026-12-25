import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { adminApi } from '@/data/api/admin';
import type { Room } from '@/data/api';
import { Avatar, Chip, DidNotLoad, EmptyPage, Lock, Sheet, Waiting } from '@/ui';

const SHOW = { now: 'On now', later: 'Coming up' } as const;
/** the porch is a place of its own */
const place = (r: Room) => (r.spaceName === r.title ? undefined : r.spaceName);
const hosts = (r: Room) => r.hosts.map((h) => h.name).join(', ');

/** Every room, private ones too: where it is, who hosts it and how many are in. Never the chat, or who's there. */
export function TeamRooms() {
  const rooms = useQuery({ queryKey: ['admin', 'rooms'], queryFn: adminApi.rooms, refetchInterval: 30_000 });
  const [q, setQ] = useState('');
  const [show, setShow] = useState<keyof typeof SHOW>('now');
  const [open, setOpen] = useState<string | null>(null);
  const all = rooms.data ?? [];
  const t = q.trim().toLowerCase().replace(/^@/, '');
  const list = all.filter(
    (r) =>
      (show === 'later') === !!r.startsAt &&
      (!t || [r.title, r.spaceName, ...r.hosts.flatMap((h) => [h.name, h.handle])].join(' ').toLowerCase().includes(t)),
  );
  const one = all.find((r) => r.id === open);
  return (
    <div>
      <input
        className="nm-field w-full"
        type="search"
        aria-label="Find a room"
        placeholder="Room, space or host"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Show">
        {(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => (
          <Chip key={k} pressed={show === k} className="min-h-11" onClick={() => setShow(k)}>
            {SHOW[k]}
          </Chip>
        ))}
      </div>
      {rooms.isPending ? <Waiting as="rows" className="mt-2.5" /> : null}
      {rooms.isError ? <DidNotLoad error={rooms.error} again={rooms.refetch} /> : null}
      {rooms.isSuccess && !list.length ? (
        <EmptyPage
          art={t ? 'search' : 'table'}
          line={t ? `No room for “${q.trim()}”` : show === 'now' ? 'No rooms on right now' : 'Nothing coming up'}
        />
      ) : null}
      {list.length ? (
        <ul className="m-0 mt-2.5 list-none rounded-[20px] border-[1.5px] border-ink bg-paper px-3 py-0.5">
          {list.map((r) => (
            <li key={r.id} className="border-t border-dashed border-line first:border-t-0">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setOpen(r.id)}
                className="flex min-h-14 w-full items-center gap-3 bg-transparent py-1.5 text-left text-ink"
              >
                <span
                  className={`grid size-[38px] flex-none place-items-center rounded-full border-[1.5px] border-ink text-sm font-extrabold ${r.startsAt ? 'bg-butter' : 'bg-mint'}`}
                >
                  {r.startsAt ? <Clock /> : r.here}
                  {r.startsAt ? null : <span className="sr-only"> here</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-bold leading-tight">
                    <span className="truncate">{r.title}</span>
                    {r.private ? <Lock size={14} className="flex-none" /> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-muted">
                    {[r.startsAt, place(r), hosts(r)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span aria-hidden="true" className="text-xl text-muted">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Sheet open={!!one} onClose={() => setOpen(null)} title={one?.title ?? 'A room'}>
        {one ? <OneRoom r={one} /> : null}
      </Sheet>
    </div>
  );
}

const Clock = () => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

function OneRoom({ r }: { r: Room }) {
  return (
    <div className="pb-1">
      <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-[15px] text-muted">
        {r.private ? <Lock size={14} /> : null}
        {[r.startsAt ? `Starts ${r.startsAt}` : `${r.here} here, room for ${r.cap}`, place(r)]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {r.hosts.length ? <h3 className="nm-heading mb-1 mt-4">Hosted by</h3> : null}
      {r.hosts.map((h) => (
        <Link
          key={h.id}
          to="/people/$id"
          params={{ id: h.id }}
          className="flex min-h-14 items-center gap-3 text-ink no-underline"
        >
          <Avatar a={h.avatar} size={38} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold leading-tight">{h.name}</span>
            <span className="block truncate text-sm text-muted">{h.handle}</span>
          </span>
          <span aria-hidden="true" className="text-xl text-muted">
            ›
          </span>
        </Link>
      ))}
    </div>
  );
}
