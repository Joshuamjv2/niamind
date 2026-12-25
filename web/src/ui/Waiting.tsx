import type { ReactNode } from 'react';

const bar = 'block rounded-full bg-ink/10';
const box = 'rounded-[20px] border-[1.5px] border-ink/15 bg-paper';
const Face = ({ size = 38 }: { size?: number }) => (
  <span className="block flex-none rounded-full bg-ink/10" style={{ width: size, height: size }} />
);
const Two = ({ a = '46%', b = '68%' }: { a?: string; b?: string }) => (
  <span className="min-w-0 flex-1">
    <span className={`${bar} h-3`} style={{ width: a }} />
    <span className={`${bar} mt-2 h-2.5 opacity-70`} style={{ width: b }} />
  </span>
);
const Post = ({ k = 0 }: { k?: number }) => (
  <span className={`${box} block p-4`}>
    <span className="flex items-center gap-3">
      <Face size={40} />
      <Two a="34%" b="22%" />
    </span>
    {(k % 2 ? ['92%', '58%'] : ['88%', '96%', '40%']).map((w, i) => (
      <span key={i} className={`${bar} h-3 ${i ? 'mt-2.5' : 'mt-4'}`} style={{ width: w }} />
    ))}
  </span>
);
const times = (n: number, of: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => of(i));

/** What's on its way, in its own shape. */
const SHAPES = {
  /** the feed, someone's posts, one post */
  posts: (n = 2) => (
    <span className="flex flex-col gap-4">
      {times(n, (i) => (
        <Post key={i} k={i} />
      ))}
    </span>
  ),
  /** people, spaces or rooms in one card */
  rows: (n = 4) => (
    <span className={`${box} block px-3 py-0.5`}>
      {times(n, (i) => (
        <span
          key={i}
          className="flex min-h-14 items-center gap-3 border-t border-dashed border-line/60 first:border-t-0"
        >
          <Face />
          <Two a={['46%', '38%', '54%'][i % 3]!} b={['64%', '52%', '44%'][i % 3]!} />
        </span>
      ))}
    </span>
  ),
  /** the same without a card, for inside one or a sheet */
  list: (n = 3) => (
    <span className="flex flex-col gap-4 py-1.5">
      {times(n, (i) => (
        <span key={i} className="flex items-center gap-3">
          <Face size={34} />
          <Two a={['46%', '38%', '54%'][i % 3]!} b={['64%', '52%', '44%'][i % 3]!} />
        </span>
      ))}
    </span>
  ),
  cards: (n = 3) => (
    <span className="flex flex-col gap-3">
      {times(n, (i) => (
        <span key={i} className={`${box} flex items-center gap-3 p-3.5`}>
          <Face size={44} />
          <Two a={['50%', '38%'][i % 2]!} b={['74%', '60%'][i % 2]!} />
        </span>
      ))}
    </span>
  ),
  /** a heading, then tiles that slide sideways */
  tiles: () => (
    <span className="block overflow-hidden">
      <span className={`${bar} mt-0.5 h-3 w-28`} />
      <span className="mt-2.5 flex gap-2.5">
        {times(3, (i) => (
          <span key={i} className={`${box} block h-[150px] w-[220px] flex-none p-3`}>
            <span className={`${bar} mt-1 h-3 w-1/2`} />
            <span className={`${bar} mt-3 h-2.5 w-4/5 opacity-70`} />
          </span>
        ))}
      </span>
    </span>
  ),
  photos: (n = 6) => (
    <span className="grid grid-cols-3 gap-1.5">
      {times(n, (i) => (
        <span key={i} className="block aspect-square rounded-xl bg-ink/10" style={{ opacity: i % 2 ? 0.7 : 1 }} />
      ))}
    </span>
  ),
  /** a page of writing: a letter, your notebook */
  page: () => (
    <span className={`${box} block p-5`}>
      {['40%', '92%', '86%', '94%', '58%'].map((w, i) => (
        <span key={i} className={`${bar} h-3 ${i ? 'mt-3.5' : 'mb-6'}`} style={{ width: w }} />
      ))}
    </span>
  ),
  /** a room */
  chat: () => (
    <span className="flex flex-col gap-3.5">
      {['58%', '44%', '66%'].map((w, i) => (
        <span key={i} className={`flex items-end gap-2.5 ${i === 1 ? 'justify-end' : ''}`}>
          {i === 1 ? null : <Face size={30} />}
          <span className="block h-11 rounded-2xl border-[1.5px] border-ink/15 bg-paper" style={{ width: w }} />
        </span>
      ))}
    </span>
  ),
};

/**
 * Shown while something is on its way: the shape of it, breathing quietly, instead of words. It waits a moment
 * before showing, so what comes quickly doesn't flash.
 */
export function Waiting({ as, n, className = '' }: { as: keyof typeof SHAPES; n?: number; className?: string }) {
  return (
    <div role="status" aria-label="Getting it ready" aria-busy="true" className={`nm-wait ${className}`}>
      <div aria-hidden="true" className="nm-wait-in">
        {SHAPES[as](n)}
      </div>
    </div>
  );
}

/** Three dots for a button that is busy. */
export function Dots({ label = 'One moment' }: { label?: string }) {
  return (
    <span role="img" aria-label={label} className="nm-dots inline-flex h-[1.2em] items-center gap-1.5">
      <i />
      <i />
      <i />
    </span>
  );
}
