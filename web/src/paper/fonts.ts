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
