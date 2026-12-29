import type { ReactNode } from 'react';

const line = { stroke: 'var(--color-ink)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const c = (name: string) => `var(--color-${name})`;

/** Small drawings in the app's own colours, so they follow the night theme too. */
const ART = {
  post: (
    <>
      <rect x="38" y="20" width="78" height="66" rx="13" transform="rotate(-6 77 53)" fill={c('lavender')} />
      <rect x="46" y="22" width="82" height="66" rx="13" fill={c('paper')} />
      <path d="M60 42h42M60 55h30" fill="none" />
      <path d="M104 82l30-34 9 8-30 34-12 4z" fill={c('mustard')} />
      <path d="M127 56l9 8" fill="none" />
    </>
  ),
  album: (
    <>
      <rect x="34" y="26" width="62" height="66" rx="7" transform="rotate(-9 65 59)" fill={c('peach')} />
      <g transform="rotate(5 95 56)">
        <rect x="60" y="18" width="70" height="76" rx="7" fill={c('paper')} />
        <rect x="68" y="26" width="54" height="46" rx="3" fill={c('mint')} />
        <circle cx="106" cy="39" r="5.5" fill={c('mustard')} />
        <path d="M68 66l16-17 13 13 7-7 18 16" fill="none" />
      </g>
    </>
  ),
  kept: (
    <>
      <path d="M50 20h48a8 8 0 0 1 8 8v66L74 74 42 94V28a8 8 0 0 1 8-8z" fill={c('mustard')} />
      <path d="M74 36l3.7 7.5 8.3 1.2-6 5.8 1.4 8.2-7.4-3.9-7.4 3.9 1.4-8.2-6-5.8 8.3-1.2z" fill={c('paper')} />
      <path d="M122 34v12M116 40h12M128 66v8M124 70h8" fill="none" style={{ stroke: c('rust') }} />
    </>
  ),
  friends: (
    <>
      <path d="M22 92c1-20 11-30 26-30s25 10 26 30z" fill={c('mint')} />
      <circle cx="48" cy="44" r="15" fill="#D9A06F" />
      <path d="M33 42c1-15 29-15 30 0-9-6-21-6-30 0z" fill="#1B2240" />
      <path d="M86 92c1-20 11-30 26-30s25 10 26 30z" fill={c('paper')} strokeDasharray="6 6" />
      <circle cx="112" cy="44" r="15" fill={c('paper')} strokeDasharray="6 6" />
      <path d="M112 38v12M106 44h12" fill="none" style={{ stroke: c('rust') }} />
    </>
  ),
  letter: (
    <>
      <rect x="54" y="14" width="56" height="50" rx="5" fill={c('paper')} />
      <path d="M64 28h34M64 39h24" fill="none" />
      <path d="M34 46l48 32 48-32v40a7 7 0 0 1-7 7H41a7 7 0 0 1-7-7z" fill={c('peach')} />
      <path d="M35 90l34-21M129 90L95 69" fill="none" />
      <circle cx="82" cy="78" r="8" fill={c('rust')} />
    </>
  ),
  table: (
    <>
      <path d="M32 36v30h20M32 66v26M52 66v26" fill="none" />
      <rect x="27" y="30" width="10" height="34" rx="5" fill={c('mint')} />
      <rect x="29" y="60" width="26" height="9" rx="4.5" fill={c('mint')} />
      <path d="M132 36v30h-20M132 66v26M112 66v26" fill="none" strokeDasharray="6 6" />
      <rect x="127" y="30" width="10" height="34" rx="5" fill={c('paper')} strokeDasharray="6 6" />
      <rect x="109" y="60" width="26" height="9" rx="4.5" fill={c('paper')} strokeDasharray="6 6" />
      <path d="M82 58v34M70 92h24" fill="none" />
      <rect x="60" y="50" width="44" height="9" rx="4.5" fill={c('mustard')} />
      <path d="M75 38h12v7a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM87 40h3a3 3 0 0 1 0 6h-3" fill={c('paper')} />
      <path d="M79 32c-3-4 3-6 0-10M85 32c-3-4 3-6 0-10" fill="none" style={{ stroke: c('rust') }} />
    </>
  ),
  door: (
    <>
      <path d="M38 94h88" fill="none" />
      <rect x="58" y="14" width="48" height="80" rx="6" fill={c('mustard')} />
      <rect x="66" y="22" width="32" height="28" rx="4" fill={c('paper')} />
      <path d="M66 62h32v22H66z" fill="none" />
      <circle cx="98" cy="56" r="3" fill={c('ink')} />
      <path d="M118 42l12-8M120 54h14M118 66l12 8" fill="none" style={{ stroke: c('rust') }} />
    </>
  ),
  todo: (
    <>
      <rect x="48" y="18" width="66" height="76" rx="9" fill={c('paper')} />
      <path d="M66 12v12M81 12v12M96 12v12" fill="none" />
      <rect x="58" y="36" width="13" height="13" rx="4" fill={c('mint')} />
      <path d="M61 42l3 3 6-7" fill="none" />
      <path d="M79 43h24M79 61h18M79 79h22" fill="none" strokeDasharray="1 7" />
      <rect x="58" y="54" width="13" height="13" rx="4" fill={c('paper')} />
      <rect x="58" y="72" width="13" height="13" rx="4" fill={c('paper')} />
      <path d="M126 30v12M120 36h12" fill="none" style={{ stroke: c('rust') }} />
    </>
  ),
  quiet: (
    <>
      <path d="M40 90h84" fill="none" />
      <path d="M52 46h54v22a20 20 0 0 1-20 20H72a20 20 0 0 1-20-20z" fill={c('mint')} />
      <path d="M106 52h7a9 9 0 0 1 0 18h-8" fill="none" />
      <path d="M52 56h54" fill="none" />
      <path d="M70 36c-5-6 5-9 0-16M88 36c-5-6 5-9 0-16" fill="none" style={{ stroke: c('rust') }} />
      <path d="M130 24a10 10 0 1 0 8 15 9 9 0 0 1-8-15z" fill={c('mustard')} />
    </>
  ),
  search: (
    <>
      <circle cx="74" cy="48" r="28" fill={c('mint')} />
      <path d="M58 44a17 17 0 0 1 12-12" fill="none" />
      <path d="M95 69l24 23" fill="none" strokeWidth="9" />
      <path d="M95 69l24 23" fill="none" style={{ stroke: c('mustard') }} strokeWidth="4" />
    </>
  ),
};

/** A page with nothing on it yet: a small drawing, one line, and the way to put something there. */
export function EmptyPage({
  art,
  line: words,
  children,
}: {
  art: keyof typeof ART;
  line: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-3 pb-4 pt-5 text-center">
      <svg aria-hidden="true" viewBox="14 8 136 94" width="148" className="mx-auto block" {...line}>
        {ART[art]}
      </svg>
      <p className="m-0 mt-3 text-balance font-hand text-[28px] font-semibold leading-[1.1] [overflow-wrap:anywhere]">
        {words}
      </p>
      {children ? <div className="mt-4 flex justify-center">{children}</div> : null}
    </div>
  );
}

/** The same, but in a row, for a spot in the middle of a page. */
export function EmptyRow({
  art,
  line: words,
  children,
}: {
  art: keyof typeof ART;
  line: string;
  children?: ReactNode;
}) {
  return (
    <div className="mt-2 flex items-center gap-3">
      <svg aria-hidden="true" viewBox="14 8 136 94" width="104" className="block flex-none" {...line}>
        {ART[art]}
      </svg>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-balance font-hand text-[25px] font-semibold leading-[1.05]">{words}</p>
        {children ? <div className="mt-2.5">{children}</div> : null}
      </div>
    </div>
  );
}

const pill =
  'inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink px-5 text-[15px] font-bold no-underline';
/** the look of its button when it's a link */
export const emptyLink = `${pill} bg-teal text-white shadow-[2px_2px_0_var(--color-shadow)]`;
export const emptyLinkQuiet = `${pill} bg-paper text-ink`;
