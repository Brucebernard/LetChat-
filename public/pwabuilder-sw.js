const CACHE_NAME = 'letchat-flow-offline-v1';
const OFFLINE_SHELL_URL = '/';

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll([OFFLINE_SHELL_URL]).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResp = await fetch(event.request);
          if (networkResp && networkResp.ok && networkResp.type === 'basic') {
            const cache = await caches.open(CACHE_NAME);
            cache.put(OFFLINE_SHELL_URL, networkResp.clone()).catch(() => undefined);
          }
          return networkResp;
        } catch (_err) {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(OFFLINE_SHELL_URL);
          return cached || Response.error();
        }
      })()
    );
  }
});
