// WebPulse service worker: keeps the app shell available offline.
// API data and media are cached by the page itself (see src/adapters), where the policy
// engine chooses the caching strategy for the current network state.
const SHELL = 'webpulse-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await caches.delete(SHELL); // drop files from older builds
    const cache = await caches.open(SHELL);
    const urls = ['/', '/index.html', '/icon.svg', '/manifest.webmanifest'];
    try {
      const manifest = await (await fetch('/asset-manifest.json', { cache: 'no-store' })).json();
      for (const entry of Object.values(manifest)) {
        urls.push('/' + entry.file);
        (entry.css || []).forEach((f) => urls.push('/' + f));
        (entry.assets || []).forEach((f) => urls.push('/' + f));
      }
    } catch {
      /* dev build: no manifest */
    }
    await cache.addAll([...new Set(urls)]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('webpulse-shell-') && key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (event.request.mode === 'navigate') {
    // Network-first for the page itself, falling back to the cached shell.
    event.respondWith((async () => {
      try {
        const res = await fetch(event.request);
        (await caches.open(SHELL)).put('/', res.clone());
        return res;
      } catch {
        return (await caches.match('/')) || (await caches.match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  // Hashed static assets never change: cache-first.
  event.respondWith((async () => {
    const hit = await caches.match(event.request);
    if (hit) return hit;
    const res = await fetch(event.request);
    if (res.ok) (await caches.open(SHELL)).put(event.request, res.clone());
    return res;
  })());
});
