import { useNavigate } from '@tanstack/react-router';
import type { Room } from '@/data/api';
import { Lock } from '@/ui';
import { useSpaces } from '@/features/spaces/store';
import { useCurrentRoom, useRooms, roomSub } from './hooks';
import { useRoomUi } from './roomStore';

/**
 * Rooms are the live thing, so they get their own look: dark rows with a pulsing dot.
 * On Home, two or more rooms show as circles (a glance at what is on); one room is a single row;
 * none is a calm line with "Open a room". A space page always lists its rooms as rows.
 */
export function RoomsBlock({ spaceId, home = false }: { spaceId?: string; home?: boolean }) {
  const navigate = useNavigate();
  const { data: rooms = [] } = useRooms();
  const { data: current } = useCurrentRoom();
  const favourites = useSpaces((s) => s.favourites);
  const { askJoin, startRoom } = useRoomUi();
  const list = rooms.filter((r: Room) =>
    spaceId
      ? r.spaceId === spaceId
      : home
        ? r.spaceId === 'open' || favourites.includes(r.spaceId) || !!r.going || r.id === current
        : true,
  );
  const go = (r: Room) =>
    r.id === current ? void navigate({ to: '/rooms/$id', params: { id: r.id } }) : askJoin(r.id);

  if (list.length === 0)
    return (
      <div className="mt-2 flex items-center gap-3 rounded-[18px] border-2 border-dashed border-ink/35 px-3.5 py-3">
        <p className="m-0 flex-1 text-[15px] leading-snug text-muted">No rooms on right now. That’s fine too.</p>
        <button
          type="button"
          onClick={() => startRoom(spaceId ?? null)}
          className="nm-press min-h-11 flex-none rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink"
        >
          Open a room
        </button>
      </div>
    );

  if (home && list.length >= 2)
    return (
      <div className="nm-scroll -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-2 md:mx-0 md:px-0">
        {list.map((r) => {
          const here = r.id === current;
          const live = !r.startsAt && !r.closing;
          return (
            // no aria-label: what it says aloud is what it shows (its name, then who's in), so the two never drift
            <button
              key={r.id}
              type="button"
              onClick={() => go(r)}
              className="nm-press flex w-[84px] flex-none flex-col items-center gap-1.5 bg-transparent p-0 text-ink"
            >
              <span
                aria-hidden="true"
                className="relative grid size-[72px] place-items-center rounded-full p-1"
                style={{
                  border: `3px ${live ? 'solid' : 'dashed'} ${here ? 'var(--color-mustard)' : live ? 'var(--color-teal)' : 'var(--color-ink)'}`,
                }}
              >
                <span className="grid size-full place-items-center rounded-full border-[1.5px] border-ink bg-paper font-display text-lg font-bold text-ink">
                  {r.startsAt ? r.startsAt.replace(' ', '') : r.here}
                </span>
                {live ? <span aria-hidden="true" className="nm-livedot" style={{ top: 2, right: 2 }} /> : null}
              </span>
              <span className="line-clamp-2 max-w-[84px] text-center text-[13px] font-bold leading-tight">
                {r.title} {r.private ? <Lock size={12} /> : null}
              </span>
              <span className="text-xs text-muted">{roomSub(r, here)}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="Open a room"
          onClick={() => startRoom(spaceId ?? null)}
          className="nm-press flex w-[84px] flex-none flex-col items-center gap-1.5 bg-transparent p-0 text-ink"
        >
          <span className="grid size-[72px] place-items-center rounded-full border-[3px] border-dashed border-ink/40 p-1">
            <span className="grid size-full place-items-center rounded-full border-[1.5px] border-ink bg-mustard font-display text-[25px] font-bold">
              +
            </span>
          </span>
          <span className="text-[13px] font-bold">Open a room</span>
        </button>
      </div>
    );

  return (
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
              {r.startsAt ? r.startsAt.replace(' ', '') : r.here}
              {live ? <span className="nm-livedot" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-base font-bold leading-tight [overflow-wrap:anywhere]">
                {r.title} {r.private ? <Lock size={14} /> : null}
              </span>
              <span className="mt-0.5 block truncate text-[13px] text-muted">
                {r.startsAt
                  ? `Starts ${r.startsAt}${r.going ? ' · you’re going' : ''}`
                  : `${r.here} here · ${r.locked ? 'private' : r.topic || 'whatever comes up'}`}
              </span>
            </span>
            <span className="flex min-h-9 flex-none items-center rounded-full border-[1.5px] border-ink bg-mustard px-3.5 text-sm font-bold text-ink">
              {cta}
            </span>
          </button>
        );
      })}
    </div>
  );
}
