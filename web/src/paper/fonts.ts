/**
 * Font metrics used to place ruled lines on the baseline.
 * Caveat: ascent .96, descent .30, line gap 0 (USE_TYPO_METRICS set), so
 * baseline offset inside a line box = lineHeight / 2 + (ascent - descent) / 2 * fontSize.
 * Keep these in step with the CSS variables in styles/paper.css.
 */
export const HAND = { family: "'Caveat Variable', cursive", ascent: 0.96, descent: 0.3, size: 27, line: 34 } as const;
export const PLAIN = { family: "'Figtree Variable', sans-serif", size: 17, line: 28 } as const;

export function baselineOffset(f: { ascent: number; descent: number; size: number; line: number }): number {
  return f.line / 2 + ((f.ascent - f.descent) / 2) * f.size;
}

export const PAPER_TINTS = {
  cream: '#FFFBF1',
  sky: '#EAF4FB',
  blush: '#FDEDE6',
  sage: '#EDF5E8',
} as const;
export type PaperTint = keyof typeof PAPER_TINTS;
export const PAPER_TINT_KEYS = Object.keys(PAPER_TINTS) as PaperTint[];

/** How a letter looks. hand = handwriting on lined paper, lined = typed on lined paper, plain = typed on blank paper. */
export type LetterStyle = 'hand' | 'lined' | 'plain';
export const LETTER_STYLES: { key: LetterStyle; label: string }[] = [
  { key: 'hand', label: 'Handwritten' },
  { key: 'lined', label: 'Lined paper' },
  { key: 'plain', label: 'Plain' },
];
