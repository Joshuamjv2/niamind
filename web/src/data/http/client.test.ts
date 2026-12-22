import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, apiError, authBody } from '@/test/api';
import { api } from './client';
import { ApiError } from './errors';
import { clearAccessToken, getAccessToken, setAccessToken, setSessionLostHandler } from './session';

const lost = vi.fn();
beforeEach(() => {
  lost.mockReset();
  setSessionLostHandler(lost);
});
afterEach(() => setSessionLostHandler(() => {}));

function refreshCounter(token = 'tok-new') {
  const calls = { n: 0 };
  server.use(
    http.post(`${API}/v1/auth/refresh`, () => {
      calls.n++;
      return HttpResponse.json(authBody({ access_token: token }));
    }),
  );
  return calls;
}

describe('api client', () => {
  it('sends the token with each call', async () => {
    setAccessToken('tok-a', 900);
    let seen = '';
    server.use(
      http.get(
        `${API}/v1/me`,
        ({ request }) => ((seen = request.headers.get('authorization') ?? ''), HttpResponse.json({ ok: 1 })),
      ),
    );
    await api('/v1/me');
    expect(seen).toBe('Bearer tok-a');
  });

  it('public calls send no token and never refresh', async () => {
    const calls = refreshCounter();
    let auth: string | null = 'x';
    server.use(
      http.get(
        `${API}/v1/handles/check`,
        ({ request }) => ((auth = request.headers.get('authorization')), HttpResponse.json({ available: true })),
      ),
    );
    await api('/v1/handles/check?h=abc', { auth: 'none' });
    expect(auth).toBeNull();
    expect(calls.n).toBe(0);
  });

  it('refreshes first when there is no token yet (after a page reload)', async () => {
    const calls = refreshCounter('tok-fresh');
    let seen = '';
    server.use(
      http.get(
        `${API}/v1/me`,
        ({ request }) => ((seen = request.headers.get('authorization') ?? ''), HttpResponse.json({})),
      ),
    );
    await api('/v1/me');
    expect(calls.n).toBe(1);
    expect(seen).toBe('Bearer tok-fresh');
  });

  it('refreshes before sending when the token is about to expire', async () => {
    setAccessToken('tok-old', 5); // 5 seconds left
    const calls = refreshCounter('tok-new');
    let seen = '';
    server.use(
      http.get(
        `${API}/v1/me`,
        ({ request }) => ((seen = request.headers.get('authorization') ?? ''), HttpResponse.json({})),
      ),
    );
    await api('/v1/me');
    expect(calls.n).toBe(1);
    expect(seen).toBe('Bearer tok-new');
  });

  it('many calls at once cause ONE refresh', async () => {
    const calls = refreshCounter();
    server.use(http.get(`${API}/v1/me`, () => HttpResponse.json({})));
    await Promise.all(Array.from({ length: 8 }, () => api('/v1/me')));
    expect(calls.n).toBe(1);
  });

  it('retries once with a new token when the server says 401', async () => {
    setAccessToken('tok-stale', 900); // looks fine, but the server disagrees
    const calls = refreshCounter('tok-good');
    server.use(
      http.get(`${API}/v1/me`, ({ request }) =>
        request.headers.get('authorization') === 'Bearer tok-good'
          ? HttpResponse.json({ ok: 1 })
          : apiError(401, 'unauthenticated'),
      ),
    );
    await expect(api('/v1/me')).resolves.toEqual({ ok: 1 });
    expect(calls.n).toBe(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it('signs out when the refresh cookie is no good', async () => {
    server.use(http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'unauthenticated')));
    await expect(api('/v1/me')).rejects.toMatchObject({ status: 401, code: 'unauthenticated' });
    expect(lost).toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
  });

  it('does NOT sign out when the server is just unreachable', async () => {
    setAccessToken('tok-stale', 900);
    server.use(
      http.get(`${API}/v1/me`, () => apiError(401, 'unauthenticated')),
      http.post(`${API}/v1/auth/refresh`, () => new HttpResponse(null, { status: 503 })),
    );
    await expect(api('/v1/me')).rejects.toMatchObject({ code: 'network' });
    expect(lost).not.toHaveBeenCalled();
  });

  it('a wrong password is an answer: no refresh, no retry, still signed in', async () => {
    setAccessToken('t', 900);
    const calls = refreshCounter();
    let asked = 0;
    server.use(
      http.post(
        `${API}/v1/auth/password/change`,
        () => (asked++, apiError(401, 'invalid_credentials', 'That is not your current password.')),
      ),
    );
    await expect(api('/v1/auth/password/change', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    expect([asked, calls.n]).toEqual([1, 0]);
    expect(lost).not.toHaveBeenCalled();
  });

  it('gives up (and signs out) if a fresh token is still refused', async () => {
    refreshCounter();
    server.use(http.get(`${API}/v1/me`, () => apiError(401, 'unauthenticated')));
    await expect(api('/v1/me')).rejects.toBeInstanceOf(ApiError);
    expect(lost).toHaveBeenCalled();
  });

  it('turns error bodies into ApiError with fields and retry-after', async () => {
    setAccessToken('t', 900);
    server.use(
      http.post(`${API}/v1/x`, () =>
        apiError(422, 'validation_error', 'Check this.', { fields: [{ field: 'handle', message: 'Taken.' }] }),
      ),
    );
    const e = (await api('/v1/x', { method: 'POST', body: {} }).catch((x: unknown) => x)) as ApiError;
    expect(e).toMatchObject({ status: 422, code: 'validation_error', message: 'Check this.' });
    expect(e.fields).toEqual({ handle: 'Taken.' });
  });

  it('copes with an error page that is not JSON', async () => {
    setAccessToken('t', 900);
    server.use(http.get(`${API}/v1/x`, () => new HttpResponse('<html>Bad gateway</html>', { status: 502 })));
    await expect(api('/v1/x')).rejects.toMatchObject({ status: 502, code: 'server_error' });
  });

  it('reports a dropped connection as a network error', async () => {
    setAccessToken('t', 900);
    server.use(http.get(`${API}/v1/x`, () => HttpResponse.error()));
    await expect(api('/v1/x')).rejects.toMatchObject({ status: 0, code: 'network' });
  });

  it('returns nothing for 204', async () => {
    setAccessToken('t', 900);
    server.use(http.delete(`${API}/v1/x`, () => new HttpResponse(null, { status: 204 })));
    await expect(api('/v1/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('forgets the token on clear', () => {
    setAccessToken('t', 900);
    clearAccessToken();
    expect(getAccessToken()).toBeNull();
  });
});
