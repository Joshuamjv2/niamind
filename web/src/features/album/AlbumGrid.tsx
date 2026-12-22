import type { AlbumPhoto } from '@/data/api/album';
import { Photo } from '@/features/media/Photo';
import { PinIcon } from '@/app/shell/icons';
import { Dot, useLongPress } from '@/ui';
import { dayLabel } from './dates';

const LockIcon = ({ size = 12 }: { size?: number }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
  >
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** A small fanned stack of up to three photos: how a collection looks on the shelf. */
export function Stack({ photos }: { photos: AlbumPhoto[] }) {
  const tilt = [-7, 5, -2];
  const top = photos.slice(0, 3).reverse();
  return (
    <span className="relative block h-[88px] w-[96px]" aria-hidden="true">
      {top.length === 0 ? (
        <span className="absolute inset-x-2 inset-y-1.5 grid place-items-center rounded-xl border-2 border-dashed border-line text-2xl text-muted">
          +
        </span>
      ) : null}
      {top.map((p, i) => (
        <span
          key={p.id}
          className="absolute left-3.5 top-1 block size-[66px] rounded-lg bg-paper p-1 shadow-[0_3px_8px_rgba(27,34,64,.18)]"
          style={{ transform: `rotate(${tilt[3 - top.length + i]}deg)`, top: 4 + i * 2 }}
        >
          <Photo media={p.photo} ratio="1 / 1" sizes="66px" alt="" frameless rounded="rounded-md" />
        </span>
      ))}
    </span>
  );
}

type PhotoHandlers = {
  mine: boolean;
  fresh: string[];
  onOpen: (p: AlbumPhoto) => void;
  onHold?: (p: AlbumPhoto) => void;
  onMenu?: (p: AlbumPhoto) => void;
};

/** A titled grid of photos: the pinned row, or one month. A month's title stays put while you scroll. */
export function PhotoSection({
  title,
  photos,
  sticky = false,
  ...h
}: { title: string; photos: AlbumPhoto[]; sticky?: boolean } & PhotoHandlers) {
  return (
    <section aria-label={title} className="mt-3">
      {sticky ? (
        <h2 className="sticky top-0 z-[2] m-0 -mx-1 flex items-baseline justify-between bg-cream/95 px-1 py-2 backdrop-blur">
          <span className="font-display text-lg font-extrabold">{title}</span>
          <span className="text-[13px] font-bold text-muted">
            {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
          </span>
        </h2>
      ) : (
        <h2 className="m-0 py-2 font-display text-lg font-extrabold">{title}</h2>
      )}
      <ul className="m-0 grid list-none grid-cols-3 gap-1 p-0 md:grid-cols-4">
        {photos.map((p) => (
          <GridPhoto
            key={p.id}
            p={p}
            mine={h.mine}
            fresh={h.fresh.includes(p.id)}
            onOpen={() => h.onOpen(p)}
            onHold={h.onHold ? () => h.onHold!(p) : undefined}
            onMenu={h.onMenu ? () => h.onMenu!(p) : undefined}
          />
        ))}
      </ul>
    </section>
  );
}

/** Photos on their way in: the picture faded, with how far along it is. */
export function PendingPhotos({ pending }: { pending: { key: string; url: string; percent: number }[] }) {
  if (!pending.length) return null;
  return (
    <div className="mt-4 grid grid-cols-3 gap-1 md:grid-cols-4">
      {pending.map((p) => (
        <div
          key={p.key}
          className="relative aspect-square overflow-hidden rounded-lg bg-sand"
          role="status"
          aria-label="Adding a photo"
        >
          <img src={p.url} alt="" className="size-full object-cover opacity-50" />
          <span className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-paper/80">
            <span className="block h-full bg-teal transition-[width]" style={{ width: `${p.percent}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** One square in the grid. Tap to open; press and hold, or its ⋮ (your own), for quick options.
 *  The ⋮ shows on hover with a mouse, and always on a phone. */
function GridPhoto({
  p,
  mine,
  fresh,
  onOpen,
  onHold,
  onMenu,
}: {
  p: AlbumPhoto;
  mine: boolean;
  fresh: boolean;
  onOpen: () => void;
  onHold?: () => void;
  onMenu?: () => void;
}) {
  const hold = useLongPress(onHold ?? (() => {}));
  return (
    <li className={`group relative ${fresh ? 'nm-pop' : ''}`}>
      <button
        type="button"
        onClick={onOpen}
        {...(onHold ? hold : {})}
        aria-label={`Photo from ${dayLabel(p.takenOn)}${p.words ? `: ${p.words}` : ''}${p.private ? ', just for you' : ''}`}
        className="relative block w-full"
      >
        <Photo
          media={p.photo}
          ratio="1 / 1"
          sizes="(min-width: 768px) 180px, 33vw"
          alt=""
          frameless
          rounded="rounded-lg"
        />
        {p.private ? (
          <span
            aria-hidden="true"
            className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink/75 text-paper"
          >
            <LockIcon />
          </span>
        ) : null}
        {p.words ? (
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 left-1.5 rounded-full bg-ink/75 px-2 text-xs font-extrabold text-paper"
          >
            “…”
          </span>
        ) : null}
        {p.newHearts ? (
          <span className="absolute right-1.5 top-1.5">
            <Dot label="New hearts" />
          </span>
        ) : null}
        {p.pinned && !p.newHearts ? (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-paper/90 text-rust"
          >
            <PinIcon size={12} />
          </span>
        ) : null}
        {!mine && p.hearted ? (
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-paper/90 text-[13px] text-rust"
          >
            ♥
          </span>
        ) : null}
      </button>
      {onMenu ? (
        <button
          type="button"
          onClick={onMenu}
          aria-label={`More for the photo from ${dayLabel(p.takenOn)}`}
          className="absolute bottom-0 right-0 grid size-11 place-items-end p-1.5 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100"
        >
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-ink/75 text-paper">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="5" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="12" cy="19" r="2" />
            </svg>
          </span>
        </button>
      ) : null}
    </li>
  );
}
