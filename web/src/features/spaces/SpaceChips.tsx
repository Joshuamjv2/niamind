import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Tabs } from '@/ui';
import { useSpaces } from './store';
import { spaceStatus } from './status';

/** The compass on Find: go looking. */
function CompassIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </svg>
  );
}

/**
 * Out there's row: All, then every space you're in (your favourites first), sliding sideways when it's long. A dot
 * means something new. Find stays pinned on the right, so there's always a way to more spaces.
 */
export function SpaceChips({ selected }: { selected?: string }) {
  const navigate = useNavigate();
  const { favourites, muted } = useSpaces();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const mine = spaces
    .filter((s) => (s.joined && s.status === 'open') || s.id === selected)
    .sort(
      (a, b) =>
        Number(!favourites.includes(a.id)) - Number(!favourites.includes(b.id)) || a.title.localeCompare(b.title),
    );
  // posts only: a live room is already in the rooms list
  const anyNew = spaces.some((s) => s.fresh && !muted.includes(s.id));

  return (
    <Tabs
      label="Spaces"
      className="pt-1"
      value={selected ?? 'all'}
      onChange={(k) => void navigate({ to: '/out-there', search: k === 'all' ? {} : { space: k } })}
      items={[
        { k: 'all', label: 'All', dot: !!selected && anyNew },
        ...mine.map((s) => {
          const st = spaceStatus(s, muted);
          return {
            k: s.id,
            label: s.title.split(',')[0],
            name: `${s.title}${st === 'caught-up' ? '' : st === 'live' ? ', a room is on' : ', new posts'}`,
            // teal while a room is on, as in the rooms list; rust for posts, until you've seen them
            dot: st === 'live' ? ('live' as const) : st === 'new',
          };
        }),
      ]}
      end={
        <Link
          to="/spaces"
          aria-label="Find spaces"
          className="nm-press inline-flex min-h-10 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-mustard px-3.5 text-[14px] font-bold text-ink no-underline shadow-[2px_2px_0_var(--color-shadow)]"
        >
          <CompassIcon />
          Find
        </Link>
      }
    />
  );
}
