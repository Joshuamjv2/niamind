import { useState, type CSSProperties } from 'react';
import type { Media } from '@/data/api/dto';

type Props = {
  media: Pick<Media, 'variants' | 'width' | 'height' | 'placeholder' | 'alt_text'>;
  /** Hint to the browser about how wide the picture is shown, e.g. "(min-width: 480px) 480px, 100vw". Default: full width. */
  sizes?: string;
  /** Overrides the photo's own description. An empty string marks it as decoration. */
  alt?: string;
  /** Load straight away (the first photo on a screen). Others load as they scroll near. */
  eager?: boolean;
  className?: string;
  rounded?: string;
  /** Crop to this shape (CSS aspect-ratio, e.g. "1 / 1") instead of the photo's own. */
  ratio?: string;
  /** Leave out the ink outline. */
  frameless?: boolean;
};

/**
 * One photo, shown the kind way:
 * - the browser picks the smallest copy that is sharp enough (srcset), which saves mobile data;
 * - AVIF first (about a quarter smaller), WebP for browsers that can't show it;
 * - the space is reserved from the real width and height, so nothing jumps while it loads;
 * - a soft colour (the photo's average) fills the space first, then the picture fades in;
 * - below the fold it loads lazily.
 */
export function Photo({
  media,
  sizes = '100vw',
  alt,
  eager = false,
  className,
  rounded = 'rounded-2xl',
  ratio,
  frameless = false,
}: Props) {
  const [loaded, setLoaded] = useState(false);
  const variants = [...media.variants].sort((a, b) => a.width - b.width);
  if (!variants.length) return null;
  const biggest = variants[variants.length - 1]!;
  // a middle size as the fallback for browsers that ignore srcset
  const fallback = variants.find((v) => v.width >= 800) ?? biggest;
  const w = media.width ?? biggest.width;
  const h = media.height ?? biggest.height;
  const frame: CSSProperties = { aspectRatio: ratio ?? `${w} / ${h}`, backgroundColor: media.placeholder ?? '#e8dfce' };

  const avif = variants.every((v) => v.avif) ? variants.map((v) => `${v.avif} ${v.width}w`).join(', ') : null;

  return (
    <div
      className={['overflow-hidden', frameless ? '' : 'border-[1.5px] border-ink', rounded, className]
        .filter(Boolean)
        .join(' ')}
      style={frame}
    >
      <picture className="block h-full">
        {avif ? <source type="image/avif" srcSet={avif} sizes={sizes} /> : null}
        <img
          src={fallback.url}
          srcSet={variants.map((v) => `${v.url} ${v.width}w`).join(', ')}
          sizes={sizes}
          width={w}
          height={h}
          alt={alt ?? media.alt_text ?? ''}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          className="block h-full w-full object-cover"
          style={{ opacity: loaded ? 1 : 0, transition: 'opacity .25s' }}
        />
      </picture>
    </div>
  );
}
