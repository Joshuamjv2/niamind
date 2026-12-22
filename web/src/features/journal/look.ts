/**
 * How a notebook page looks. Same choices as "Style the words" on a post in the design:
 * handwritten, plain or bold; big or small; centred or left; and a paper or a colour behind the words.
 */
export type LookFont = 'hand' | 'plain' | 'display';
export type Look = { font: LookFont; size: 'big' | 'small'; align: 'center' | 'left'; bg: string; mood?: string };

export const DEFAULT_LOOK: Look = { font: 'plain', size: 'small', align: 'left', bg: 'paper' };
/** A new post starts as plain words. Style is something you add, never something you start with. */
export const PLAIN_POST: Look = { font: 'plain', size: 'small', align: 'left', bg: 'none' };

export const SWATCHES: { c: string; name: string }[] = [
  { c: 'none', name: 'No background' },
  { c: 'paper', name: 'Paper' },
  { c: '#F5C242', name: 'Yellow' },
  { c: '#CBEAE4', name: 'Mint' },
  { c: '#FBD8C4', name: 'Peach' },
  { c: '#E4DDF5', name: 'Lilac' },
  { c: '#C2410C', name: 'Rust' },
  { c: '#1B2240', name: 'Ink' },
];
export const MOODS = ['Happy', 'Tired', 'Hopeful', 'Proud', 'Restless', 'Low'];
export const FONTS: { k: LookFont; label: string }[] = [
  { k: 'hand', label: 'Handwritten' },
  { k: 'plain', label: 'Plain' },
  { k: 'display', label: 'Bold' },
];

/** Untouched pages are stored without a look at all. */
export function isDefaultLook(l: Look | undefined): boolean {
  return (
    !l ||
    (l.font === DEFAULT_LOOK.font &&
      l.size === DEFAULT_LOOK.size &&
      l.align === DEFAULT_LOOK.align &&
      l.bg === DEFAULT_LOOK.bg &&
      !l.mood)
  );
}
export const keepLook = (l: Look): Look | undefined => (isDefaultLook(l) ? undefined : l);

/** Ruled lines every `lh` px over a tint, with an optional red margin line. */
function paperBg(lh: number, tint: string, margin: boolean): string {
  const rt = Math.round(lh * 0.86);
  const rule = `repeating-linear-gradient(to bottom,transparent 0,transparent ${rt - 1}px,rgba(31,138,125,0.30) ${rt - 1}px,rgba(31,138,125,0.30) ${rt}px,transparent ${rt}px,transparent ${lh}px)`;
  const mg = margin
    ? 'linear-gradient(90deg,transparent 38px,rgba(194,65,12,0.45) 38px,rgba(194,65,12,0.45) 40px,transparent 40px),'
    : '';
  return `${mg}${rule},${tint}`;
}

const FAMILY: Record<LookFont, { fam: string; fw: number; small: number; big: number }> = {
  plain: { fam: 'var(--font-body)', fw: 600, small: 20, big: 30 },
  hand: { fam: 'var(--font-hand)', fw: 600, small: 32, big: 46 },
  display: { fam: 'var(--font-display)', fw: 800, small: 24, big: 36 },
};
const DARK = ['#C2410C', '#1B2240', '#1F8A7D'];

export type WordsStyle = {
  paper: boolean;
  bg: string;
  fg: string;
  fam: string;
  fw: number;
  fz: number;
  align: 'center' | 'left';
  lh: string;
  pad: string;
};

export function wordsStyle(look: Look): WordsStyle {
  const f = FAMILY[look.font] ?? FAMILY.plain;
  const fz = look.size === 'small' ? f.small : f.big;
  const paper = look.bg === 'paper';
  const lh = Math.round(fz * 1.25);
  return {
    paper,
    bg: paper ? paperBg(lh, '#FFFBF1', false) : look.bg === 'none' ? 'transparent' : look.bg,
    fg: DARK.includes(look.bg) ? '#FFFDF8' : '#1B2240',
    fam: f.fam,
    fw: f.fw,
    fz,
    align: look.align,
    lh: paper ? `${lh}px` : look.bg === 'none' ? '1.45' : '1.2',
    pad: paper ? `${lh}px 22px` : look.bg === 'none' ? '0' : '22px',
  };
}

export function surprise(): Look {
  const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!;
  return {
    font: pick(['hand', 'plain', 'display'] as const),
    size: pick(['big', 'small'] as const),
    align: pick(['center', 'left'] as const),
    bg: pick(SWATCHES).c,
  };
}
