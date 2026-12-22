import { SIG_MAX_CHARS, strokesToPath, type Stroke } from './strokes';

describe('long signatures', () => {
  it('stay small enough to send, and keep their shape', () => {
    const loopy: Stroke = Array.from(
      { length: 4000 },
      (_, i) => [i * 0.07, 20 + 15 * Math.sin(i / 25)] as [number, number],
    );
    const d = strokesToPath([loopy]);
    expect(d.length).toBeGreaterThan(200);
    expect(d.length).toBeLessThanOrEqual(SIG_MAX_CHARS);
    expect(d).toMatch(/^M[\d.]+ [\d.]+(Q[\d. ]+)+L[\d.]+ [\d.]+$/);
  });
});
