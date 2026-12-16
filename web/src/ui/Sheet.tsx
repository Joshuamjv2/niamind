import { useEffect, useRef, type ReactNode } from 'react';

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

const heights = { peek: 'max-h-[calc(100dvh-env(safe-area-inset-top)-16px)]', tall: 'h-[80dvh]', full: 'h-[100dvh]' } as const;

/** Bottom sheet on the native <dialog>: focus trap, Escape, and focus return come for free. */
export function Sheet({ open, onClose, title, size = 'peek', children, footer, tone = 'cream', hideTitle = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // The browser fires "close" a moment after we close the dialog ourselves. By then another sheet may have opened
  // (Start a space hands over to Invite friends), so only a close the person made (Escape) may call onClose.
  // The same sheet can also close and reopen at once (one space's preview, then another's): the late "close" from
  // our own closing must not shut the new one, so we remember that we closed it and ignore that echo.
  const openRef = useRef(open);
  openRef.current = open;
  const closedByUs = useRef(false);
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
    <dialog
      ref={ref}
      aria-label={title}
      onClose={() => {
        if (closedByUs.current) {
          closedByUs.current = false;
          return;
        }
        if (openRef.current) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={['m-0 mt-auto w-full max-w-none rounded-t-[26px] border-2 border-b-0 border-ink md:my-auto md:rounded-[26px] md:border-b-2 p-0 ' + (tone === 'ink' ? 'bg-ink text-cream' : 'bg-cream') + ' backdrop:bg-ink/40 open:flex open:flex-col', heights[size]].join(' ')}
      style={{ marginInline: 'auto', maxWidth: 560, animation: 'nm-rise .2s ease-out' }}
    >
      <div className="flex items-center justify-between px-5 pb-1 pt-4">
        <h2 className={hideTitle ? 'sr-only' : 'm-0 font-display text-[22px] font-bold tracking-tight'}>{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-full">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className={['nm-scroll min-h-0 flex-1 overflow-y-auto px-5', footer ? 'pb-3' : 'pb-[max(24px,env(safe-area-inset-bottom))]'].join(' ')}>{open ? children : null}</div>
      {open && footer ? <div className="flex-none border-t-2 border-ink bg-paper px-4 pb-5 pt-2.5">{footer}</div> : null}
    </dialog>
  );
}
