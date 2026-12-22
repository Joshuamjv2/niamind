export type Stroke = [number, number][];
export const SIG_W = 150;
export const SIG_H = 64;

/** The most a signature may weigh when it is sent with a letter (the API allows 20 000 characters). */
export const SIG_MAX_CHARS = 18_000;

/**
 * Turn pad strokes into one compact SVG path, scaled to fit the 150 x 64 signature box. Points closer together
 * than you could see are dropped, more firmly if needed, so even a long, loopy signature stays small enough to send.
 */
export function strokesToPath(strokes: Stroke[], w = SIG_W, h = SIG_H): string {
  for (const gap of [0.8, 1.5, 2.5, 4, 7]) {
    const d = pathWithGap(strokes, w, h, gap);
    if (d.length <= SIG_MAX_CHARS) return d;
  }
  return '';
}

function pathWithGap(strokes: Stroke[], w: number, h: number, gap: number): string {
  const usable = strokes.filter((s) => s.length > 1);
  if (!usable.length) return '';
  const xs = usable.flatMap((s) => s.map((p) => p[0]));
  const ys = usable.flatMap((s) => s.map((p) => p[1]));
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const sc = Math.min((w - 6) / Math.max(1, x1 - x0), (h - 6) / Math.max(1, y1 - y0), 3);
  const ox = 3 - x0 * sc,
    oy = 3 - y0 * sc;
  const f = (n: number) => n.toFixed(1);
  return usable
    .map((s) => {
      const all = s.map((p): [number, number] => [p[0] * sc + ox, p[1] * sc + oy]);
      const q: [number, number][] = [all[0]!];
      for (let i = 1; i < all.length - 1; i++) {
        const p = all[i]!;
        const kept = q[q.length - 1]!;
        if (Math.hypot(p[0] - kept[0], p[1] - kept[1]) >= gap) q.push(p);
      }
      q.push(all[all.length - 1]!);
      let d = `M${f(q[0][0])} ${f(q[0][1])}`;
      for (let i = 1; i < q.length - 1; i++) {
        d += `Q${f(q[i][0])} ${f(q[i][1])} ${f((q[i][0] + q[i + 1][0]) / 2)} ${f((q[i][1] + q[i + 1][1]) / 2)}`;
      }
      const last = q[q.length - 1];
      return d + `L${f(last[0])} ${f(last[1])}`;
    })
    .join(' ');
}
