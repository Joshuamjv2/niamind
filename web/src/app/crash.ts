import { isApiError } from '@/data/http/errors';
import { env } from '@/lib/env';

/**
 * Telling the Niamind team that the app broke: which screen, what kind of error, and where in the code. Never who
 * it happened to, and nothing anyone wrote: whatever is in quotes is taken out before it leaves the phone.
 */

let screen = () => '';
const told = new Set<string>();
const MOST = 5; // in one visit: something failing over and over is one problem, not hundreds

// a new version came out while the app was open, or the connection dropped: nothing for the team to fix
const EVERYDAY =
  /dynamically imported module|importing a module script|failed to fetch|load failed|networkerror|network connection|resizeobserver/i;
const EXPECTED = new Set(['AbortError', 'TimeoutError', 'NotAllowedError', 'CancelledError']);

export function tellTeam(error: unknown, crashed: boolean, on = screen()): void {
  if (!(error instanceof Error) || isApiError(error) || EXPECTED.has(error.name) || EVERYDAY.test(error.message))
    return;
  const message = error.message.replace(/["“`][^]*["”`]/g, '…').slice(0, 300);
  const key = `${on}|${error.name}|${message}`;
  if (told.has(key) || told.size >= MOST || env.useMocks) return;
  told.add(key);
  // the code's own lines only: an address can carry an id, or a word someone searched for
  const steps = (error.stack ?? '')
    .split('\n')
    .filter((l) => /assets\/|\/src\//.test(l))
    .slice(0, 10)
    .map((l) =>
      l
        .trim()
        .replace(/https?:\/\/[^/\s]+/g, '')
        .replace(/\?[^:)\s]*/g, ''),
    )
    .join('\n')
    .slice(0, 3000);
  void fetch(`${env.apiUrl}/v1/problems`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit', // not even who is signed in
    keepalive: true,
    body: JSON.stringify({
      crashed,
      screen: on.slice(0, 80),
      error: error.name.replace(/[^\w$. ]/g, '').slice(0, 60) || 'Error',
      message,
      steps,
    }),
  }).catch(() => undefined);
}

/** What fails without taking the screen down with it. `where`: the screen it happens on. */
export function watchForProblems(where: () => string): void {
  screen = where;
  // a browser extension's own errors aren't ours
  const ours = (e: unknown) => e instanceof Error && /assets\/|\/src\//.test(e.stack ?? '');
  window.addEventListener('error', (e) => ours(e.error) && tellTeam(e.error, false));
  window.addEventListener('unhandledrejection', (e) => ours(e.reason) && tellTeam(e.reason, false));
}

/** For tests. */
export const forgetTold = () => told.clear();
