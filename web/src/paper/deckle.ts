import { rng } from '@/lib/seed';

/** A clip-path polygon with slightly uneven edges. Percentages, so it scales with the sheet. */
export function deckle(seed: number, ax: number, ay: number, nx: number, ny: number): string {
  const r = rng(seed);
  const p: [string, string][] = [];
  const f = (n: number) => n.toFixed(2);
  for (let i = 0; i <= nx; i++) p.push([f((i / nx) * 100), f(r() * ay)]);
  for (let i = 1; i <= ny; i++) p.push([f(100 - r() * ax), f((i / ny) * 100)]);
  for (let i = nx - 1; i >= 0; i--) p.push([f((i / nx) * 100), f(100 - r() * ay)]);
  for (let i = ny - 1; i > 0; i--) p.push([f(r() * ax), f((i / ny) * 100)]);
  return 'polygon(' + p.map((q) => `${q[0]}% ${q[1]}%`).join(',') + ')';
}
