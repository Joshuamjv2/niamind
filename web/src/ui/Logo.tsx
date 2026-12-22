import { HAND_N, WORDMARK } from './logoPaths';

type Tone = 'brand' | 'onDark' | 'mono';

const TONES: Record<Tone, { nia: string; mind: string }> = {
  // follows the theme: in a dark theme ink becomes light, so the logo stays readable
  brand: { nia: 'var(--color-rust)', mind: 'var(--color-ink)' },
  // for the fixed navy panels (sign-in), whatever the theme: the brand's own sunshine and paper
  onDark: { nia: '#F5C242', mind: '#FFFDF8' },
  mono: { nia: 'currentColor', mind: 'currentColor' },
};

/** The Niamind logo: "nia" handwritten, "mind" set in type. Drawn as shapes, so no font is needed. */
export function Wordmark({
  height = 28,
  tone = 'brand',
  title = 'Niamind',
  className,
}: {
  height?: number;
  tone?: Tone;
  title?: string | null;
  className?: string;
}) {
  const c = TONES[tone];
  const label = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  return (
    <svg
      viewBox={WORDMARK.viewBox}
      width={Math.round(height * WORDMARK.ratio)}
      height={height}
      className={className}
      {...label}
    >
      <path d={WORDMARK.nia.d} transform={WORDMARK.nia.transform} fill={c.nia} />
      <path d={WORDMARK.mind.d} transform={WORDMARK.mind.transform} fill={c.mind} />
    </svg>
  );
}

/** The icon: the handwritten n on mustard, always the brand's own colours (a theme's mustard can be dark). A circle by default, a rounded tile where a square fits better. */
export function LogoIcon({
  size = 32,
  shape = 'circle',
  title = null,
  className,
}: {
  size?: number;
  shape?: 'circle' | 'tile';
  title?: string | null;
  className?: string;
}) {
  const label = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} {...label}>
      {shape === 'circle' ? (
        <circle cx="32" cy="32" r="30" fill="#F5C242" stroke="#1B2240" strokeWidth="3" />
      ) : (
        <rect width="64" height="64" rx="14" fill="#F5C242" />
      )}
      <path d={HAND_N.d} fill="#1B2240" transform={HAND_N.centred(shape === 'circle' ? 0.56 : 0.6)} />
    </svg>
  );
}

/** Shown while the app gets ready: the icon breathes gently, the way the rest of Niamind moves. */
export function Splash({ label = 'Getting Niamind ready' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="fixed inset-0 z-50 grid place-items-center bg-cream">
      {/* just the icon, the same size and place as the first splash in index.html, so nothing jumps */}
      <LogoIcon size={72} className="nm-splash" />
    </div>
  );
}
