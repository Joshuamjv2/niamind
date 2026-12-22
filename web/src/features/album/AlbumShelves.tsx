import type { AlbumPhoto } from '@/data/api/album';
import { PinIcon } from '@/app/shell/icons';
import { Stack } from './AlbumGrid';

export type Shelf = { id: string; name: string; photos: AlbumPhoto[]; pinned?: boolean };

/** The collections shelf: All photos, your collections (pinned ones first), and Shared. */
export function Shelves({
  shelves,
  filter,
  onPick,
}: {
  shelves: Shelf[];
  filter: string;
  onPick: (s: Shelf, on: boolean) => void;
}) {
  return (
    <ul className="m-0 -mx-1 mt-1 flex list-none gap-3 overflow-x-auto px-1 pb-2 pt-1">
      {shelves.map((c) => {
        const on = filter === c.id;
        return (
          <li key={c.id} className="flex-none">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(c, on)}
              className="block w-[96px] text-left text-ink"
            >
              <span className="relative block">
                <Stack photos={c.photos} />
                {'pinned' in c && c.pinned ? (
                  <span
                    aria-label="Pinned"
                    className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper text-rust"
                  >
                    <PinIcon size={12} />
                  </span>
                ) : null}
              </span>
              <span
                className={`mt-1 line-clamp-2 block text-sm font-extrabold leading-tight ${on ? 'underline decoration-mustard decoration-[3px] underline-offset-4' : ''}`}
              >
                {c.name}
              </span>
              <span className="block text-xs font-bold text-muted">
                {c.photos.length} {c.photos.length === 1 ? 'photo' : 'photos'}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
