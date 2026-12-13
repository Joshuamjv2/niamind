import { refreshAccessToken } from './refresh';
import { getAccessToken, msUntilExpiry, onTokenChange } from './session';

/** Refresh this long before the token runs out, so people never meet an expired one. */
export const REFRESH_AHEAD_MS = 60_000;
const MIN_DELAY_MS = 5_000;
/** The timer fires between REFRESH_AHEAD and this much before expiry (random spread). */
const LEAD_MS = REFRESH_AHEAD_MS + 10_000;

/**
 * Keeps the access token fresh while the app is open:
 * - a timer fires about a minute before expiry (with a little random spread so tabs do not all fire together);
 * - nothing is refreshed while the tab is hidden (browsers slow timers there anyway); when the person
 *   comes back, or the phone gets its connection back, it refreshes right away if the token is close to expiry.
 * Returns a function that stops it.
 */
export function startKeepAlive(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const refreshIfClose = () => {
    if (!getAccessToken()) return;
    // minLifeMs: if another tab already made a fresh token, ours is replaced by theirs and nothing is sent
    if (msUntilExpiry() <= LEAD_MS) void refreshAccessToken({ minLifeMs: LEAD_MS });
  };

  const schedule = () => {
    clearTimeout(timer);
    if (!getAccessToken()) return;
    const jitter = Math.random() * 10_000;
    const delay = Math.max(MIN_DELAY_MS, msUntilExpiry() - REFRESH_AHEAD_MS - jitter);
    timer = setTimeout(() => {
      if (typeof document !== 'undefined' && document.hidden) return; // the visibility handler takes over
      refreshIfClose();
    }, delay);
  };

  const onVisible = () => {
    if (document.hidden) return;
    refreshIfClose();
    schedule(); // the timer may have fired while hidden and done nothing
  };

  const stopListening = onTokenChange(schedule);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', refreshIfClose);
  schedule();

  return () => {
    clearTimeout(timer);
    stopListening();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', refreshIfClose);
  };
}
