import { env } from '@/lib/env';
import { broadcast, withLock } from './crossTab';
import { getAccessToken, getExpiry, msUntilExpiry, notifySessionLost, setAccessToken } from './session';
import type { AuthResponse, ApiUser } from '../api/dto';

export type RefreshOutcome =
  | { status: 'ok'; user?: ApiUser } // we have a fresh token
  | { status: 'expired' } // the server says the sign-in is over: sign out
  | { status: 'unavailable' }; // offline or server trouble: keep the person signed in, try again later

/** A token with less than this left is treated as stale. */
export const FRESH_ENOUGH_MS = 20_000;

let inflight: Promise<RefreshOutcome> | null = null;

/**
 * Get a new access token using the refresh cookie.
 * - Single flight: ten requests that find the token expired cause ONE refresh call, not ten.
 * - One tab at a time (Web Locks): the refresh token rotates on every use, and two tabs presenting the same
 *   old one would look like theft and sign the person out.
 * - If another tab refreshed while we waited for our turn, its token is used and no call is made.
 */
export function refreshAccessToken(options: { force?: boolean; minLifeMs?: number } = {}): Promise<RefreshOutcome> {
  inflight ??= withLock('niamind-refresh', () =>
    run(options.force === true, options.minLifeMs ?? FRESH_ENOUGH_MS),
  ).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** `minLifeMs`: if the token we hold has more life than this, it is good enough and nothing is sent. */
async function run(force: boolean, minLifeMs: number): Promise<RefreshOutcome> {
  if (!force && getAccessToken() && msUntilExpiry() > minLifeMs) return { status: 'ok' };
  try {
    const r = await fetch(`${env.apiUrl}/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000), // everything else waits for this: it can't hang (a phone waking up, say)
    });
    if (r.status === 401 || r.status === 403) {
      notifySessionLost(); // also covers the background refresh, which has no caller to tell
      return { status: 'expired' };
    }
    if (!r.ok) return { status: 'unavailable' };
    const body = (await r.json()) as AuthResponse;
    setAccessToken(body.access_token, body.expires_in);
    broadcast({ type: 'token', token: body.access_token, expiresAt: getExpiry() });
    return { status: 'ok', user: body.user };
  } catch {
    return { status: 'unavailable' };
  }
}

/** Used by tests to forget a refresh that never finished. */
export function resetRefreshState(): void {
  inflight = null;
}
