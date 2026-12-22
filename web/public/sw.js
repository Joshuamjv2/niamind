/* Shows Niamind's notifications while the app is closed, and opens the right place when one is tapped.
   It keeps nothing and changes nothing else: pages and data still come straight from the server. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {
    /* always show something: browsers insist */
  }
  e.waitUntil(
    Promise.all([
      self.registration.showNotification('Niamind', {
        body: d.body || 'Something new for you',
        tag: d.tag,
        icon: '/icon-192.png',
        badge: '/badge.png',
        data: { url: d.url || '/updates' },
      }),
      windows().then((all) => all.forEach((w) => w.postMessage({ type: 'niamind.new' }))),
    ]),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/updates';
  e.waitUntil(
    windows().then(async (all) => {
      const open = all.find((w) => w.visibilityState === 'visible') || all[0];
      if (!open) return self.clients.openWindow(url);
      await open.focus().catch(() => {});
      open.postMessage({ type: 'niamind.go', url });
    }),
  );
});
