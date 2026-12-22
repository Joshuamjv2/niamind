import { useId, useMemo } from 'react';
import { LogoIcon } from './Logo';
import { drawFace, INK, toFace, type Face } from './face';

/** `ours`: one of Niamind's own accounts, shown with our icon. The server decides it from the handle. */
export type DrawnAvatar = Face & { ours?: boolean };

const sizes = { sm: 32, md: 48, lg: 64, xl: 120 } as const;

/** Someone's drawn face, in a circle. The same drawing the face maker shows. */
export function Avatar(props: { a: DrawnAvatar; size?: keyof typeof sizes | number; label?: string }) {
  const { a, size = 'md', label } = props;
  if (a.ours)
    return (
      <LogoIcon
        size={typeof size === 'number' ? size : sizes[size]}
        title={label ?? null}
        className="block flex-none"
      />
    );
  return <DrawnFace {...props} />;
}

function DrawnFace({ a, size = 'md', label }: { a: DrawnAvatar; size?: keyof typeof sizes | number; label?: string }) {
  const px = typeof size === 'number' ? size : sizes[size];
  const clip = useId();
  const face = toFace(a);
  // oxlint-disable-next-line react/exhaustive-deps
  const layers = useMemo(() => drawFace(face), [JSON.stringify(face)]);
  // a thinner ring on small faces, so the face inside stays readable
  const ring = px <= 32 ? 10 : px <= 64 ? 7 : 5;
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 200 200"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ flex: 'none', display: 'block' }}
    >
      <clipPath id={clip}>
        <circle cx="100" cy="100" r="100" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="200" height="200" fill={face.bg} />
        {layers.map((l, i) => (
          <path
            key={i}
            d={l.d}
            fill={l.fill}
            stroke={l.stroke}
            strokeWidth={l.sw}
            opacity={l.op}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
      <circle cx="100" cy="100" r={100 - ring / 2} fill="none" stroke={INK} strokeWidth={ring} />
    </svg>
  );
}
