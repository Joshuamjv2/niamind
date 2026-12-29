import type { Space } from '@/data/api';

const COLOURS = ['var(--color-mint)', 'var(--color-peach)', 'var(--color-lavender)', 'var(--color-mustard)'];
const TILTS = [-3, 2, -1.5, 3];

/** The same in a few words, for a list. Nothing once it's open. */
export const toOpen = (s: Space) => (s.gathering && s.needs ? `${s.needs} more to open` : '');

/** A space still waiting for people: a card for each one it needs, filled in as they join. No names or faces on them. */
export function ToOpen({ space, className = '' }: { space: Space; className?: string }) {
  const { needs, opensWith = 0 } = space;
  // an older server doesn't say how many
  if (!needs) return <p className={`m-0 font-bold ${className}`}>Opens when a few more join</p>;
  const taken = Math.max(0, opensWith - needs);
  return (
    <div className={className}>
      <div aria-hidden="true" className="flex gap-2">
        {Array.from({ length: opensWith }, (_, i) =>
          i < taken ? (
            <span
              key={i}
              data-card="taken"
              className="grid aspect-[3/4] max-w-[54px] flex-1 place-items-center rounded-[11px] border-[1.5px] border-ink text-ink shadow-[2px_2px_0_var(--color-shadow)]"
              style={{ background: COLOURS[i % 4], transform: `rotate(${TILTS[i % 4]}deg)` }}
            >
              <svg viewBox="0 0 24 24" className="w-[58%]" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="8.5" r="3.6" />
                <path d="M5 19.5c.8-3.6 3.5-5.3 7-5.3s6.2 1.7 7 5.3" strokeLinecap="round" />
              </svg>
            </span>
          ) : (
            <span
              key={i}
              data-card="empty"
              className="aspect-[3/4] max-w-[54px] flex-1 rounded-[11px] border-[1.5px] border-dashed border-ink/50"
            />
          ),
        )}
      </div>
      <p className="m-0 mt-3.5 text-[18px] font-extrabold leading-tight">
        {needs} more {needs === 1 ? 'person' : 'people'} and this space opens
      </p>
    </div>
  );
}
