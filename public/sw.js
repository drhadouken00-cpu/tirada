/* Tirada service worker — caches the app shell and assets for offline use.
   The cache name suffix is injected at build time so updates bust the cache. */
const CACHE_NAME = 'tirada-__CACHE_VERSION__';
const BASE = new URL('./', self.location);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const precacheUrl = new URL('precache.json', BASE);
    const list = await fetch(precacheUrl).then((r) => {
      if (!r.ok) throw new Error('precache.json ' + r.status);
      return r.json();
    });
    const urls = list.map((p) => new URL(p, BASE).href);
    await cache.addAll(urls);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('tirada-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(BASE.pathname)) return;

  event.respondWith((async () => {
    const cached = await caches.match(event.request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(event.request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(event.request, response.clone());
      }
      return response;
    } catch (err) {
      if (event.request.mode === 'navigate') {
        const fallback = await caches.match(new URL('index.html', BASE), { ignoreSearch: true });
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});
