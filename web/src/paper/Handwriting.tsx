import { Fragment, useMemo, type CSSProperties, type ReactNode } from 'react';
import { hashSeed, rng } from '@/lib/seed';

type Props = {
  text: string;
  seed: string | number;
  /** turn the per-word variation off */
  plain?: boolean;
  /** draws a word's own pictures */
  draw?: (words: string) => ReactNode;
};

const MAX_CHARS = 3000;

/**
 * Real text in a handwriting font, each word nudged a little (height, tilt, weight, spacing).
 * Beyond MAX_CHARS it falls back to plain text in the same font for speed.
 */
export function Handwriting({ text, seed, plain = false, draw = (w) => w }: Props) {
  const lines = useMemo(() => {
    if (plain || text.length > MAX_CHARS) return null;
    const r = rng(hashSeed(seed));
    return text.split('\n').map((line) =>
      line.split(/(\s+)/).map((tok) => {
        if (!tok.trim()) return { tok, style: null as CSSProperties | null };
        const style = {
          '--dy': ((r() - 0.5) * 1.8).toFixed(2) + 'px',
          '--r': ((r() - 0.5) * 1.5).toFixed(2) + 'deg',
          '--ls': ((r() - 0.4) * 0.026).toFixed(3) + 'em',
          '--wg': Math.round(470 + r() * 100),
        } as CSSProperties;
        return { tok, style };
      }),
    );
  }, [text, seed, plain]);

  if (!lines) return <>{draw(text)}</>;
  return (
    <>
      {lines.map((line, li) => (
        <Fragment key={li}>
          {li > 0 ? '\n' : null}
          {line.map((w, wi) =>
            w.style ? (
              <span key={wi} className="np-w" style={w.style}>
                {draw(w.tok)}
              </span>
            ) : (
              w.tok
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}
