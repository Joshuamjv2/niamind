import { SIG_H, SIG_W } from './strokes';

export function Signature({ path }: { path: string }) {
  if (!path) return <div className="np-sig" aria-hidden="true" />;
  return (
    <svg className="np-sig" viewBox={`0 0 ${SIG_W} ${SIG_H}`} role="img" aria-label="Signature">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
