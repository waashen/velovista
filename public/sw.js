const CACHE_NAME = 'velotorq-dev';
const PRECACHE_URLS = ['/', '/index.html', '/manifest.webmanifest'];

function isBypassPath(pathname) {
  return (
    pathname === '/health' ||
    pathname === '/strava' ||
    pathname.startsWith('/strava/') ||
    pathname === '/billing' ||
    pathname.startsWith('/billing/') ||
    pathname === '/sync' ||
    pathname.startsWith('/sync/') ||
    pathname === '/ops' ||
    pathname.startsWith('/ops/') ||
    pathname.startsWith('/.well-known/')
  );
}

function isHtmlResponse(res) {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('text/html');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isBypassPath(url.pathname)) return;

  // Navigation requests: network-first with cached index.html offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone));
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/'))),
    );
    return;
  }

  // Immutable hashed Vite bundles: cache-first, never cache SPA HTML fallbacks
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res && res.ok && res.type === 'basic' && !isHtmlResponse(res)) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Other same-origin files: network-first with cache fallback, never cache SPA HTML fallbacks
  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response && response.ok && response.type === 'basic' && !isHtmlResponse(response)) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return response;
      })
      .catch(() => caches.match(req)),
  );
});
