/**
 * Something half-written (a letter, a post, a note), kept in this browser until it's sent, so closing the app or a
 * phone tidying it away loses nothing. One per kind and person; gone after three days, or when they sign out.
 */
const PREFIX = 'niamind.half.';
const KEEP = 3 * 24 * 3600_000;
const key = (user: string, kind: string) => `${PREFIX}${user}.${kind}`;

type Kept<T> = { at: number; v: T };
function read<T>(k: string): Kept<T> | null {
  try {
    const kept = JSON.parse(localStorage.getItem(k) ?? 'null') as Kept<T> | null;
    if (kept && Date.now() - kept.at < KEEP) return kept;
    if (kept) localStorage.removeItem(k);
  } catch {
    /* unreadable, or storage is off */
  }
  return null;
}

export const half = {
  get: <T>(user: string | undefined, kind: string): T | null => (user ? (read<T>(key(user, kind))?.v ?? null) : null),
  /** The newest of a family of kinds ("letter."…). */
  newest<T>(user: string | undefined, family: string): T | null {
    if (!user) return null;
    try {
      const all = Object.keys(localStorage)
        .filter((k) => k.startsWith(key(user, family)))
        .map((k) => read<T>(k))
        .filter((x) => !!x);
      return all.sort((a, b) => b.at - a.at)[0]?.v ?? null;
    } catch {
      return null;
    }
  },
  put<T>(user: string | undefined, kind: string, v: T): void {
    if (!user) return;
    try {
      localStorage.setItem(key(user, kind), JSON.stringify({ at: Date.now(), v }));
    } catch {
      /* full or off: it's still on the screen */
    }
  },
  drop(user: string | undefined, kind: string): void {
    if (!user) return;
    try {
      localStorage.removeItem(key(user, kind));
    } catch {
      /* off */
    }
  },
  /** They signed out: nothing they were writing stays on this device. */
  forget(user: string | undefined): void {
    if (!user) return;
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(`${PREFIX}${user}.`)) localStorage.removeItem(k);
    } catch {
      /* off */
    }
  },
};
