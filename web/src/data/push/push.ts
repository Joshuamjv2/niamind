import { create } from 'zustand';
import { api as call } from '@/data/http/client';
import { env } from '@/lib/env';
import { browser, type Address } from './browser';

/** Notifications on this device: a letter that has arrived, a friend request. On or off here, whatever other devices do. */

type Choices = { quiet: boolean; hide: boolean };
type Saved = Choices & { user: string };
type State = Choices & {
  /** what the server signs with. null: it doesn't send notifications, so nothing is offered. undefined: not known yet. */
  key: string | null | undefined;
  on: boolean;
};
const START: State = { key: undefined, on: false, quiet: true, hide: false };
export const usePush = create<State>(() => START);
const set = usePush.setState;

export const pushApi = {
  key: async () => (env.mockData ? 'BA' : (await call<{ key: string | null }>('/v1/push')).key),
  on: async (a: Address, c: Choices) =>
    env.mockData
      ? undefined
      : call<void>('/v1/push/device', { method: 'PUT', body: { ...a, quiet: c.quiet, hide_names: c.hide } }),
  off: async (endpoint: string) =>
    env.mockData ? undefined : call<void>('/v1/push/device/off', { method: 'POST', body: { endpoint } }),
};

const SAVED = 'niamind.push';
const read = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? 'null') as Saved | null;
  } catch {
    return null;
  }
};
const write = (s: Saved | null) => {
  try {
    if (s) localStorage.setItem(SAVED, JSON.stringify(s));
    else localStorage.removeItem(SAVED);
  } catch {
    /* storage is off: it simply won't be remembered */
  }
};

/** Things we ask only once on this device. True the first time. */
export function firstTime(what: 'letter' | 'home' | 'move', user: string): boolean {
  const k = `niamind.push.asked.${what}.${user}`;
  try {
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, '1');
    return true;
  } catch {
    return false; // can't remember asking, so don't
  }
}

/** Straight from a tap. `no`: they closed the box or said no; `blocked`: the browser won't ask again. */
export async function pushOn(user: string): Promise<'on' | 'no' | 'blocked'> {
  const answer = await browser.ask();
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'no';
  const { quiet, hide } = usePush.getState();
  const key = usePush.getState().key ?? (await pushApi.key());
  if (!key) throw new Error('off');
  await pushApi.on(await browser.address(key), { quiet, hide });
  write({ user, quiet, hide });
  set({ on: true, key });
  return 'on';
}

export async function pushOff(): Promise<void> {
  write(null);
  set({ on: false });
  const was = await browser.forget();
  if (was) await pushApi.off(was).catch(() => {}); // its address is already dead: the server forgets it at the next try
}

export async function setChoices(user: string, c: Partial<Choices>): Promise<void> {
  const { key, quiet, hide } = usePush.getState();
  const now = { quiet, hide, ...c };
  if (!key) return;
  set(now);
  try {
    await pushApi.on(await browser.address(key), now);
    write({ user, ...now });
  } catch (e) {
    set({ quiet, hide });
    throw e;
  }
}

/** Signed out here, however it happened: this device stops hearing about that person. */
export function forgetPush(): void {
  if (!read()) return;
  write(null);
  set(START);
  void browser.forget().catch(() => {});
}

/** While signed in: know whether they're on, and give the server this browser's address again (they change). */
export function watchPush(user: string): () => void {
  let last = 0;
  const check = async () => {
    if (Date.now() - last < 10 * 60_000) return;
    last = Date.now();
    try {
      const saved = read();
      if (saved && saved.user !== user) {
        write(null);
        await browser.forget();
      }
      const mine = saved?.user === user ? saved : null;
      const on = !!mine && browser.allowed();
      if (mine && !on) write(null); // turned off in the browser's own settings
      set({ on, quiet: mine?.quiet ?? true, hide: mine?.hide ?? false });
      const key = await pushApi.key();
      set({ key });
      if (on && key) await pushApi.on(await browser.address(key), { quiet: mine.quiet, hide: mine.hide });
    } catch {
      last = 0; // no connection: try again next time they look
    }
  };
  const seen = () => void (document.visibilityState === 'visible' && check());
  document.addEventListener('visibilitychange', seen);
  void check();
  return () => {
    document.removeEventListener('visibilitychange', seen);
    set(START);
  };
}
