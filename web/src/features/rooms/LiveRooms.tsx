import { Link, useNavigate } from '@tanstack/react-router';
import type { Room } from '@/data/api';
import { Button, EmptyPage, EmptyRow, Lock, Waiting } from '@/ui';
import { useCurrentRoom, useRooms } from './hooks';
import { useRoomUi } from './roomStore';
import { howMany } from './howMany';
import { endsLabel, useNow } from './roomTime';
import { HomeCard } from '@/features/home/HomeSection';
import type { FoldProps } from '@/features/home/folds';

const MOST = 5;

/** What a row says under the room's name: its space, who's in, and when it ends (or starts). */
function liveLine(r: Room, here: boolean, now: number): string {
  const space = r.spaceName || (r.spaceId === 'open' ? 'The porch' : '');
  if (r.startsAt) return [space, `starts ${r.startsAt}`, r.going ? 'you’re going' : ''].filter(Boolean).join(' · ');
  const who = here ? 'you’re here' : r.here >= r.cap ? `full (${r.here})` : r.here ? `${r.here} in` : howMany(0);
  const ends = r.closing ? 'closing' : r.endsAt ? endsLabel(r.endsAt, now) : '';
  return [space === r.title ? '' : space, who, ends].filter(Boolean).join(' · ');
}

/**
 * Rooms on right now, by name, with their space, how many are in and when they end; then the ones coming up.
 * A short list: the rest are a tap away.
 */
export function LiveRooms({
  heading = 'Live now',
  className = '',
  fold,
  bare = false,
}: {
  heading?: string;
  className?: string;
  fold?: FoldProps;
  bare?: boolean;
}) {
  const navigate = useNavigate();
  const now = useNow();
  const { data: rooms = [], isPending } = useRooms();
  const { data: current } = useCurrentRoom();
  const { askJoin, startRoom } = useRoomUi();
  const live = rooms
    .filter((r) => !r.startsAt)
    .sort((a, b) => Number(b.id === current) - Number(a.id === current) || b.here - a.here);
  const later = rooms.filter((r) => r.startsAt);
  const list = [...live, ...later];
  const shown = list.slice(0, MOST);
  const go = (r: Room) =>
    r.id === current ? void navigate({ to: '/rooms/$id', params: { id: r.id } }) : askJoin(r.id);

  const none = !isPending && list.length === 0;
  const start = <Button onClick={() => startRoom(null)}>Open a room</Button>;
  const openOne = none ? null : (
    <button
      type="button"
      onClick={() => startRoom(null)}
      className="min-h-11 flex-none bg-transparent px-1 text-sm font-bold text-link"
    >
      Open a room
    </button>
  );
  const body = (
    <>
      {isPending ? <Waiting as="list" n={2} /> : null}
      {!none ? null : bare ? (
        <EmptyRow art="table" line="Pull up a chair">
          {start}
        </EmptyRow>
      ) : (
        <EmptyPage art="table" line="Pull up a chair">
          {start}
        </EmptyPage>
      )}
      <Rows shown={shown} current={current} now={now} go={go} />
      {list.length > MOST ? (
        <Link to="/out-there" className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-link">
          See all {list.length} rooms
        </Link>
      ) : null}
    </>
  );
  if (bare) {
    return (
      <div className={className}>
        <div className="flex items-center justify-between">
          <p className="m-0 text-sm font-bold text-muted">{heading}</p>
          {openOne}
        </div>
        {body}
      </div>
    );
  }
  if (fold) {
    return (
      <div className={className}>
        <HomeCard label={heading} {...fold} badge={live.length || undefined} action={openOne}>
          {body}
        </HomeCard>
      </div>
    );
  }
  return (
    <section
      aria-labelledby="live-rooms"
      className={`rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5 shadow-[3px_3px_0_var(--color-shadow)] ${className}`}
    >
      <div className="flex items-center gap-2">
        {live.length ? (
          <span aria-hidden="true" className="relative block size-2.5 flex-none rounded-full bg-teal">
            <span className="nm-livedot !right-0 !top-0" />
          </span>
        ) : null}
        <h2 id="live-rooms" className="m-0 flex-1 font-display text-[17px] font-bold tracking-tight">
          {heading}
        </h2>
        {openOne}
      </div>
      <div className="mt-1">{body}</div>
    </section>
  );
}

function Rows({
  shown,
  current,
  now,
  go,
}: {
  shown: Room[];
  current: string | null | undefined;
  now: number;
  go: (r: Room) => void;
}) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {shown.map((r) => {
        const here = r.id === current;
        const on = !r.startsAt && !r.closing;
        return (
          <li key={r.id} className="border-t border-dashed border-line first:border-t-0">
            <button
              type="button"
              onClick={() => go(r)}
              className="flex min-h-14 w-full items-center gap-2.5 bg-transparent py-2 text-left text-ink"
            >
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[15px] font-bold leading-tight [overflow-wrap:anywhere]">
                  {r.title} {r.private ? <Lock size={13} /> : null}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-muted">{liveLine(r, here, now)}</span>
              </span>
              {on ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-teal" /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
