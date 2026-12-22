import type { Space } from '@/data/api';
import { Avatar } from '@/ui';

/** "Amina and Amara are here": friends first, then people from your other spaces. Faces and names, never a count.
 * `full` adds where you know the others from ("You know Wanjiru from Night owls"). */
export function KnownHere({ space, full = false }: { space: Pick<Space, 'known' | 'knownMore'>; full?: boolean }) {
  const known = space.known ?? [];
  if (!known.length) return null;
  const names = known.map((k) => k.person.name);
  const who = space.knownMore ? `${names.join(', ')} and others you know` : listOf(names);
  const here = known.length === 1 && !space.knownMore ? 'is here' : 'are here';
  const from = known.filter((k) => !k.friend && k.via).map((k) => `${k.person.name} from ${k.via}`);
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
      <div className="min-w-0">
        <p className={`m-0 font-bold leading-snug ${full ? 'text-[15px]' : 'text-[14px]'}`}>
          {who} {here}
        </p>
        {full && from.length ? (
          <p className="m-0 text-[13px] leading-snug text-muted">You know {listOf(from)}</p>
        ) : null}
      </div>
    </div>
  );
}

const listOf = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
