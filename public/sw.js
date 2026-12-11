const CACHE_NAME = 'wifi-marketing-pwa-v2';
const PRECACHE_ASSETS = [
  '/manifest.json',
  '/favicon-32x32.png',
  '/favicon-16x16.png',
  '/apple-touch-icon.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png',
  '/login/logo-st.png',
  '/login/wifi-3d-hero.png',
  '/login/icon-lock-badge.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API routes, captive portal routes, or dynamic auth endpoints
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/portal') ||
    url.pathname.startsWith('/guest') ||
    url.pathname.startsWith('/captive') ||
    url.pathname.startsWith('/_next/webpack-hmr')
  ) {
    return;
  }

  // Cache-first for static PWA icons and login visual assets
  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/login/') ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/apple-touch-icon.png' ||
    url.pathname === '/favicon-32x32.png' ||
    url.pathname === '/favicon-16x16.png'
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Network-first fallback for navigation requests soPWA installability checks pass
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/admin') || Response.error())
    );
  }
});

