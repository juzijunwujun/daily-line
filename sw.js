// 有网就用网上最新的，4 秒没回来或者断网才用上次存的
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open('daily'), old = await c.match(r, { ignoreSearch: true });
    const net = fetch(r.url, { cache: 'no-cache' }).then(async a => {
      if (a.ok) await c.put(r.url, a.clone());
      return a.ok || !old ? a : old;
    });
    if (!old) return net;
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.catch(() => old), new Promise(ok => setTimeout(ok, 4000, old))]);
  })());
});
