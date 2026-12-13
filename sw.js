const CACHE_NAME = 'ruang-imajinasi-shell-v2';
const BASE_URL = new URL('./', self.location.href);
const APP_SHELL = [
  BASE_URL.href,
  new URL('index.html', BASE_URL).href,
  new URL('manifest.webmanifest?v=2', BASE_URL).href,
  new URL('app.js?v=comments-panel-click-20261213', BASE_URL).href,
  new URL('supabase-config.js', BASE_URL).href,
  new URL('favicon.ico?v=2', BASE_URL).href,
  new URL('favicon.svg?v=2', BASE_URL).href,
  new URL('icon-192.png?v=2', BASE_URL).href,
  new URL('icon-512.png?v=2', BASE_URL).href,
  new URL('apple-touch-icon.png?v=2', BASE_URL).href
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('ruang-imajinasi-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          return await caches.match(request)
            || await caches.match(BASE_URL)
            || await caches.match(new URL('index.html', BASE_URL));
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
