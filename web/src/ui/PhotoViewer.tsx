import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type ViewerPhoto = {
  key: string;
  src: string;
  /** "url 320w, url 800w" so the browser picks a sharp copy for this screen */
  srcSet?: string;
  /** the same copies as AVIF (smaller), for browsers that show it */
  avifSet?: string;
  alt: string;
  /** a drawn picture (someone's face) instead of a photo file: shown large in its place */
  node?: ReactNode;
  /** a button on the drawn picture, at its lower right */
  corner?: (close: () => void) => ReactNode;
};

type Props = {
  photos: ViewerPhoto[];
  /** which one is open; null: closed */
  index: number | null;
  onIndex: (i: number | null) => void;
  /** extra buttons for the open photo (Remove, say), shown in the bottom bar */
  actions?: (photo: ViewerPhoto, i: number) => ReactNode;
  /** a line above the photo (its date, say), beside the count */
  title?: (photo: ViewerPhoto, i: number) => ReactNode;
  /** replaces the bottom bar (the description and actions) with your own */
  footer?: (photo: ViewerPhoto, i: number) => ReactNode;
};

/**
 * A photo, the whole of it, over the whole screen. Swipe or use the arrows to move between photos;
 * Escape, the close button or a tap on the dark around it closes. A native modal dialog, so the
 * keyboard stays inside it and screen readers know where they are.
 */
export function PhotoViewer({ photos, index, onIndex, actions, title, footer }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(0);
  const open = index !== null && index >= 0 && index < photos.length;
  const i = open ? index : 0;
  const photo = photos[i];
  const many = photos.length > 1;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      try {
        d.showModal();
      } catch {
        d.setAttribute('open', ''); // very old browsers: still shown
      }
      document.documentElement.style.overflow = 'hidden';
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  useEffect(() => {
    if (open) return;
    document.documentElement.style.overflow = '';
    if (opener.current instanceof HTMLElement) opener.current.focus(); // back to the photo that was opened
    opener.current = null;
  }, [open]);

  const go = (step: number) => {
    if (!many) return;
    onIndex((i + step + photos.length) % photos.length);
  };

  // the index can outlive the photo (it was removed): close
  useEffect(() => {
    if (index !== null && index >= photos.length) onIndex(photos.length ? photos.length - 1 : null);
  }, [index, photos.length, onIndex]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <dialog
      ref={ref}
      aria-label={photo ? `Photo ${i + 1} of ${photos.length}` : 'Photo'}
      className="nm-viewer m-0 h-dvh max-h-none w-screen max-w-none bg-[#0B0E1A] p-0 text-white backdrop:bg-black/90"
      onCancel={(e) => {
        // a sheet opened over the photo closes on its own Escape; React passes that event up to here too
        if (e.target !== e.currentTarget) return;
        e.preventDefault(); // Escape: close through React, so focus goes back where it was
        onIndex(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
    >
      {open && photo ? (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
            <div className="min-w-0" aria-live="polite">
              {title ? <p className="m-0 truncate text-[15px] font-bold text-white">{title(photo, i)}</p> : null}
              <p
                className={
                  title ? 'm-0 text-[13px] font-bold text-white/70' : 'm-0 text-[15px] font-bold text-white/85'
                }
              >
                {many ? `${i + 1} of ${photos.length}` : ''}
              </p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => onIndex(null)}
              aria-label="Close"
              className="grid size-11 place-items-center rounded-full bg-white/15 text-[22px] leading-none text-white"
            >
              ×
            </button>
          </div>
          <div
            className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center overflow-hidden px-2"
            onClick={(e) => {
              if (e.target === e.currentTarget) onIndex(null); // the dark around the photo
            }}
            onPointerDown={(e) => {
              start.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              if (start.current && many) setDrag(e.clientX - start.current.x);
            }}
            onPointerUp={(e) => {
              const s = start.current;
              start.current = null;
              setDrag(0);
              if (!s) return;
              const dx = e.clientX - s.x;
              const dy = e.clientY - s.y;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
              else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onIndex(null); // swipe down to close
            }}
            onPointerCancel={() => {
              start.current = null;
              setDrag(0);
            }}
          >
            {photo.node ? (
              <div key={photo.key} className="relative aspect-square w-[min(80vw,70vh,560px)]">
                <div
                  role="img"
                  aria-label={photo.alt}
                  className="grid size-full select-none place-items-center [&>svg]:size-full"
                >
                  {photo.node}
                </div>
                {photo.corner ? (
                  <div className="absolute bottom-[calc(14.6%-28px)] right-[calc(14.6%-28px)]">
                    {photo.corner(() => onIndex(null))}
                  </div>
                ) : null}
              </div>
            ) : (
              <picture key={photo.key} className="contents">
                {photo.avifSet ? <source type="image/avif" srcSet={photo.avifSet} sizes="100vw" /> : null}
                <img
                  src={photo.src}
                  {...(photo.srcSet ? { srcSet: photo.srcSet, sizes: '100vw' } : {})}
                  alt={photo.alt}
                  draggable={false}
                  className="max-h-full max-w-full select-none object-contain"
                  style={{ transform: drag ? `translateX(${drag}px)` : undefined }}
                />
              </picture>
            )}
            {many ? (
              <>
                <button
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous photo"
                  className="absolute left-2 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-2xl text-white sm:grid"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next photo"
                  className="absolute right-2 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-2xl text-white sm:grid"
                >
                  ›
                </button>
              </>
            ) : null}
          </div>
          {footer ? (
            <div className="px-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer(photo, i)}</div>
          ) : (
            <div className="flex min-h-14 items-center justify-center gap-3 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {photo.alt && !photo.alt.startsWith('Photo ') ? (
                <p className="m-0 max-w-xl flex-1 text-center text-[15px] text-white/85">{photo.alt}</p>
              ) : null}
              {actions ? actions(photo, i) : null}
            </div>
          )}
        </div>
      ) : null}
    </dialog>,
    document.body,
  );
}

/** A server photo's copies as src, srcSet (and avifSet, when every copy has one) for the viewer. */
export function viewerSource(variants: { url: string; width: number; avif?: string | null }[]): {
  src: string;
  srcSet: string;
  avifSet?: string;
} {
  const sorted = [...variants].sort((a, b) => a.width - b.width);
  const out = {
    src: sorted[sorted.length - 1]?.url ?? '',
    srcSet: sorted.map((v) => `${v.url} ${v.width}w`).join(', '),
  };
  return sorted.length && sorted.every((v) => v.avif)
    ? { ...out, avifSet: sorted.map((v) => `${v.avif} ${v.width}w`).join(', ') }
    : out;
}
