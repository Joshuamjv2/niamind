import { useNavigate } from '@tanstack/react-router';
import type { Room } from '@/data/api';
import { Lock } from '@/ui';
import { useCurrentRoom, useRooms } from './hooks';
import { useRoomUi } from './roomStore';
import { howMany } from './howMany';
import { PlusIcon } from '@/app/shell/icons';

/** The rooms on now and coming up, under their heading, in one space or everywhere. None: nothing at all. */
export function RoomsBlock({ spaceId, title }: { spaceId?: string; title: string }) {
  const navigate = useNavigate();
  const { data: rooms = [] } = useRooms();
  const { data: current } = useCurrentRoom();
  const { askJoin } = useRoomUi();
  const list = rooms.filter((r: Room) => !spaceId || r.spaceId === spaceId);
  const go = (r: Room) =>
    r.id === current ? void navigate({ to: '/rooms/$id', params: { id: r.id } }) : askJoin(r.id);

  if (!list.length) return null;
  return (
    <>
      <h2 className="nm-heading mt-7">{title}</h2>
      <div className="mt-1.5 flex flex-col gap-2">
        {list.map((r) => {
          const here = r.id === current;
          const live = !r.startsAt && !r.closing;
          const cta = here ? 'Open' : r.startsAt ? (r.going ? 'Going' : 'See') : r.here >= r.cap ? 'Full' : 'Join';
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => go(r)}
              className="nm-press flex w-full items-center gap-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-2.5 text-left text-ink shadow-[2px_2px_0_var(--color-shadow)]"
            >
              <span
                aria-hidden="true"
                className="relative grid size-[46px] flex-none place-items-center rounded-full border-[1.5px] border-ink bg-mint font-display text-[15px] font-bold text-ink"
              >
                {r.startsAt ? <Tile r={r} /> : r.here || <PlusIcon size={20} />}
                {live ? <span className="nm-livedot" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-base font-bold leading-tight [overflow-wrap:anywhere]">
                  {r.title} {r.private ? <Lock size={14} /> : null}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-muted">
                  {r.startsAt
                    ? `Starts ${r.startsAt}${r.going ? ' · you’re going' : ''}`
                    : `${howMany(r.here)} · ${r.locked ? 'private' : r.topic || 'whatever comes up'}`}
                </span>
              </span>
              <span className="flex min-h-9 flex-none items-center rounded-full border-[1.5px] border-ink bg-mustard px-3.5 text-sm font-bold text-ink">
                {cta}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Its day over its time, small enough for the circle. */
function Tile({ r }: { r: Room }) {
  const d = new Date(r.starts ?? Date.now());
  const today = d.toDateString() === new Date().toDateString();
  return (
    <span className="block text-center leading-none">
      <span className="block text-[10px] font-extrabold uppercase text-rust-deep">
        {today ? 'Today' : d.toLocaleDateString('en', { weekday: 'short' })}
      </span>
      <span className="mt-0.5 block text-[14px]">
        {d.getHours() % 12 || 12}
        {d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, '0')}` : d.getHours() < 12 ? ' am' : ' pm'}
      </span>
    </span>
  );
}
