import type { Space } from '@/data/api';
import { Avatar } from '@/ui';

/** "Amina and Amara are here": friends of yours who let their friends see it. Faces and names, never a count. */
export function KnownHere({ space, full = false }: { space: Pick<Space, 'known' | 'knownMore'>; full?: boolean }) {
  const known = space.known ?? [];
  if (!known.length) return null;
  const names = known.map((k) => k.person.name);
  const who = space.knownMore ? `${names.join(', ')} and other friends` : listOf(names);
  const here = known.length === 1 && !space.knownMore ? 'is here' : 'are here';
  const size = full ? 32 : 24;
  return (
    <div className={`flex items-center gap-2.5 ${full ? 'my-3.5' : 'mt-2'}`}>
      <span className="flex flex-none" aria-hidden="true">
        {known.map((k, i) => (
          <span
            key={k.person.id}
            className="rounded-full ring-2 ring-paper"
            style={{ marginLeft: i ? -9 : 0, zIndex: known.length - i }}
          >
            <Avatar a={k.person.avatar} size={size} />
          </span>
        ))}
      </span>
      <p className={`m-0 min-w-0 font-bold leading-snug ${full ? 'text-[15px]' : 'text-[14px]'}`}>
        {who} {here}
      </p>
    </div>
  );
}

const listOf = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
