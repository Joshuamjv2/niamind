/**
 * Where you got up to in the feed: the time of the newest post you have been shown.
 * Kept on this device. Anything newer is "new"; the feed draws the caught-up line where new ends.
 */
const KEY = 'nm.feedSeenAt';

export function feedSeenAt(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Move the marker forward (never back), e.g. after the newest posts were shown. */
export function markFeedSeen(newest: string | undefined): void {
  if (!newest) return;
  try {
    const now = localStorage.getItem(KEY);
    if (!now || newest > now) localStorage.setItem(KEY, newest);
  } catch {
    /* private mode or storage full: the feed still works, it just can't remember */
  }
}

/** How many posts at the top are new: those posted after `since`. All of them when there is no marker yet. */
export function newCount(posts: { createdAt?: string }[], since: string | null): number {
  if (!since) return posts.length;
  const i = posts.findIndex((p) => !p.createdAt || p.createdAt <= since);
  return i === -1 ? posts.length : i;
}
