import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, USER, apiError, authBody, signedInHandlers, signedOutHandlers } from '@/test/api';
import { getAccessToken } from '@/data/http/session';
import { resetRefreshState } from '@/data/http/refresh';
import { notifySessionLost } from '@/data/http/session';
import { startAuthSync, useAuth } from './store';

describe('auth store', () => {
  it('starts as "loading" and becomes signed in when the cookie is good', async () => {
    server.use(...signedInHandlers());
    expect(useAuth.getState().status).toBe('loading');
    await useAuth.getState().bootstrap();
    expect(useAuth.getState().status).toBe('signedIn');
    expect(useAuth.getState().user?.handle).toBe('quiet_fox');
    expect(getAccessToken()).toBe('tok-1');
  });

  it('is signed out when there is no valid cookie', async () => {
    server.use(...signedOutHandlers());
    await useAuth.getState().bootstrap();
    expect(useAuth.getState()).toMatchObject({ status: 'signedOut', user: null });
  });

  it('is "unreachable" (not signed out) when the server is down at start', async () => {
    server.use(http.post(`${API}/v1/auth/refresh`, () => new HttpResponse(null, { status: 503 })));
    await useAuth.getState().bootstrap();
    expect(useAuth.getState().status).toBe('unreachable');
    server.use(...signedInHandlers());
    resetRefreshState();
    await useAuth.getState().retry();
    expect(useAuth.getState().status).toBe('signedIn');
  });

  it('bootstraps only once however many routes ask', async () => {
    let n = 0;
    server.use(http.post(`${API}/v1/auth/refresh`, () => (n++, HttpResponse.json(authBody()))));
    await Promise.all([useAuth.getState().bootstrap(), useAuth.getState().bootstrap(), useAuth.getState().bootstrap()]);
    expect(n).toBe(1);
  });

  it('accepting a session stores the token and the person', () => {
    useAuth.getState().acceptSession(authBody({ access_token: 'tok-9' }));
    expect(getAccessToken()).toBe('tok-9');
    expect(useAuth.getState().status).toBe('signedIn');
  });

  it('signing out tells the server and forgets everything, even if the server is unreachable', async () => {
    useAuth.getState().acceptSession(authBody());
    let called = false;
    server.use(http.post(`${API}/v1/auth/logout`, () => ((called = true), new HttpResponse(null, { status: 204 }))));
    await useAuth.getState().signOut();
    expect(called).toBe(true);
    expect(getAccessToken()).toBeNull();
    expect(useAuth.getState()).toMatchObject({ status: 'signedOut', user: null });

    useAuth.getState().acceptSession(authBody());
    server.use(http.post(`${API}/v1/auth/logout`, () => HttpResponse.error()));
    await useAuth.getState().signOut();
    expect(useAuth.getState().status).toBe('signedOut');
  });

  it('"sign out everywhere" only signs out here if the server agreed', async () => {
    useAuth.getState().acceptSession(authBody());
    server.use(http.post(`${API}/v1/auth/logout-all`, () => apiError(500, 'server_error')));
    await expect(useAuth.getState().signOutEverywhere()).rejects.toBeTruthy();
    expect(useAuth.getState().status).toBe('signedIn');
    server.use(http.post(`${API}/v1/auth/logout-all`, () => new HttpResponse(null, { status: 204 })));
    await useAuth.getState().signOutEverywhere();
    expect(useAuth.getState().status).toBe('signedOut');
  });

  it('a lost session (refresh refused) signs out', () => {
    const stop = startAuthSync();
    useAuth.getState().acceptSession(authBody());
    notifySessionLost();
    expect(useAuth.getState().status).toBe('signedOut');
    stop();
  });

  it('keeps the user from /me when the refresh answer has none', async () => {
    server.use(http.post(`${API}/v1/auth/refresh`, () => HttpResponse.json({ ...authBody(), user: undefined })), http.get(`${API}/v1/me`, () => HttpResponse.json(USER)));
    await useAuth.getState().bootstrap();
    expect(useAuth.getState().user?.email).toBe('quiet@example.com');
  });
});
