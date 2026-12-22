import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { hashSeed } from '@/lib/seed';
import { PAPER_TINTS, type LetterStyle, type PaperTint } from './fonts';
import { deckle } from './deckle';

export type PaperProps = {
  tint?: PaperTint;
  /** inked = the app's own frame; deckled = torn, uneven edge */
  edge?: 'inked' | 'deckled';
  folds?: boolean;
  /** an id, so the same item always looks the same */
  seed: string | number;
  mode?: LetterStyle;
  /** draw the red margin line (handwriting mode only) */
  margin?: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
};

export function Paper({
  tint = 'cream',
  edge = 'inked',
  folds = false,
  seed,
  mode = 'hand',
  margin = true,
  label,
  className,
  children,
}: PaperProps) {
  const clip = useMemo(
    () => (edge === 'deckled' ? deckle(hashSeed(seed) + 5, 1.1, 0.55, 46, 58) : undefined),
    [edge, seed],
  );
  const style = { '--tint': PAPER_TINTS[tint], clipPath: clip } as CSSProperties;
  return (
    <div className={['np-shadow', className].filter(Boolean).join(' ')} data-edge={edge}>
      <article
        className={['np-sheet', folds ? 'np-folds' : ''].join(' ')}
        data-mode={mode}
        style={style}
        aria-label={label}
      >
        {margin && mode === 'hand' ? <div className="np-margin" aria-hidden="true" /> : null}
        {children}
      </article>
    </div>
  );
}
