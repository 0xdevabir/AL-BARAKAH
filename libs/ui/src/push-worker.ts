/**
 * The service worker behind phone and desktop notifications. Each portal serves it from its own address with its own
 * `base` ('' or '/partner'), so links open in the right portal. It caches nothing.
 */
export const pushWorker = (base: string) => `
const BASE = ${JSON.stringify(base)};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { return; }
  const call = String(m.tag || '').startsWith('call-') || String(m.tag || '').startsWith('request-');
  e.waitUntil(self.registration.showNotification(m.title || 'BarakaBari', {
    body: m.body || '', tag: m.tag || undefined, icon: '/app-icon', renotify: !!m.tag, requireInteraction: call,
    vibrate: call ? [400, 200, 400, 200, 400] : [200], data: { link: m.link || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = String(e.notification.data && e.notification.data.link || '/');
  const url = new URL(BASE + (link.startsWith('/') && !link.startsWith('//') ? link : '/'), self.location.origin).href;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window' });
    for (const c of open) {
      try { await c.focus(); await c.navigate(url); return; } catch { /* that tab cannot be moved */ }
    }
    await self.clients.openWindow(url);
  })());
});
`;

export const pushWorkerResponse = (base: string) =>
  new Response(pushWorker(base), { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
