/**
 * Someone tapped Join on a space's public page but wasn't signed in yet. Remember which space (for a day),
 * so once they've signed up or signed in they land on it instead of somewhere generic.
 */
const KEY = 'nm-join';
const DAY = 24 * 60 * 60 * 1000;

export function rememberJoin(slug: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ slug, at: Date.now() }));
  } catch {
    /* private mode: they'll find the space themselves */
  }
}

export function pendingJoin(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { slug?: unknown; at?: unknown } | null;
    if (
      v &&
      typeof v.slug === 'string' &&
      typeof v.at === 'number' &&
      Date.now() - v.at < DAY &&
      /^[a-z0-9-]{1,80}$/.test(v.slug)
    )
      return v.slug;
  } catch {
    /* nothing remembered */
  }
  forgetJoin();
  return null;
}

export function forgetJoin() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
}
