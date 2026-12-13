import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { hashSeed } from '@/lib/seed';
import { deckle } from './deckle';

/** A torn scrap with tape, for bottle notes. Each seed gives its own edge and tilt. */
export function Scrap({ seed, children, label, className }: { seed: string | number; children: ReactNode; label?: string; className?: string }) {
  const clip = useMemo(() => deckle(hashSeed(seed) + 9, 1.1, 3.2, 26, 16), [seed]);
  const rot = useMemo(() => (((hashSeed(seed) % 30) - 15) / 10).toFixed(1) + 'deg', [seed]);
  const style = { '--tint': '#F3E6CF', '--fs': '26px', '--lh': '32px', clipPath: clip } as CSSProperties;
  return (
    <div className={['np-shadow', className].filter(Boolean).join(' ')} data-edge="scrap" style={{ transform: `rotate(${rot})` }}>
      <div className="np-sheet" aria-label={label} style={style}>
        <span className="np-tape" data-side="left" aria-hidden="true" />
        <span className="np-tape" data-side="right" aria-hidden="true" />
        <div style={{ padding: '18px 20px 22px' }}>{children}</div>
      </div>
    </div>
  );
}
