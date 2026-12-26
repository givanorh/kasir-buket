// Service worker sederhana: aplikasi tetap terbuka saat internet putus (versi web).
const CACHE = 'kasir-buket-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request)) || (await cache.match('./index.html')) || Response.error();
    }
  })());
});
// v1.24.2: hitung tab Kasir lain di browser ini (dipakai saat basis data lokal tertahan oleh tab lain).
self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'tab-lain') return;
  e.waitUntil((async () => {
    const home = new URL(self.registration.scope).pathname;
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const lain = all.filter((c) => c.id !== e.source.id && new URL(c.url).pathname.replace(/index\.html$/, '') === home);
    if (e.ports[0]) e.ports[0].postMessage({ lain: lain.length });
  })());
});
