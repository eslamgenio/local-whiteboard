// Service worker for Local Whiteboard.
// Caches the built app so the installed version opens and works offline,
// even when no local server is running.

const CACHE = 'local-whiteboard-v2';
const CORE = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE);
      // Also cache the hashed JS/CSS files the page loads.
      const page = await cache.match('/');
      const html = page ? await page.text() : '';
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.addAll(assets);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Pages: try the network first (to pick up new builds), fall back to the cached page offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const html = await response.clone().text();
          // Only remember production pages; the dev server's page needs the dev server anyway.
          if (response.ok && html.includes('/assets/')) {
            const cache = await caches.open(CACHE);
            await cache.put('/', new Response(html, { headers: { 'Content-Type': 'text/html' } }));
          }
          return response;
        } catch {
          return (await caches.match('/', { ignoreVary: true })) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // Built files: cache first. Everything else (e.g. dev server files) goes straight to the network.
  if (!url.pathname.startsWith('/assets/') && !CORE.includes(url.pathname)) return;
  event.respondWith(
    (async () => {
      // ignoreVary: the server sends "Vary: Origin", and module scripts carry an Origin
      // header that the cached copies don't, so a strict match would always miss.
      const cached = await caches.match(request, { ignoreVary: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
      return response;
    })(),
  );
});
