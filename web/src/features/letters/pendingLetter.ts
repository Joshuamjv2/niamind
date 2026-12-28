/** They read a letter from a link and chose to join: remember which (for a day), so signing up ends at the reply. */
const KEY = 'nm-letter';
const DAY = 24 * 60 * 60 * 1000;

export function rememberLetter(code: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* private mode: they can open the link again */
  }
}

export function pendingLetter(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: unknown; at?: unknown } | null;
    if (v && typeof v.code === 'string' && /^[\w-]{4,80}$/.test(v.code) && Date.now() - Number(v.at) < DAY)
      return v.code;
  } catch {
    /* nothing remembered */
  }
  return null;
}

export function forgetLetter() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
}
