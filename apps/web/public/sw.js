const SHELL_CACHE = 'nn-app-shell-v6';
const APP_SHELL_URLS = [
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL_URLS)));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== SHELL_CACHE).map((staleKey) => caches.delete(staleKey)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // NEVER cache API responses, auth endpoints, or credentialed payloads
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Always network-first for HTML navigations so fresh chunk manifests load immediately after deploy
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((response) => {
          const contentType = response.headers.get('content-type') || '';
          if (response.ok && contentType.includes('text/html')) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error())),
    );
    return;
  }

  // Cache-first for immutable content-hashed assets (JS, CSS, local woff2 fonts, SVG/PNG icons)
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/favicon.svg' ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          const cachedType = cached.headers.get('content-type') || '';
          // Reject & evict any poisoned SPA HTML fallback cached under a static asset path
          if (!cachedType.includes('text/html')) {
            return cached;
          }
          void caches.open(SHELL_CACHE).then((cache) => cache.delete(request));
        }
        return fetch(request).then((response) => {
          const contentType = response.headers.get('content-type') || '';
          if (url.pathname.startsWith('/assets/') && contentType.includes('text/html')) {
            // Do not serve or cache HTML fallback for missing hashed JS/CSS chunks
            return new Response('Asset not found', {
              status: 404,
              headers: { 'Cache-Control': 'no-store' },
            });
          }
          if (response.ok && !contentType.includes('text/html')) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
