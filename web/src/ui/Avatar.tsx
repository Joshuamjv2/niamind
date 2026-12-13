export type DrawnAvatar = { bg: string; skin: string; hair: string; shirt: string; hairStyle?: 'short' | 'long' | 'bun' | 'curly' };

const sizes = { sm: 32, md: 48, lg: 64, xl: 120 } as const;

/** A small drawn face. Photo avatars use <img>. */
export function Avatar({ a, size = 'md', label }: { a: DrawnAvatar; size?: keyof typeof sizes | number; label?: string }) {
  const px = typeof size === 'number' ? size : sizes[size];
  const long = a.hairStyle === 'long' || a.hairStyle === 'curly';
  return (
    <svg width={px} height={px} viewBox="0 0 48 48" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ flex: 'none', borderRadius: '50%', border: '2px solid #1B2240', background: a.bg }}>
      <path d="M6 48c2-10 10-14 18-14s16 4 18 14z" fill={a.shirt} />
      {long ? <rect x="12" y="12" width="24" height="24" rx="10" fill={a.hair} /> : null}
      <circle cx="24" cy="22" r="10" fill={a.skin} />
      <path d={a.hairStyle === 'bun' ? 'M14 20a10 10 0 0 1 20 0c-4-4-16-4-20 0z' : 'M14 21a10 10 0 0 1 20 0c-3-5-17-5-20 0z'} fill={a.hair} />
      {a.hairStyle === 'bun' ? <circle cx="24" cy="9" r="4" fill={a.hair} /> : null}
      <circle cx="20.5" cy="23" r="1.2" fill="#1B2240" />
      <circle cx="27.5" cy="23" r="1.2" fill="#1B2240" />
      <path d="M20.5 27.5q3.5 2.5 7 0" stroke="#1B2240" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}
