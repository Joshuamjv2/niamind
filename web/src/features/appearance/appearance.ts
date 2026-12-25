import { create } from 'zustand';
import { DEFAULT_APPEARANCE, fontById, parseAppearance, themeById, type Appearance } from './themes';

const KEY = 'niamind.appearance';

export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function save(a: Appearance) {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* private window or blocked storage: it still applies for this visit */
  }
}

/** Puts the theme's colours and the font set onto <html>. Called before the first paint, and on every change. */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  const t = themeById(a.theme);
  const f = fontById(a.font);
  for (const [k, v] of Object.entries(t.tokens)) root.style.setProperty(`--color-${k}`, v);
  root.style.setProperty('--font-display', f.display);
  root.style.setProperty('--font-body', f.body);
  root.style.setProperty('--font-hand', f.hand);
  root.style.colorScheme = t.dark ? 'dark' : 'light';
  root.dataset.theme = t.id;
  root.dataset.font = f.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.tokens.cream);
  try {
    localStorage.setItem('niamind.paper', t.tokens.cream); // boot.js paints it before the app's code arrives
  } catch {
    /* blocked storage: it opens in cream */
  }
}

type Store = Appearance & { set: (p: Partial<Pick<Appearance, 'theme' | 'font'>>) => void; reset: () => void };

export const useAppearance = create<Store>((set, get) => ({
  ...loadAppearance(),
  set: (p) => {
    const next = parseAppearance({ ...get(), ...p });
    save(next);
    applyAppearance(next);
    set(next);
  },
  reset: () => {
    save(DEFAULT_APPEARANCE);
    applyAppearance(DEFAULT_APPEARANCE);
    set(DEFAULT_APPEARANCE);
  },
}));
