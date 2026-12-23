import { env } from '@/lib/env';
import { confirmFirst } from './confirmFirst';
import { ApiError } from './errors';
import { FRESH_ENOUGH_MS, refreshAccessToken } from './refresh';
import { getAccessToken, msUntilExpiry, notifySessionLost } from './session';

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON, or a Blob sent as it is (with its own type), e.g. a voice recording */
  body?: unknown;
  /** required (default): needs a signed-in person. none: public endpoint, sends no token. */
  auth?: 'required' | 'none';
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export async function ensureToken(): Promise<string | null> {
  if (getAccessToken() && msUntilExpiry() > FRESH_ENOUGH_MS) return getAccessToken();
  const out = await refreshAccessToken(); // also covers "no token yet" (e.g. right after a reload)
  if (out.status === 'expired') {
    notifySessionLost();
    return null;
  }
  return getAccessToken();
}

async function parseError(r: Response): Promise<ApiError> {
  try {
    const j = (await r.json()) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } };
    if (j.error)
      return new ApiError(
        r.status,
        j.error.code ?? 'error',
        j.error.message ?? 'Something went wrong.',
        j.error.details,
      );
  } catch {
    /* not JSON: a proxy error page, say */
  }
  return new ApiError(r.status, r.status >= 500 ? 'server_error' : 'error', 'Something went wrong. Please try again.');
}

async function send(path: string, o: Options, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', ...o.headers };
  const raw = o.body instanceof Blob;
  if (o.body !== undefined)
    headers['Content-Type'] = raw ? (o.body as Blob).type || 'application/octet-stream' : 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const timeout = AbortSignal.timeout(o.timeoutMs ?? 20_000);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  try {
    return await fetch(`${env.apiUrl}${path}`, {
      method: o.method ?? 'GET',
      headers,
      body: o.body === undefined ? undefined : raw ? (o.body as Blob) : JSON.stringify(o.body),
      credentials: 'include', // the refresh cookie (it is only sent to /v1/auth)
      signal,
    });
  } catch (e) {
    if (o.signal?.aborted) throw e;
    throw new ApiError(0, 'network', "We couldn't reach Niamind. Please check your connection and try again.");
  }
}

/** Call the API and get its raw answer. Adds the token, refreshes it before it runs out, and retries once on a 401. */
async function request(path: string, o: Options): Promise<Response> {
  const needsAuth = (o.auth ?? 'required') === 'required';
  let token: string | null = null;
  if (needsAuth) {
    token = await ensureToken();
    if (!token) throw new ApiError(401, 'unauthenticated', 'Please sign in again.');
  }

  let r = await send(path, o, token);
  if (r.status === 401 && needsAuth) {
    // "that's not your password" is an answer, not the end of the session
    const said = await parseError(r.clone());
    if (said.code === 'invalid_credentials') throw said;
    const out = await refreshAccessToken({ force: true });
    if (out.status === 'expired') {
      notifySessionLost();
      throw new ApiError(401, 'unauthenticated', 'Please sign in again.');
    }
    if (out.status === 'unavailable')
      throw new ApiError(0, 'network', "We couldn't reach Niamind. Please try again in a moment.");
    r = await send(path, o, getAccessToken());
    if (r.status === 401) {
      notifySessionLost();
      throw await parseError(r);
    }
  }
  if (r.status === 403) {
    const said = await parseError(r.clone());
    if (said.code !== 'confirm_email' || !(await confirmFirst(path))) throw said;
    r = await send(path, o, await ensureToken());
  }
  if (!r.ok) throw await parseError(r);
  return r;
}

/** Call the API for JSON. */
export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const r = await request(path, o);
  if (r.status === 204) return undefined as T;
  return (await r.json()) as T;
}

/** Call the API for a file's bytes (a locked recording from your journal). */
export async function apiBytes(path: string, o: Options = {}): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await request(path, { timeoutMs: 180_000, ...o })).arrayBuffer());
}
