import type { Space } from '@/data/api';
import { Avatar } from '@/ui';
import { useFriendsHere } from './friendsHereStore';

/**
 * "Sam and Amara are here", or "Sam and others are here": friends of yours who let their friends see it. Never a
 * count. A tap shows all of them.
 */
export function KnownHere({
  space,
  full = false,
}: {
  space: Pick<Space, 'id' | 'known' | 'knownMore'>;
  full?: boolean;
}) {
  const open = useFriendsHere((s) => s.open);
  const known = space.known ?? [];
  const [first, second] = known.map((k) => k.person.name);
  if (!first) return null;
  const who =
    known.length > 2 || space.knownMore
      ? `${first} and others are`
      : second
        ? `${first} and ${second} are`
        : `${first} is`;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => open(space.id)}
      className={`flex min-h-11 max-w-full items-center gap-2.5 bg-transparent p-0 text-left ${full ? 'my-2' : 'mt-0.5'}`}
    >
      <span className="flex flex-none" aria-hidden="true">
        {known.map((k, i) => (
          <span
            key={k.person.id}
            className="rounded-full ring-2 ring-paper"
            style={{ marginLeft: i ? -9 : 0, zIndex: known.length - i }}
          >
            <Avatar a={k.person.avatar} size={full ? 32 : 24} />
          </span>
        ))}
      </span>
      <span
        className={`min-w-0 font-bold leading-snug [overflow-wrap:anywhere] ${full ? 'text-[15px]' : 'text-[14px]'}`}
      >
        {who} here
      </span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        aria-hidden="true"
        className="flex-none"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );
}
