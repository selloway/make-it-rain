/**
 * Make It Rain — service worker.
 *
 * Network-first for page navigations, so a new deploy shows up on the
 * next load instead of being masked by a cached index.html (the bug
 * that hid the Dec 8 sign-in copy fix). Cache-first only for the
 * content-hashed build assets, which are immutable. /api is never
 * cached — pay data must never be served stale.
 */
const CACHE = 'make-it-rain-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  // API: always network (never serve stale pay data).
  if (url.pathname.startsWith('/api')) return;

  // Page navigations: network first so deploys are visible immediately;
  // fall back to the cached shell when offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }

  // Hashed build assets and icons: cache-first (immutable by name).
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      });
    }),
  );
});
