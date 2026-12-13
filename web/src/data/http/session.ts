/**
 * The access token lives here, in memory only. Never localStorage: a script injected into the page could
 * read that. The long-lived part (the refresh token) is an httpOnly cookie the page cannot see at all.
 * A page reload therefore starts with no token and asks the server for one (see refresh.ts).
 */
type Listener = (token: string | null) => void;

let token: string | null = null;
let expiresAt = 0; // epoch ms
const listeners = new Set<Listener>();

export function getAccessToken(): string | null {
  return token;
}

/** Milliseconds until the token expires (negative: already expired; Infinity: no token needs refresh logic). */
export function msUntilExpiry(now = Date.now()): number {
  return token ? expiresAt - now : -1;
}

export function setAccessToken(next: string, expiresInSeconds: number, now = Date.now()): void {
  token = next;
  expiresAt = now + expiresInSeconds * 1000;
  listeners.forEach((l) => l(token));
}

/** Set from another tab's broadcast, with an absolute expiry. */
export function setAccessTokenUntil(next: string, until: number): void {
  token = next;
  expiresAt = until;
  listeners.forEach((l) => l(token));
}

export function getExpiry(): number {
  return expiresAt;
}

export function clearAccessToken(): void {
  token = null;
  expiresAt = 0;
  listeners.forEach((l) => l(null));
}

export function onTokenChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

type SessionLostHandler = () => void;
let sessionLost: SessionLostHandler = () => {};

/** The auth store registers here, so the HTTP layer can say "this person is signed out" without importing it. */
export function setSessionLostHandler(h: SessionLostHandler): void {
  sessionLost = h;
}

export function notifySessionLost(): void {
  sessionLost();
}
