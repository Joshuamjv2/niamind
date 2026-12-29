import type { ReactNode } from 'react';

export type TabItem<K extends string> = {
  k: K;
  label: ReactNode;
  /** a name for screen readers when the label alone isn't enough ("Reading club, new posts") */
  name?: string;
  /** a small dot: something new here (rust), or something on right now (teal) */
  dot?: boolean | 'live';
};

/**
 * Quiet tabs: plain words, the one you're on in ink with a short orange mark under it (no line across the row,
 * so a button at the end sits cleanly on its own). One look for
 * every place that switches between sections (the journal, your profile, a room, your spaces). The row
 * slides sideways when it's long; `end` stays pinned on the right, with the row fading under it.
 */
export function Tabs<K extends string>({
  label,
  items,
  value,
  onChange,
  end,
  className = '',
}: {
  label: string;
  items: TabItem<K>[];
  value: K | undefined;
  onChange: (k: K) => void;
  end?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <nav aria-label={label} className={`nm-scroll flex gap-5 overflow-x-auto ${end ? 'pr-24' : ''}`}>
        {items.map((t) => {
          const on = t.k === value;
          return (
            <button
              key={t.k}
              type="button"
              aria-pressed={on}
              aria-label={t.name}
              onClick={() => onChange(t.k)}
              className={`flex min-h-11 flex-none items-center gap-1.5 whitespace-nowrap border-b-[3px] bg-transparent px-0 text-[15px] font-bold ${on ? 'border-rust text-ink' : 'border-transparent text-muted'}`}
            >
              {t.label}
              {t.dot && !on ? (
                <span
                  aria-hidden="true"
                  className={`size-2 flex-none rounded-full ${t.dot === 'live' ? 'bg-teal' : 'bg-rust'}`}
                />
              ) : null}
            </button>
          );
        })}
      </nav>
      {end ? (
        <div className="absolute inset-y-0 right-0 flex items-center">
          <span aria-hidden="true" className="h-full w-8 bg-gradient-to-r from-transparent to-cream" />
          <div className="flex h-full items-center bg-cream pl-1">{end}</div>
        </div>
      ) : null}
    </div>
  );
}
