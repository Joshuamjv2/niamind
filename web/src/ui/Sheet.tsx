import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** peek = content height, tall = 80% (space picker), full = the whole screen */
  size?: 'peek' | 'tall' | 'full';
  children: ReactNode;
  /** stays put under the scrolling body (a comment box, say) */
  footer?: ReactNode;
  /** ink: the dark take-over used for joining a room */
  tone?: 'cream' | 'ink';
  /** the title still names the dialog for screen readers, but is not shown (the content has its own heading) */
  hideTitle?: boolean;
};

const heights = {
  peek: 'max-h-[calc(100dvh-env(safe-area-inset-top)-16px)]',
  tall: 'h-[80dvh]',
  full: 'h-dvh',
} as const;

/**
 * The height you can actually see. On older iPhones (an iPhone 8, say) the browser's toolbar covers the bottom of
 * the page, and "the bottom of the screen" in CSS sits under it, so a sheet pinned there was cut off. The visual
 * viewport is what's really on screen; the sheet is pinned to the bottom of that and never taller than it.
 * When the keyboard opens, iPhones also slide that visible part down the page (`offsetTop`): the sheet has to go
 * with it, or it ends up above the top of the screen.
 */
function useVisible(on: boolean) {
  const [seen, setSeen] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const update = () => {
      const now = { height: Math.round(vv.height), top: Math.max(0, Math.round(vv.offsetTop)) };
      setSeen((was) => (was?.height === now.height && was.top === now.top ? was : now));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [on]);
  return seen;
}

/** Bottom sheet on the native <dialog>: focus trap, Escape, and focus return come for free. */
export function Sheet({
  open,
  onClose,
  title,
  size = 'peek',
  children,
  footer,
  tone = 'cream',
  hideTitle = false,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // The browser fires "close" a moment after we close the dialog ourselves. By then another sheet may have opened
  // (Start a space hands over to Invite friends), so only a close the person made (Escape) may call onClose.
  // The same sheet can also close and reopen at once (one space's preview, then another's): the late "close" from
  // our own closing must not shut the new one, so we remember that we closed it and ignore that echo.
  const openRef = useRef(open);
  openRef.current = open;
  const closedByUs = useRef(false);
  const seen = useVisible(open);
  const visible = seen?.height;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) {
      closedByUs.current = true;
      d.close();
    }
  }, [open]);

  return (
    // The dialog is a see-through frame exactly the size of what's on screen, from the top down. iPhones place
    // "bottom: 0" behind their toolbar in this layer, so the sheet never relies on it: it sits at the frame's
    // foot, and the frame's height is the visible height. Tapping the frame outside the sheet closes it.
    <dialog
      ref={ref}
      aria-label={title}
      onClose={(e) => {
        if (e.target !== ref.current) return; // a sheet opened from inside this one closed: this one stays
        if (closedByUs.current) {
          closedByUs.current = false;
          return;
        }
        if (openRef.current) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="fixed inset-x-0 top-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-ink/40 open:flex open:flex-col open:justify-end md:open:justify-center"
      style={seen ? { height: seen.height, top: seen.top } : undefined}
    >
      <div
        className={[
          'mx-auto flex w-full max-w-[560px] flex-col rounded-t-[26px] border-2 border-b-0 border-ink md:rounded-[26px] md:border-b-2 ' +
            (tone === 'ink' ? 'bg-ink text-cream' : 'bg-cream'),
          heights[size],
        ].join(' ')}
        style={{
          animation: 'nm-rise .2s ease-out',
          ...(visible
            ? size === 'peek'
              ? { maxHeight: visible - 16 }
              : size === 'full'
                ? { height: visible }
                : { height: Math.min(visible - 16, Math.round(visible * 0.8)) }
            : {}),
        }}
      >
        <div className="flex flex-none items-center justify-between px-5 pb-1 pt-4">
          <h2 className={hideTitle ? 'sr-only' : 'm-0 font-display text-[22px] font-bold tracking-tight'}>{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-11 place-items-center rounded-full"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div
          className={[
            'nm-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5',
            footer ? 'pb-3' : 'pb-[max(24px,env(safe-area-inset-bottom))]',
          ].join(' ')}
        >
          {open ? children : null}
        </div>
        {open && footer ? (
          <div className="flex-none border-t-2 border-ink bg-paper px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-2.5">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
