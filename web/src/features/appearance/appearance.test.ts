import { applyAppearance, loadAppearance, useAppearance } from './appearance';
import { DEFAULT_APPEARANCE, THEMES, parseAppearance } from './themes';

const lum = (h: string) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

afterEach(() => {
  localStorage.clear();
  useAppearance.getState().reset();
});

describe('appearance', () => {
  it('falls back to the Niamind look for anything unknown', () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance({ theme: 'neon', font: 'comic' })).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance({ theme: 'night', font: 'easy' })).toEqual({ v: 1, theme: 'night', font: 'easy' });
  });

  it('applies the colours and fonts to the page, and remembers them on this device', () => {
    useAppearance.getState().set({ theme: 'sea', font: 'rounded' });
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--color-cream')).toBe(THEMES.find((t) => t.id === 'sea')!.tokens.cream);
    expect(root.style.getPropertyValue('--font-display')).toContain('Nunito');
    expect(root.dataset.theme).toBe('sea');
    expect(loadAppearance()).toEqual({ v: 1, theme: 'sea', font: 'rounded' });
  });

  it('a dark theme tells the browser it is dark', () => {
    applyAppearance({ v: 1, theme: 'night', font: 'classic' });
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('survives storage that is blocked', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadAppearance()).toEqual(DEFAULT_APPEARANCE);
    spy.mockRestore();
  });

  it.each(THEMES.map((t) => [t.name, t] as const))('%s keeps text readable', (_, t) => {
    const k = t.tokens;
    const pairs: [string, string, number][] = [
      [k.ink, k.cream, 4.5],
      [k.ink, k.paper, 4.5],
      [k.muted, k.cream, 4.5],
      [k.muted, k.paper, 4.5],
      [k.ink, k.mustard, 4.5],
      [k.ink, k.peach, 4.5],
      [k.ink, k.mint, 4.5],
      [k.ink, k.lavender, 4.5],
      [k.ink, k.butter, 4.5],
      [k.ink, k.sand, 4.5],
      ['#FFFFFF', k.teal, 4.5],
      [k.link, k.cream, 4.5],
      [k.link, k.paper, 4.5],
      [k['rust-deep'], k.paper, 4.5],
      [k.rust, k.cream, 3],
    ];
    for (const [fg, bg, min] of pairs) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
  });
});
