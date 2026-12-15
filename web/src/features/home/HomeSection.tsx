import { useId, type ReactNode } from 'react';

type Props = { label: string; marker: ReactNode; open: boolean; onToggle: () => void; badge?: string | number; /** something new happened inside */ dot?: boolean; children: ReactNode };

/** A Home section you can minimise: a mark, its name, a small count when folded, and a chevron. */
export function HomeSection({ label, marker, open, onToggle, badge, dot, children }: Props) {
  const id = useId();
  return (
    <section aria-label={label}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className="flex min-h-12 w-full items-center gap-2.5 bg-transparent p-0 text-left text-ink">
        {marker}
        <span className="font-display text-[19px] font-bold tracking-tight first-letter:uppercase">{label}</span>
        {dot ? <span role="img" aria-label="New activity" className="size-2.5 flex-none rounded-full bg-rust" /> : null}
        <span className="flex-1" />
        {!open && badge ? <span className="rounded-full border-[1.5px] border-ink bg-mustard px-2.5 py-0.5 text-[13px] font-bold">{badge}</span> : null}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open ? <div id={id} className="nm-pop">{children}</div> : null}
    </section>
  );
}

export const Marker = ({ colour }: { colour: string }) => <span aria-hidden="true" className="size-3.5 flex-none rounded-full border-[1.5px] border-ink" style={{ background: colour }} />;
