/**
 * The drawn face: its parts, the choices for each, and how to draw it. Everyone's avatar and the face maker
 * use this one drawing. The API checks the same choices (backend app/modules/accounts/avatar.py), so keep
 * the lists in step with it.
 */

export const FACE_CHOICES = {
  face: [
    ['round', 'Round'],
    ['oval', 'Oval'],
    ['square', 'Square'],
    ['heart', 'Heart'],
  ],
  eyes: [
    ['dots', 'Bright'],
    ['happy', 'Smiling'],
    ['calm', 'Calm'],
    ['wide', 'Wide'],
  ],
  brows: [
    ['soft', 'Soft'],
    ['straight', 'Straight'],
    ['arched', 'Arched'],
    ['thick', 'Thick'],
  ],
  mouth: [
    ['smile', 'Smile'],
    ['grin', 'Grin'],
    ['neutral', 'Easy'],
    ['o', 'Oh'],
  ],
  cheeks: [
    ['none', 'None'],
    ['blush', 'Blush'],
    ['freckles', 'Freckles'],
  ],
  hair: [
    ['short', 'Short'],
    ['curly', 'Curly'],
    ['afro', 'Afro'],
    ['locs_short', 'Short locs'],
    ['locs', 'Locs'],
    ['locs_up', 'Locs up'],
    ['locs_long', 'Long locs'],
    ['braids', 'Braids'],
    ['cornrows', 'Cornrows'],
    ['bun', 'Bun'],
    ['long', 'Long'],
    ['fade', 'Fade'],
    ['bald', 'Bald'],
    ['wrap', 'Headwrap'],
    ['hijab', 'Hijab'],
  ],
  glasses: [
    ['none', 'None'],
    ['round', 'Round'],
    ['square', 'Square'],
  ],
  beard: [
    ['none', 'None'],
    ['moustache', 'Moustache'],
    ['stubble', 'Stubble'],
    ['beard', 'Beard'],
  ],
  earrings: [
    ['none', 'None'],
    ['studs', 'Studs'],
    ['hoops', 'Hoops'],
  ],
} as const satisfies Record<string, readonly (readonly [string, string])[]>;

export type ChoicePart = keyof typeof FACE_CHOICES;
export type ColourPart = 'bg' | 'top' | 'skin' | 'hair_colour' | 'wrap';
type Pick_<K extends ChoicePart> = (typeof FACE_CHOICES)[K][number][0];
export type Face = { [K in ChoicePart]: Pick_<K> } & { [K in ColourPart]: string };

export const SKIN = ['#F6D7C0', '#EBC09B', '#D9A06F', '#C17E4E', '#A0623A', '#7E4A2A', '#5E3620', '#452716'];
export const SKIN_NAMES = [
  'Skin tone 1, lightest',
  'Skin tone 2',
  'Skin tone 3',
  'Skin tone 4',
  'Skin tone 5',
  'Skin tone 6',
  'Skin tone 7',
  'Skin tone 8, deepest',
];
export const HAIR_COLOURS = ['#1B1B1B', '#3B2416', '#6B4226', '#A0461F', '#D9A441', '#9A9A9A', '#1C8174', '#D9667B'];
export const HAIR_NAMES = ['Black', 'Dark brown', 'Brown', 'Auburn', 'Blonde', 'Grey', 'Teal', 'Pink'];
export const BACKGROUNDS = ['#FFF1C7', '#CBEAE4', '#FBD8C4', '#E4DDF5', '#D8ECF7', '#F3E6CF', '#F5C242', '#B9D7C6'];
export const TOPS = ['#1C8174', '#C2410C', '#1B2240', '#F5C242', '#E5533D', '#7A5FC4', '#8DAA7B', '#F3E6CF'];
export const WRAPS = ['#C2410C', '#1C8174', '#7A5FC4', '#F5C242', '#E5533D', '#1B2240', '#D9667B', '#F3E6CF'];

/** Used only when nothing better is known; the API sends everyone's real face, or their plain one. */
export const START_FACE: Face = {
  skin: '#A0623A',
  face: 'round',
  eyes: 'dots',
  brows: 'soft',
  mouth: 'smile',
  cheeks: 'none',
  hair: 'curly',
  hair_colour: '#1B1B1B',
  glasses: 'none',
  beard: 'none',
  earrings: 'none',
  bg: '#FFF1C7',
  top: '#1C8174',
  wrap: '#C2410C',
};

const HEX = /^#[0-9A-Fa-f]{6}$/;
const COLOUR_PARTS: ColourPart[] = ['bg', 'top', 'skin', 'hair_colour', 'wrap'];

/** Any face-like value (from the API, a cache or an old app) as a whole, safe face: unknown values are dropped. */
export function toFace(raw: unknown, base: Face = START_FACE): Face {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = { ...base };
  for (const k of COLOUR_PARTS) if (typeof r[k] === 'string' && HEX.test(r[k])) out[k] = r[k];
  for (const k of Object.keys(FACE_CHOICES) as ChoicePart[]) {
    const v = r[k];
    if (typeof v === 'string' && (FACE_CHOICES[k] as readonly (readonly [string, string])[]).some(([id]) => id === v))
      out[k] = v;
  }
  return out as Face;
}

/** A random face, for Shuffle. Extras turn up now and then, not on every face. */
export function shuffleFace(rand: () => number = Math.random): Face {
  const one = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const id = <K extends ChoicePart>(k: K): Pick_<K> =>
    one(FACE_CHOICES[k] as readonly (readonly [string, string])[])[0] as Pick_<K>;
  return {
    skin: one(SKIN),
    face: id('face'),
    eyes: id('eyes'),
    brows: id('brows'),
    mouth: id('mouth'),
    cheeks: rand() < 0.6 ? 'none' : id('cheeks'),
    hair: id('hair'),
    hair_colour: rand() < 0.8 ? one(HAIR_COLOURS.slice(0, 4)) : one(HAIR_COLOURS),
    glasses: rand() < 0.7 ? 'none' : id('glasses'),
    beard: rand() < 0.7 ? 'none' : id('beard'),
    earrings: rand() < 0.6 ? 'none' : id('earrings'),
    bg: one(BACKGROUNDS),
    top: one(TOPS),
    wrap: one(WRAPS),
  };
}

// --- drawing, on a 200 x 200 face ----------------------------------------------------------------------------

export type Layer = { d: string; fill: string; stroke: string; sw: number; op: number };
export const INK = '#1B2240';

function circ(cx: number, cy: number, r: number) {
  return `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
}
function ell(cx: number, cy: number, rx: number, ry: number) {
  return `M${cx - rx} ${cy} a${rx} ${ry} 0 1 0 ${2 * rx} 0 a${rx} ${ry} 0 1 0 ${-2 * rx} 0 Z`;
}
function rrect(x: number, y: number, w: number, h: number, r: number) {
  return `M${x + r} ${y} H${x + w - r} Q${x + w} ${y} ${x + w} ${y + r} V${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} H${x + r} Q${x} ${y + h} ${x} ${y + h - r} V${y + r} Q${x} ${y} ${x + r} ${y} Z`;
}
const f1 = (n: number) => Math.round(n * 10) / 10;
/** One loc: a rounded rope from (x1, y1) to (x2, y2). */
function rope(x1: number, y1: number, x2: number, y2: number, w: number) {
  const len = Math.hypot(x2 - x1, y2 - y1),
    nx = ((-(y2 - y1) / len) * w) / 2,
    ny = (((x2 - x1) / len) * w) / 2,
    r = w / 2;
  return `M${f1(x1 + nx)} ${f1(y1 + ny)} L${f1(x2 + nx)} ${f1(y2 + ny)} A${r} ${r} 0 0 0 ${f1(x2 - nx)} ${f1(y2 - ny)} L${f1(x1 - nx)} ${f1(y1 - ny)} A${r} ${r} 0 0 0 ${f1(x1 + nx)} ${f1(y1 + ny)} Z`;
}
/** The soft ridges across a loc that tell it apart from a braid. */
function ridges(x1: number, y1: number, x2: number, y2: number, w: number) {
  const len = Math.hypot(x2 - x1, y2 - y1),
    nx = (-(y2 - y1) / len) * w * 0.32,
    ny = ((x2 - x1) / len) * w * 0.32,
    out: string[] = [];
  for (let t = 0.3; t < 0.95; t += 0.28) {
    const x = x1 + (x2 - x1) * t,
      y = y1 + (y2 - y1) * t;
    out.push(`M${f1(x + nx)} ${f1(y + ny)} L${f1(x - nx)} ${f1(y - ny)}`);
  }
  return out.join(' ');
}
const HALF = { round: 42, oval: 37, square: 40, heart: 40 } as const;
const L = (d: string, fill?: string, stroke?: string, sw?: number, op?: number): Layer => ({
  d,
  fill: fill || 'none',
  stroke: stroke || 'none',
  sw: sw || 0,
  op: op ?? 1,
});

/** The whole face as layers, back to front. */
export function drawFace(a: Face): Layer[] {
  const H = a.hair_colour,
    S = a.skin,
    out: Layer[] = [];
  const hw = HALF[a.face];
  const covered = a.hair === 'hijab';
  const browC =
    a.hair === 'bald' || a.hair === 'wrap' || covered || a.hair_colour === '#9A9A9A' || a.hair_colour === '#D9A441'
      ? '#3B2416'
      : H;

  // behind the head
  if (a.hair === 'afro') out.push(L(circ(100, 80, 64), H, INK, 3));
  if (a.hair === 'long') out.push(L(rrect(52, 44, 96, 118, 40), H, INK, 3));
  if (a.hair === 'bun') out.push(L(circ(100, 34, 17), H, INK, 3));
  // shoulders and top
  out.push(L('M28 204 C32 160 64 146 100 146 C136 146 168 160 172 204 Z', a.top, INK, 3));
  if (covered) out.push(L('M44 204 C38 140 46 54 100 34 C154 54 162 140 156 204 Z', a.wrap, INK, 3));
  const loc = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    out.push(L(rope(x1, y1, x2, y2, w), H, INK, 2.5));
    out.push(L(ridges(x1, y1, x2, y2, w), 'none', INK, 1.5, 0.45));
  };
  // locs that hang: to the jaw, or past the shoulders
  if (a.hair === 'locs')
    for (const [x, dx] of [
      [52, -4],
      [61, -2],
      [70, 0],
      [130, 0],
      [139, 2],
      [148, 4],
    ])
      loc(x, 64, x + dx, 128 - Math.abs(x - 100) * 0.1, 11);
  if (a.hair === 'locs_long')
    for (const [x, dx] of [
      [50, -2],
      [60, 0],
      [70, 0],
      [130, 0],
      [140, 0],
      [150, 2],
    ])
      loc(x, 64, x + dx, 172, 11);
  if (a.hair === 'braids') {
    for (const x of [56, 68, 132, 144]) {
      out.push(L(rrect(x - 4, 66, 8, 100, 4), H, INK, 2.5));
      out.push(L(circ(x, 168, 4.5), '#F5C242', INK, 2));
    }
  }
  // neck, ears, face
  if (!covered) {
    out.push(L(rrect(86, 116, 28, 40, 10), S, INK, 3));
    out.push(L('M86 150 Q100 162 114 150', 'none', INK, 3));
    out.push(L(circ(100 - hw + 1, 96, 9), S, INK, 3));
    out.push(L(circ(100 + hw - 1, 96, 9), S, INK, 3));
  }
  const faceD =
    a.face === 'round'
      ? ell(100, 92, 42, 44)
      : a.face === 'oval'
        ? ell(100, 92, 37, 47)
        : a.face === 'square'
          ? rrect(60, 48, 80, 90, 26)
          : 'M60 84 C60 56 78 46 100 46 C122 46 140 56 140 84 C140 112 122 136 100 138 C78 136 60 112 60 84 Z';
  out.push(L(faceD, S, INK, 3));
  if (covered) out.push(L('M66 144 Q100 162 134 144', 'none', INK, 2.5));

  // hair on top
  const cap = 'M58 86 C56 56 76 42 100 42 C124 42 144 56 142 86 C134 68 118 62 100 63 C82 62 66 68 58 86 Z';
  if (['short', 'locs', 'locs_long', 'locs_short', 'locs_up', 'braids', 'cornrows', 'bun'].includes(a.hair))
    out.push(L(cap, H, INK, 3));
  // short locs stand up and out from the crown
  if (a.hair === 'locs_short') {
    for (const deg of [-152, -132, -113, -96, -80, -63, -45, -28]) {
      const t = (deg * Math.PI) / 180,
        x1 = 100 + Math.cos(t) * 30,
        y1 = 80 + Math.sin(t) * 30;
      loc(x1, y1, 100 + Math.cos(t) * 54, 80 + Math.sin(t) * 52, 11);
    }
  }
  // locs gathered on top, spilling over
  if (a.hair === 'locs_up') {
    for (const [x2, y2] of [
      [66, 30],
      [78, 16],
      [94, 8],
      [108, 8],
      [123, 16],
      [135, 30],
    ])
      loc(100 + (x2 - 100) * 0.15, 40, x2, y2, 10);
    out.push(L(rrect(88, 36, 24, 9, 4.5), '#F5C242', INK, 2));
  }
  // an afro's hairline has no outline, so it reads as one shape with the hair behind
  if (a.hair === 'afro') out.push(L(cap, H));
  if (a.hair === 'long')
    out.push(
      L('M58 90 C54 54 78 40 104 42 C128 44 146 60 142 92 C130 66 112 60 92 62 C78 66 66 74 58 90 Z', H, INK, 3),
    );
  if (a.hair === 'fade')
    out.push(
      L(
        'M60 78 C62 56 80 46 100 46 C120 46 138 56 140 78 C126 66 114 62 100 62 C86 62 74 66 60 78 Z',
        H,
        'none',
        0,
        0.55,
      ),
    );
  if (a.hair === 'curly') {
    for (const [x, y] of [
      [62, 78],
      [70, 62],
      [84, 50],
      [100, 46],
      [116, 50],
      [130, 62],
      [138, 78],
    ])
      out.push(L(circ(x, y, 13), H, INK, 2.5));
  }
  if (a.hair === 'cornrows') {
    for (const x of [78, 92, 108, 122])
      out.push(L(`M${x} 66 Q${x + (x - 100) * 0.2} 52 ${100 + (x - 100) * 0.5} 44`, 'none', INK, 2));
  }
  if (a.hair === 'wrap') {
    out.push(L('M54 80 C48 40 78 22 104 24 C134 26 156 44 146 80 C128 64 72 62 54 80 Z', a.wrap, INK, 3));
    out.push(L('M92 30 C100 10 128 12 126 32 C118 26 104 26 92 30 Z', a.wrap, INK, 3));
    out.push(L('M66 64 Q100 50 134 64', 'none', INK, 2));
  }

  // brows, eyes, nose, cheeks
  const browW = a.brows === 'thick' ? 6 : 4;
  const brow =
    a.brows === 'straight'
      ? ['M78 79 L94 78', 'M106 78 L122 79']
      : a.brows === 'arched'
        ? ['M77 81 Q85 71 95 78', 'M105 78 Q115 71 123 81']
        : ['M78 80 Q86 74 94 79', 'M106 79 Q114 74 122 80'];
  for (const d of brow) out.push(L(d, 'none', browC, browW));
  if (a.eyes === 'dots') {
    out.push(L(circ(88, 91, 4.5), INK));
    out.push(L(circ(112, 91, 4.5), INK));
  }
  if (a.eyes === 'happy') {
    out.push(L('M82 93 Q88 85 94 93', 'none', INK, 3.5));
    out.push(L('M106 93 Q112 85 118 93', 'none', INK, 3.5));
  }
  if (a.eyes === 'calm') {
    out.push(L('M82 90 Q88 96 94 90', 'none', INK, 3.5));
    out.push(L('M106 90 Q112 96 118 90', 'none', INK, 3.5));
  }
  if (a.eyes === 'wide') {
    for (const x of [88, 112]) {
      out.push(L(ell(x, 91, 7, 6.5), '#FFFDF8', INK, 2.5));
      out.push(L(circ(x + 1, 92, 3.2), INK));
    }
  }
  out.push(L('M100 96 Q95 106 102 107', 'none', INK, 2.5));
  if (a.cheeks === 'blush') {
    out.push(L(circ(78, 108, 7), '#E5533D', 'none', 0, 0.28));
    out.push(L(circ(122, 108, 7), '#E5533D', 'none', 0, 0.28));
  }
  if (a.cheeks === 'freckles') {
    for (const [x, y] of [
      [80, 103],
      [85, 108],
      [77, 110],
      [120, 103],
      [115, 108],
      [123, 110],
    ])
      out.push(L(circ(x, y, 1.6), '#7E4A2A', 'none', 0, 0.8));
  }

  // facial hair, then the mouth over it
  if (a.beard === 'stubble')
    out.push(
      L(
        'M64 102 C66 128 82 140 100 140 C118 140 134 128 136 102 C128 120 116 126 100 126 C84 126 72 120 64 102 Z',
        H === '#1C8174' || H === '#D9667B' ? '#3B2416' : H,
        'none',
        0,
        0.35,
      ),
    );
  if (a.beard === 'beard')
    out.push(
      L(
        'M62 98 C62 132 80 146 100 146 C120 146 138 132 138 98 C130 118 118 124 100 124 C82 124 70 118 62 98 Z',
        H,
        INK,
        3,
      ),
    );
  if (a.beard === 'moustache' || a.beard === 'beard')
    out.push(L('M87 112 Q94 104 100 109 Q106 104 113 112 Q106 115 100 112 Q94 115 87 112 Z', H, INK, 2));
  const mouthY = a.beard === 'beard' ? 2 : 0;
  if (a.mouth === 'smile')
    out.push(L(`M89 ${117 + mouthY} Q100 ${126 + mouthY} 111 ${117 + mouthY}`, 'none', INK, 3.5));
  if (a.mouth === 'grin')
    out.push(L(`M87 ${115 + mouthY} Q100 ${132 + mouthY} 113 ${115 + mouthY} Z`, '#FFFDF8', INK, 3));
  if (a.mouth === 'neutral') out.push(L(`M91 ${119 + mouthY} L109 ${119 + mouthY}`, 'none', INK, 3.5));
  if (a.mouth === 'o') out.push(L(ell(100, 120 + mouthY, 5, 6), '#7E2D2D', INK, 2.5));

  // glasses and earrings
  if (a.glasses === 'round') {
    out.push(L(circ(88, 91, 12), '#FFFFFF', INK, 3, 0.25));
    out.push(L(circ(112, 91, 12), '#FFFFFF', INK, 3, 0.25));
    out.push(L(circ(88, 91, 12), 'none', INK, 3));
    out.push(L(circ(112, 91, 12), 'none', INK, 3));
  }
  if (a.glasses === 'square') {
    out.push(L(rrect(75, 81, 25, 20, 5), 'none', INK, 3));
    out.push(L(rrect(100, 81, 25, 20, 5), 'none', INK, 3));
  }
  if (!covered && a.earrings !== 'none') {
    for (const x of [100 - hw + 1, 100 + hw - 1])
      out.push(
        a.earrings === 'hoops' ? L(circ(x, 110, 6), 'none', '#E0A82E', 3.5) : L(circ(x, 105, 3.5), '#F5C242', INK, 1.5),
      );
  }
  return out;
}
