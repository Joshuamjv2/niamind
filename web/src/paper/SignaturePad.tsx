import { useCallback, useEffect, useRef } from 'react';
import { strokesToPath, type Stroke } from './strokes';

type Props = { onChange: (path: string) => void; label?: string };

/** Draw with a finger or mouse. Stores strokes and reports one compact SVG path. */
export function SignaturePad({ onChange, label = 'Signature pad. Draw with your finger or mouse.' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const cur = useRef<Stroke | null>(null);

  const redraw = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#262C4E';
    for (const s of strokes.current) {
      if (s.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(s[0][0], s[0][1]);
      for (let i = 1; i < s.length - 1; i++)
        ctx.quadraticCurveTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
      ctx.lineTo(s[s.length - 1][0], s[s.length - 1][1]);
      ctx.stroke();
    }
  }, []);

  const size = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    redraw();
  }, [redraw]);

  useEffect(() => {
    size();
    window.addEventListener('resize', size);
    return () => window.removeEventListener('resize', size);
  }, [size]);

  const pt = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  return (
    <div>
      <canvas
        ref={ref}
        className="np-pad"
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerDown={(e) => {
          ref.current!.setPointerCapture(e.pointerId);
          cur.current = [pt(e)];
          strokes.current.push(cur.current);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          const s = cur.current;
          if (!s) return;
          const p = pt(e);
          const l = s[s.length - 1];
          if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.5) return;
          s.push(p);
          redraw();
          onChange(strokesToPath(strokes.current));
        }}
        onPointerUp={() => {
          if (cur.current && cur.current.length < 2) strokes.current.pop();
          cur.current = null;
          redraw();
          onChange(strokesToPath(strokes.current));
        }}
        onPointerCancel={() => {
          cur.current = null;
        }}
      />
      <button
        type="button"
        className="mt-2 min-h-11 rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-semibold"
        onClick={() => {
          strokes.current = [];
          redraw();
          onChange('');
        }}
      >
        Clear
      </button>
    </div>
  );
}
