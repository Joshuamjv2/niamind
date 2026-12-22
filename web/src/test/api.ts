import { http, HttpResponse } from 'msw';
import type { ApiUser, AuthResponse } from '@/data/api/dto';

export const API = 'http://localhost:8000';

export const USER: ApiUser = {
  id: 'u1',
  email: 'quiet@example.com',
  email_verified: true,
  handle: 'quiet_fox',
  display_name: 'Quiet Fox',
  timezone: 'Africa/Kampala',
  created_at: '2026-12-01T00:00:00Z',
  profile: { bio: '', about: '', avatar_drawn: null },
};

export function authBody(over: Partial<AuthResponse> = {}, user: Partial<ApiUser> = {}): AuthResponse {
  return { access_token: 'tok-1', token_type: 'bearer', expires_in: 900, user: { ...USER, ...user }, ...over };
}

export function apiError(status: number, code: string, message = 'nope', details: Record<string, unknown> = {}) {
  return HttpResponse.json({ error: { code, message, details } }, { status });
}

/** Answers for "this person is signed in": the refresh cookie is valid and /me works. */
export const signedInHandlers = (user: Partial<ApiUser> = {}) => [
  http.post(`${API}/v1/auth/refresh`, () => HttpResponse.json(authBody({}, user))),
  http.get(`${API}/v1/me`, () => HttpResponse.json({ ...USER, ...user })),
  http.get(`${API}/v1/auth/oauth/providers`, () => HttpResponse.json([])),
  http.get(`${API}/v1/auth/sessions`, () =>
    HttpResponse.json([
      { id: 's1', name: 'Safari on iPhone', kind: 'phone', last_at: new Date().toISOString(), here: true },
    ]),
  ),
  // on the team: two-step sign-in is on, and this session gave its code
  http.get(`${API}/v1/auth/two-step`, () => HttpResponse.json({ on: true, open: true, codes_left: 10 })),
];

/** "Not signed in": the refresh cookie is missing or dead. */
export const signedOutHandlers = () => [
  http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'unauthenticated', 'Please sign in again.')),
  http.get(`${API}/v1/auth/oauth/providers`, () => HttpResponse.json([])),
];
