import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, authBody } from '@/test/api';
import { startKeepAlive } from './keepalive';
import { clearAccessToken, setAccessToken } from './session';

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
}

describe('keep alive', () => {
  let calls = 0;
  let stop = () => {};
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    calls = 0;
    setHidden(false);
    server.use(
      http.post(`${API}/v1/auth/refresh`, () => {
        calls++;
        return HttpResponse.json(authBody({ access_token: 'tok-' + calls }));
      }),
    );
  });
  afterEach(() => {
    stop();
    clearAccessToken();
    setHidden(false);
    vi.useRealTimers();
  });

  it('refreshes about a minute before the token runs out, not before', async () => {
    setAccessToken('tok-0', 900);
    stop = startKeepAlive();
    await vi.advanceTimersByTimeAsync(13 * 60_000); // 13:00, the earliest it could fire is 13:50
    expect(calls).toBe(0);
    await vi.advanceTimersByTimeAsync(61_000); // 14:01
    expect(calls).toBe(1);
  });

  it('keeps going: the new token gets its own timer', async () => {
    setAccessToken('tok-0', 900);
    stop = startKeepAlive();
    await vi.advanceTimersByTimeAsync(14 * 60_000 + 1000);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(14 * 60_000 + 1000);
    expect(calls).toBe(2);
  });

  it('does nothing while the tab is hidden, and catches up when it is shown again', async () => {
    setAccessToken('tok-0', 900);
    stop = startKeepAlive();
    setHidden(true);
    await vi.advanceTimersByTimeAsync(14 * 60_000 + 5000);
    expect(calls).toBe(0);
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toBe(1);
  });

  it('refreshes when the phone gets its connection back and the token is close to expiry', async () => {
    setAccessToken('tok-0', 40);
    stop = startKeepAlive();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toBe(1);
  });

  it('stays quiet when nobody is signed in, and stops when told to', async () => {
    stop = startKeepAlive();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(calls).toBe(0);
    setAccessToken('tok-0', 900);
    stop();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(calls).toBe(0);
  });
});
