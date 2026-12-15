import { contrastRatio, textOn } from './contrast';
import { SPACE_COLOURS } from '@/features/spaces/SpaceEditor';
import { THEMES } from '@/features/appearance/themes';

describe('readable text on colours', () => {
  it('every space colour gets words at 4.5:1 or better, and its quieter line too', () => {
    for (const { hex, name } of SPACE_COLOURS) {
      const on = textOn(hex);
      expect(contrastRatio(on.ink, hex), name).toBeGreaterThanOrEqual(4.5);
      if (!on.dark) expect(contrastRatio(on.muted, hex), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('a colour someone picks themselves still gets readable words', () => {
    for (const hex of ['#000000', '#FFFFFF', '#777777', '#FF0000', '#00FF00', '#0000FF', '#808000']) {
      expect(contrastRatio(textOn(hex).ink, hex), hex).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('a main button stays readable in every theme', () => {
    for (const t of THEMES) expect(contrastRatio('#FFFFFF', t.tokens.teal), t.id).toBeGreaterThanOrEqual(4.5);
  });

  it('every theme keeps body text, quiet text and links readable on its backgrounds', () => {
    for (const t of THEMES) {
      const { ink, muted, link, cream, paper, peach, mint, lavender, butter } = t.tokens;
      for (const bg of [cream, paper]) {
        expect(contrastRatio(ink, bg), `${t.id} ink`).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(muted, bg), `${t.id} muted`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(link, bg), `${t.id} link`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.tokens.rust, bg), `${t.id} rust (errors, small labels)`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.tokens['rust-deep'], bg), `${t.id} rust-deep`).toBeGreaterThanOrEqual(4.5);
      }
      // the soft card colours: words and links on them stay readable too
      for (const bg of [peach, mint, lavender, butter]) {
        expect(contrastRatio(ink, bg), `${t.id} ink on ${bg}`).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(link, bg), `${t.id} link on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
