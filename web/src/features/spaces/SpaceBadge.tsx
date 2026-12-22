import type { Space } from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { textOn } from '@/ui/contrast';

type Props = { space: Pick<Space, 'title' | 'initial' | 'colour' | 'cover'>; size?: number; className?: string };

/** How a space shows itself: its cover photo, or its emoji or letter on its colour. */
export function SpaceBadge({ space, size = 44, className = '' }: Props) {
  if (space.cover) {
    return (
      <span
        aria-hidden="true"
        className={['block flex-none overflow-hidden rounded-xl border-[1.5px] border-ink', className].join(' ')}
        style={{ width: size, height: size }}
      >
        <Photo media={space.cover} ratio="1 / 1" frameless rounded="rounded-none" sizes={`${size * 2}px`} />
      </span>
    );
  }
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
        background: space.colour,
        color: textOn(space.colour).ink,
        fontSize: emoji ? size * 0.52 : size * 0.46,
      }}
    >
      {space.initial}
    </span>
  );
}
