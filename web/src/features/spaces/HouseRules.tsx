import type { Rule } from '@/data/api';

/** A space's house rules, numbered, each with its short explanation if it has one. */
export function HouseRules({
  rules,
  title = 'House rules',
  className = '',
}: {
  rules: Rule[];
  title?: string;
  className?: string;
}) {
  if (!rules.length) return null;
  return (
    <section
      aria-label={title}
      className={['rounded-[20px] border-[1.5px] border-ink bg-paper p-4', className].join(' ')}
    >
      <h3 className="nm-heading">{title}</h3>
      <ol className="m-0 mt-3 flex list-none flex-col gap-3 p-0">
        {rules.map((r, i) => (
          <li key={`${i}-${r.title}`} className="flex gap-3">
            <span
              aria-hidden="true"
              className="grid size-7 flex-none place-items-center rounded-full bg-ink text-[13px] font-bold text-paper"
            >
              {i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="m-0 text-[16px] font-bold leading-snug">{r.title}</p>
              {r.detail ? <p className="m-0 mt-0.5 text-[14px] leading-snug text-muted">{r.detail}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
