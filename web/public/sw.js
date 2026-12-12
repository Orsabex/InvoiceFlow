// Offline app shell. Same-origin GET only; API calls (Supabase is cross-origin) are never cached here.
// Network-first so online users always get the newest build; falls back to the last cached copy when offline.
const CACHE = 'if-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try { const res = await fetch(req); if (res.ok) cache.put(req, res.clone()); return res; }
    catch {
      const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit;
      if (req.mode === 'navigate') { const shell = (await cache.match('/')) || (await cache.match('/index.html')); if (shell) return shell; }
      return Response.error();
    }
  })());
});
