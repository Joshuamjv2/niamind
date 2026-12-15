/**
 * Text that stays readable on any background colour: dark ink on light colours, near-white on deep ones.
 * Space colours are chosen by people and do not change with the theme, so text on them cannot simply use
 * the theme's ink (which is light in the dark theme).
 */
const INK = '#1B2240';
const MUTED_ON_LIGHT = '#3E4563'; // at least 4.5:1 on every light space colour
const LIGHT = '#FFFDF8';

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance (WCAG) of #RRGGBB; anything else counts as white. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** The text colours to use on this background: `ink` for words, `muted` for the quieter line under them. */
export function textOn(bg: string): { ink: string; muted: string; dark: boolean } {
  const dark = contrastRatio(bg, LIGHT) > contrastRatio(bg, INK);
  // a mid-tone someone picked (pure red, say) can be too close to both: fall back to black or white
  if (Math.max(contrastRatio(bg, LIGHT), contrastRatio(bg, INK)) < 4.5) {
    const ink = contrastRatio(bg, '#000000') >= contrastRatio(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
    return { ink, muted: ink, dark: ink === '#FFFFFF' };
  }
  return dark ? { ink: LIGHT, muted: 'rgba(255, 253, 248, 0.86)', dark } : { ink: INK, muted: MUTED_ON_LIGHT, dark };
}
