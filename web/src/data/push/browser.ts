/** What this browser can do about notifications, and the few calls that reach into it. Tests swap these out. */

/**
 * ready: it can ask now. home: an iPhone or iPad where Niamind has to be on the Home Screen first.
 * inapp: opened inside another app (Instagram, LinkedIn), which can do neither. old: an iPhone before iOS 16.4.
 * blocked: they said no in the browser. none: this browser can't.
 */
export type Place = 'ready' | 'home' | 'inapp' | 'old' | 'blocked' | 'none';

/** An iPad says it's a Mac, so a Mac with a touch screen is one. */
export function isApple(n: { userAgent: string; maxTouchPoints: number } = navigator): boolean {
  return /iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1);
}
export const onHomeScreen = () =>
  (navigator as { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true;

export function placeFor(o: {
  userAgent: string;
  maxTouchPoints: number;
  home: boolean;
  can: boolean;
  permission?: string;
}): Place {
  const inside = /Instagram|FBAN|FBAV|LinkedInApp|Snapchat|TikTok|musical_ly|Twitter|; wv\)/.test(o.userAgent);
  if (isApple(o) && !o.home) {
    const v = /OS (\d+)_(\d+)/.exec(o.userAgent) ?? /Version\/(\d+)\.(\d+)/.exec(o.userAgent);
    if (v && Number(v[1]) * 100 + Number(v[2]) < 1604) return 'old';
    return inside ? 'inapp' : 'home';
  }
  if (o.can) return o.permission === 'denied' ? 'blocked' : 'ready';
  if (inside) return 'inapp';
  return isApple(o) ? 'old' : 'none';
}

const toBytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) =>
  !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

export type Address = { endpoint: string; p256dh: string; auth: string };

export const browser = {
  place: (): Place =>
    placeFor({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      home: onHomeScreen(),
      can: 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined',
      permission: typeof Notification === 'undefined' ? undefined : Notification.permission,
    }),
  /** Phones only show their box straight after a tap, so nothing may be waited for before this. */
  ask: () => Notification.requestPermission(),
  allowed: () => typeof Notification !== 'undefined' && Notification.permission === 'granted',
  /** This browser's address for notifications, made if there isn't one (or if ours was made for another key). */
  async address(key: string): Promise<Address> {
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    const ours = toBytes(key);
    let sub = await pushManager.getSubscription();
    if (sub && !same(sub.options.applicationServerKey, ours)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ours });
    const j = sub.toJSON();
    return { endpoint: sub.endpoint, p256dh: j.keys!.p256dh!, auth: j.keys!.auth! };
  },
  /** Let go of the address; returns what it was. Works with no connection: the server finds out at its next try. */
  async forget(): Promise<string | null> {
    if (!('serviceWorker' in navigator)) return null;
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
    if (!sub) return null;
    await sub.unsubscribe();
    return sub.endpoint;
  },
};
