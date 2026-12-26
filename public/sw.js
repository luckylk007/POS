// Network-only PWA Service Worker:
// Clears any legacy caches on activate and NEVER serves stale HTML/JS previews,
// while enabling native standalone PWA installation across Android/Desktop browsers.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Always bypass CacheStorage and hit the network directly for fresh live data.
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});
