/**
 * Appearance: a colour theme and a set of fonts. Kept on this device for now. The same small JSON
 * ({ v, theme, font }) is what a later "user settings" table on the server would store.
 */
type ThemeId = 'niamind' | 'sage' | 'dusk' | 'sea' | 'clay' | 'night';
type FontId = 'classic' | 'rounded' | 'bookish' | 'easy';
export type Appearance = { v: 1; theme: ThemeId; font: FontId };

export const DEFAULT_APPEARANCE: Appearance = { v: 1, theme: 'niamind', font: 'classic' };

type Tokens = Record<
  | 'cream'
  | 'paper'
  | 'ink'
  | 'muted'
  | 'rust'
  | 'rust-deep'
  | 'mustard'
  | 'teal'
  | 'link'
  | 'peach'
  | 'mint'
  | 'lavender'
  | 'sand'
  | 'butter'
  | 'line'
  | 'shadow',
  string
>;
export type Theme = { id: ThemeId; name: string; blurb: string; dark: boolean; tokens: Tokens };

export const THEMES: Theme[] = [
  {
    id: 'niamind',
    name: 'Niamind',
    blurb: 'Warm paper, ink and sunshine',
    dark: false,
    tokens: {
      cream: '#FCF4E7',
      paper: '#FFFDF8',
      ink: '#1B2240',
      muted: '#4A5170',
      rust: '#C2410C',
      'rust-deep': '#8A2D07',
      mustard: '#F5C242',
      teal: '#1C8174',
      link: '#0B6B63',
      peach: '#FBD8C4',
      mint: '#CBEAE4',
      lavender: '#E4DDF5',
      sand: '#F3E6CF',
      butter: '#FFF1C7',
      line: '#D9CBB0',
      shadow: '#1B2240',
    },
  },
  {
    id: 'sage',
    name: 'Sage morning',
    blurb: 'Soft greens, slow mornings',
    dark: false,
    tokens: {
      cream: '#EEF2E6',
      paper: '#FAFCF5',
      ink: '#1F2B24',
      muted: '#4B5A50',
      rust: '#A84B26',
      'rust-deep': '#7C3518',
      mustard: '#E8C766',
      teal: '#2F6E54',
      link: '#2A6249',
      peach: '#F2D9C2',
      mint: '#CFE5D3',
      lavender: '#DDE3EF',
      sand: '#E4E6D2',
      butter: '#F6F0CC',
      line: '#C9D1BC',
      shadow: '#1F2B24',
    },
  },
  {
    id: 'dusk',
    name: 'Dusk',
    blurb: 'Lavender sky, plum ink',
    dark: false,
    tokens: {
      cream: '#F5EEF5',
      paper: '#FFFAFD',
      ink: '#2B1E3A',
      muted: '#5E5170',
      rust: '#B2404D',
      'rust-deep': '#842A37',
      mustard: '#F2B880',
      teal: '#6247A0',
      link: '#5B3F91',
      peach: '#F8D2CC',
      mint: '#D9E6F2',
      lavender: '#E6DAF2',
      sand: '#EFE3EA',
      butter: '#FBEBDD',
      line: '#DCCBDA',
      shadow: '#2B1E3A',
    },
  },
  {
    id: 'sea',
    name: 'Sea glass',
    blurb: 'Cool water, deep navy',
    dark: false,
    tokens: {
      cream: '#EAF3F4',
      paper: '#F8FCFC',
      ink: '#102A3A',
      muted: '#45606E',
      rust: '#A9482A',
      'rust-deep': '#923F22',
      mustard: '#F4CF6A',
      teal: '#17707F',
      link: '#136373',
      peach: '#F7D9C9',
      mint: '#C6E7E5',
      lavender: '#DCE2F4',
      sand: '#E2ECE8',
      butter: '#F8F1D2',
      line: '#C3D6D9',
      shadow: '#102A3A',
    },
  },
  {
    id: 'clay',
    name: 'Clay',
    blurb: 'Sand, terracotta and cocoa',
    dark: false,
    tokens: {
      cream: '#F6ECE1',
      paper: '#FFF9F2',
      ink: '#3A2418',
      muted: '#6B5244',
      rust: '#A8432A',
      'rust-deep': '#7E2F18',
      mustard: '#E9B35A',
      teal: '#3F6D5E',
      link: '#335A4D',
      peach: '#F1CDB5',
      mint: '#D6E3D3',
      lavender: '#E6DCE6',
      sand: '#EBDCC8',
      butter: '#F8EBCF',
      line: '#D9C4AE',
      shadow: '#3A2418',
    },
  },
  {
    id: 'night',
    name: 'Night owl',
    blurb: 'Dark and gentle on tired eyes',
    dark: true,
    tokens: {
      cream: '#121829',
      paper: '#1C2440',
      ink: '#F2EADB',
      muted: '#B3B9D0',
      rust: '#F08A5F',
      'rust-deep': '#F4A585',
      mustard: '#7A5A10',
      teal: '#1E7A6F',
      link: '#7AD8CB',
      peach: '#55311F',
      mint: '#1D4742',
      lavender: '#383160',
      sand: '#2A2A36',
      butter: '#3A321F',
      line: '#3A4466',
      shadow: '#03050C',
    },
  },
];

export type FontSet = { id: FontId; name: string; blurb: string; display: string; body: string; hand: string };

export const FONTS: FontSet[] = [
  {
    id: 'classic',
    name: 'Niamind',
    blurb: 'Friendly, with handwriting',
    display: "'Bricolage Grotesque Variable', 'Figtree Variable', system-ui, sans-serif",
    body: "'Figtree Variable', system-ui, sans-serif",
    hand: "'Caveat Variable', cursive",
  },
  {
    id: 'rounded',
    name: 'Rounded',
    blurb: 'Soft round letters',
    display: "'Nunito Variable', system-ui, sans-serif",
    body: "'Nunito Variable', system-ui, sans-serif",
    hand: "'Caveat Variable', cursive",
  },
  {
    id: 'bookish',
    name: 'Bookish',
    blurb: 'A serif for headings',
    display: "'Fraunces Variable', Georgia, serif",
    body: "'Figtree Variable', system-ui, sans-serif",
    hand: "'Caveat Variable', cursive",
  },
  {
    id: 'easy',
    name: 'Easy to read',
    blurb: 'Clear letters, no handwriting',
    display: "'Atkinson Hyperlegible', system-ui, sans-serif",
    body: "'Atkinson Hyperlegible', system-ui, sans-serif",
    hand: "'Atkinson Hyperlegible', system-ui, sans-serif",
  },
];

export const themeById = (id: string): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0]!;
export const fontById = (id: string): FontSet => FONTS.find((f) => f.id === id) ?? FONTS[0]!;

/** Anything stored that is not a known theme or font falls back to the defaults. */
export function parseAppearance(raw: unknown): Appearance {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Appearance>;
  return { v: 1, theme: themeById(String(o.theme)).id, font: fontById(String(o.font)).id };
}
