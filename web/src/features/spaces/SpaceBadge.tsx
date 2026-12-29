import type { Space } from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { textOn } from '@/ui/contrast';

type Props = { space: Pick<Space, 'initial' | 'colour' | 'picture'>; size?: number; className?: string };

/** The small drawing for a space nobody has picked a picture for (pages/router.py draws the same). */
const Cup = () => (
  <svg
    viewBox="0 0 48 48"
    className="size-[62%]"
    fill="none"
    stroke="#1B2240"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M10 20h22v9a8 8 0 0 1-8 8h-6a8 8 0 0 1-8-8z" fill="#CBEAE4" />
    <path d="M32 23h3a4.5 4.5 0 0 1 0 9h-4" />
    <path d="M18 14c-2.5-3 2.5-4 0-7M25 14c-2.5-3 2.5-4 0-7" stroke="#C2410C" />
  </svg>
);

/** How a space shows itself in lists: its photo, its emoji or letter on its colour, or our small drawing. */
export function SpaceBadge({ space, size = 44, className = '' }: Props) {
  if (space.picture) {
    return (
      <span
        aria-hidden="true"
        className={['block flex-none overflow-hidden rounded-xl border-[1.5px] border-ink', className].join(' ')}
        style={{ width: size, height: size }}
      >
        <Photo media={space.picture} ratio="1 / 1" frameless rounded="rounded-none" sizes={`${size * 2}px`} />
      </span>
    );
  }
  const ours = !space.initial;
  const emoji = !/[\p{L}\p{N}]/u.test(space.initial);
  return (
    <span
      aria-hidden="true"
      className={[
        'grid flex-none place-items-center rounded-xl border-[1.5px] border-ink font-display font-bold leading-none',
        className,
      ].join(' ')}
      style={{
        width: size,
        height: size,
        background: ours ? '#F3E6CF' : space.colour,
        color: textOn(space.colour).ink,
        fontSize: emoji ? size * 0.52 : size * 0.46,
      }}
    >
      {ours ? <Cup /> : space.initial}
    </span>
  );
}
