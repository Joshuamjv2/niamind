import { useId, useState, type ReactNode } from 'react';

type Props = { title: string; defaultOpen?: boolean; hint?: string; className?: string; children: ReactNode };

export function FoldSection({ title, defaultOpen = true, hint, className, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={['mt-6', className].filter(Boolean).join(' ')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center gap-2.5 bg-transparent p-0 text-left"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <h2 className="nm-heading">{title}</h2>
        {hint ? <span className="font-hand text-2xl leading-none text-rust">{hint}</span> : null}
      </button>
      {open ? <div id={id}>{children}</div> : null}
    </section>
  );
}
