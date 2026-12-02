/* ShopMX Production Service Worker — app shell & static hashed assets only */
const SHELL_CACHE = 'shopmx-shell-v1';
const STATIC_CACHE = 'shopmx-static-v1';
const ACTIVE_CACHES = [SHELL_CACHE, STATIC_CACHE];
const SHELL_URLS = ['/', '/manifest.json'];

const NEVER_CACHE_PREFIXES = [
  '/api/',
  '/auth/',
  '/orders/',
  '/payments/',
  '/admin/',
  '/loyalty/',
  '/ws/',
];

const NEVER_CACHE_EXACT = [
  '/api',
  '/auth',
  '/orders',
  '/payments',
  '/admin',
  '/loyalty',
  '/runtime-config.js',
  '/sw.js',
];

function isExcludedPath(pathname) {
  if (NEVER_CACHE_EXACT.indexOf(pathname) !== -1) {
    return true;
  }
  for (let i = 0; i < NEVER_CACHE_PREFIXES.length; i += 1) {
    if (pathname.startsWith(NEVER_CACHE_PREFIXES[i])) {
      return true;
    }
  }
  return false;
}

function isCacheableResponse(response) {
  return Boolean(response && response.status === 200 && response.type === 'basic');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((name) => name.startsWith('shopmx-') && ACTIVE_CACHES.indexOf(name) === -1)
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!request || request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (_error) {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  const { pathname } = url;
  if (isExcludedPath(pathname)) {
    return;
  }

  // Cache-first for content-hashed static build assets
  if (pathname.startsWith('/static/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) => cache.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((networkResponse) => {
          if (isCacheableResponse(networkResponse)) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        });
      })),
    );
    return;
  }

  // Cache-first with background refresh for precached manifest
  if (pathname === '/manifest.json') {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) => cache.match(request).then((cached) => {
        const networkPromise = fetch(request)
          .then((networkResponse) => {
            if (isCacheableResponse(networkResponse)) {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cached);
        if (cached && typeof event.waitUntil === 'function') {
          event.waitUntil(networkPromise.catch(() => undefined));
        }
        return cached || networkPromise;
      })),
    );
    return;
  }

  // Network-first with cached shell fallback for storefront navigation requests
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (pathname === '/' && isCacheableResponse(networkResponse)) {
            const copy = networkResponse.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
          }
          return networkResponse;
        })
        .catch(() => caches.match('/')),
    );
  }
});
