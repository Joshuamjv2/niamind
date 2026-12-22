/**
 * Tabs of the same browser share one refresh cookie but not memory. These messages keep them in step:
 * a fresh token made in one tab is handed to the others (so they do not all refresh), and signing out
 * in one tab signs out all of them. Same-origin only; nothing leaves the browser.
 */
export type TabMessage = { type: 'token'; token: string; expiresAt: number } | { type: 'signed_out' };

const NAME = 'niamind-auth';
let channel: BroadcastChannel | null = null;

function ch(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === 'undefined') return null;
  channel = new BroadcastChannel(NAME);
  return channel;
}

export function broadcast(msg: TabMessage): void {
  ch()?.postMessage(msg);
}

export function listen(handler: (msg: TabMessage) => void): () => void {
  const c = ch();
  if (!c) return () => {};
  const fn = (e: MessageEvent<TabMessage>) => {
    const m = e.data;
    if (
      m &&
      (m.type === 'signed_out' ||
        (m.type === 'token' && typeof m.token === 'string' && typeof m.expiresAt === 'number'))
    )
      handler(m);
  };
  c.addEventListener('message', fn);
  return () => c.removeEventListener('message', fn);
}

/** For tests. */
export function closeChannel(): void {
  channel?.close();
  channel = null;
}

/** Run `fn` while holding a lock shared by all tabs (so only one refreshes at a time). */
export async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return fn();
  return locks.request(name, fn);
}
