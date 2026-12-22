import { useId } from 'react';

export function Postmark({ date, time = '4 PM', place = 'KAMPALA' }: { date: string; time?: string; place?: string }) {
  const id = useId();
  const f = useId();
  const ring = `${place} · NIAMIND · ${place} · NIAMIND ·`;
  return (
    <svg className="np-pm" viewBox="0 0 112 112" aria-hidden="true" filter={`url(#${f})`}>
      <defs>
        <path id={id} d="M56 56m-37 0a37 37 0 1 1 74 0a37 37 0 1 1-74 0" />
        <filter id={f} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="2" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" />
        </filter>
      </defs>
      <g fill="none" stroke="#1B2240" strokeWidth="1.6">
        <circle cx="56" cy="56" r="45" />
        <circle cx="56" cy="56" r="30" strokeWidth="1.2" />
      </g>
      <text
        fontFamily="Figtree Variable, sans-serif"
        fontWeight="700"
        fontSize="8.6"
        letterSpacing="1.6"
        fill="#1B2240"
      >
        <textPath href={`#${id}`}>{ring}</textPath>
      </text>
      <text
        x="56"
        y="53"
        textAnchor="middle"
        fontFamily="Figtree Variable, sans-serif"
        fontWeight="800"
        fontSize="12"
        fill="#1B2240"
      >
        {date.toUpperCase()}
      </text>
      <text
        x="56"
        y="67"
        textAnchor="middle"
        fontFamily="Figtree Variable, sans-serif"
        fontWeight="700"
        fontSize="9"
        fill="#1B2240"
      >
        {time}
      </text>
      <g fill="none" stroke="#1B2240" strokeWidth="1.6" strokeLinecap="round" opacity=".9" transform="translate(-4 0)">
        <path d="M-30 44q8-6 16 0t16 0t16 0t16 0t16 0" />
        <path d="M-30 54q8-6 16 0t16 0t16 0t16 0t16 0" />
        <path d="M-30 64q8-6 16 0t16 0t16 0t16 0t16 0" />
      </g>
    </svg>
  );
}
