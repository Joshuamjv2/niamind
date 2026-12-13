import { useNavigate } from '@tanstack/react-router';
import type { Room } from '@/data/api';
import { useSpaces } from '@/features/spaces/store';
import { useCurrentRoom, useRooms, roomSub } from './hooks';
import { useRoomUi } from './roomStore';

/** Rooms on, or coming up, as circles. A solid ring is live; dashed has not started. */
export function RoomStrip({ spaceId, home = false }: { spaceId?: string; home?: boolean }) {
  const navigate = useNavigate();
  const { data: rooms = [] } = useRooms();
  const { data: current } = useCurrentRoom();
  const favourites = useSpaces((s) => s.favourites);
  const { askJoin, startRoom } = useRoomUi();
  const list = rooms.filter((r: Room) => (spaceId ? r.spaceId === spaceId : home ? r.spaceId === 'open' || favourites.includes(r.spaceId) || r.going || r.id === current : true));

  return (
    <div className="nm-scroll -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 pt-2 md:mx-0 md:px-0">
      {list.map((r) => {
        const here = r.id === current;
        const ring = r.startsAt ? 'dashed' : 'solid';
        const colour = here ? '#F5C242' : r.here >= r.cap && !r.startsAt ? '#C2410C' : '#1F8A7D';
        return (
          <button
            key={r.id}
            type="button"
            aria-label={`${r.title}. ${roomSub(r, here)}`}
            onClick={() => (here ? void navigate({ to: '/rooms/$id', params: { id: r.id } }) : askJoin(r.id))}
            className="flex w-20 flex-none flex-col items-center gap-1.5 bg-transparent p-0 text-ink"
          >
            <span className="grid size-[72px] place-items-center rounded-full p-1" style={{ border: `3px ${ring} ${colour}` }}>
              <span className="grid size-full place-items-center rounded-full border-2 border-ink bg-paper font-display text-[22px] font-extrabold">{r.title[0]}</span>
            </span>
            <span className="line-clamp-2 max-w-20 text-center text-[13px] font-bold leading-tight">{r.title}</span>
            <span className="nm-muted text-xs">{roomSub(r, here)}</span>
          </button>
        );
      })}
      <button type="button" aria-label="Open a room" onClick={() => startRoom(spaceId ?? null)} className="flex w-20 flex-none flex-col items-center gap-1.5 bg-transparent p-0 text-ink">
        <span className="grid size-[72px] place-items-center rounded-full border-[3px] border-dashed border-ink/40 p-1">
          <span className="grid size-full place-items-center rounded-full border-2 border-ink bg-mustard font-display text-[28px] font-extrabold">+</span>
        </span>
        <span className="text-[13px] font-bold">Open a room</span>
      </button>
    </div>
  );
}
