import { QueryClient } from '@tanstack/react-query';
import { qk } from './api';

vi.mock('./http/client', () => ({ ensureToken: async () => 'tok' }));

class FakeSocket {
  static last: FakeSocket | null = null;
  static OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.last = this;
    setTimeout(() => this.onopen?.(), 0);
  }
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.onclose?.();
  }
  say(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

describe('the live connection', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(async () => {
    const { stopLive } = await import('./live');
    stopLive();
    vi.unstubAllGlobals();
  });

  it('signs in, then refreshes exactly what the server says changed', async () => {
    const { startLive, useLive } = await import('./live');
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    startLive(qc);
    await vi.waitFor(() => expect(FakeSocket.last?.sent[0]).toBe(JSON.stringify({ t: 'auth', token: 'tok' })));
    expect(FakeSocket.last!.url).toMatch(/^ws:\/\/.*\/v1\/live$/);

    FakeSocket.last!.say({ t: 'ready' });
    expect(useLive.getState().on).toBe(true);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled()); // catching up after connecting
    spy.mockClear();

    FakeSocket.last!.say({ t: 'room', id: 'r1' });
    FakeSocket.last!.say({ t: 'room', id: 'r1' }); // a burst is one refresh
    FakeSocket.last!.say({ t: 'me', what: 'circle' });
    // rooms and posts in spaces you're not in are none of your app's business
    qc.setQueryData(qk.spaces, [{ id: 'night' }]);
    FakeSocket.last!.say({ t: 'rooms', ids: ['r9'], spaces: ['chess'] });
    FakeSocket.last!.say({ t: 'feed', space: 'chess' });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy).toHaveBeenCalledWith({ queryKey: [...qk.room('r1')] });
    expect(spy).toHaveBeenCalledWith({ queryKey: [...qk.circle] });
    FakeSocket.last!.say({ t: 'rooms', ids: ['r9'], spaces: ['night'] });
    await vi.waitFor(() => expect(spy).toHaveBeenLastCalledWith({ queryKey: [...qk.rooms] }), 7_000);
  });

  it('when the connection drops, screens go back to asking on their own, and it tries again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { startLive, useLive } = await import('./live');
    startLive(new QueryClient());
    await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1));
    const first = FakeSocket.last!;
    first.say({ t: 'ready' });
    first.close();
    expect(useLive.getState().on).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.waitFor(() => expect(FakeSocket.last).not.toBe(first));
    vi.useRealTimers();
  });
});
