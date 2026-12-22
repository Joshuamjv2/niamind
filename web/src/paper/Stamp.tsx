import { useId } from 'react';

export function Stamp({ inline = false }: { inline?: boolean } = {}) {
  const id = useId();
  const W = 62;
  const H = 76;
  const s = 8;
  const holes: [number, number][] = [];
  for (let x = s / 2; x < W; x += s) holes.push([x, 0], [x, H]);
  for (let y = s / 2; y < H; y += s) holes.push([0, y], [W, y]);
  return (
    <svg className="np-stamp" data-inline={inline || undefined} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <mask id={id}>
          <rect width={W} height={H} fill="#fff" />
          <g fill="#000">
            {holes.map((h, i) => (
              <circle key={i} cx={h[0]} cy={h[1]} r="2.5" />
            ))}
          </g>
        </mask>
      </defs>
      <g mask={`url(#${id})`}>
        <rect width={W} height={H} fill="#F5C242" />
        <rect x="7" y="7" width={W - 14} height={H - 14} fill="#FFF1C7" stroke="#1B2240" strokeWidth="1.6" />
        <path
          d="M31 50c-9-6-14-10-14-16a7 7 0 0 1 14-2 7 7 0 0 1 14 2c0 6-5 10-14 16z"
          transform="translate(0 -3)"
          fill="#C2410C"
          stroke="#1B2240"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <text
          x="31"
          y="66"
          textAnchor="middle"
          fontFamily="Figtree Variable, sans-serif"
          fontWeight="800"
          fontSize="7"
          fill="#1B2240"
          letterSpacing=".5"
        >
          NIAMIND
        </text>
      </g>
    </svg>
  );
}
