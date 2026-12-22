import { useId, useMemo } from 'react';
import { hashSeed, rng } from '@/lib/seed';

export function WaxSeal({ seed, letter = 'N' }: { seed: string | number; letter?: string }) {
  const g = useId();
  const d = useMemo(() => {
    const r = rng(hashSeed(seed));
    const n = 22;
    const pts: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rad = 27 + r() * 4.5 + (i % 2 ? 1.2 : 0);
      pts.push(`${(34 + Math.cos(a) * rad).toFixed(1)} ${(34 + Math.sin(a) * rad).toFixed(1)}`);
    }
    return 'M' + pts.join('L') + 'Z';
  }, [seed]);
  return (
    <svg className="np-seal" viewBox="0 0 68 68" aria-hidden="true">
      <defs>
        <radialGradient id={g} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#E2602C" />
          <stop offset=".55" stopColor="#C2410C" />
          <stop offset="1" stopColor="#8A2C06" />
        </radialGradient>
      </defs>
      <path d={d} fill={`url(#${g})`} stroke="#7A2605" strokeWidth="1" strokeLinejoin="round" />
      <circle cx="34" cy="34" r="19" fill="none" stroke="#8A2C06" strokeWidth="1.6" opacity=".7" />
      <circle
        cx="34"
        cy="34"
        r="19"
        fill="none"
        stroke="#F08A55"
        strokeWidth=".8"
        opacity=".55"
        transform="translate(.6 .8)"
      />
      <text
        x="34"
        y="43"
        textAnchor="middle"
        fontFamily="Bricolage Grotesque Variable, sans-serif"
        fontWeight="800"
        fontSize="26"
        fill="#7A2605"
        transform="translate(.7 .8)"
      >
        {letter}
      </text>
      <text
        x="34"
        y="43"
        textAnchor="middle"
        fontFamily="Bricolage Grotesque Variable, sans-serif"
        fontWeight="800"
        fontSize="26"
        fill="#E9733B"
      >
        {letter}
      </text>
      <ellipse cx="24" cy="21" rx="9" ry="4.5" fill="#fff" opacity=".22" transform="rotate(-28 24 21)" />
    </svg>
  );
}
