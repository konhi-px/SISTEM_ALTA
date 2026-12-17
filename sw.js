const ALTA_SW_CACHE = 'alta-pwa-v16-1';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './kuis.html',
  './alta-social.js',
  './manifest.json',
  './public/icon.svg',
  './public/pwa-192x192.png',
  './public/pwa-512x512.png',
  './public/pwa-maskable-512x512.png',
  './public/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ALTA_SW_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS).catch(() => null))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== ALTA_SW_CACHE).map((k) => caches.delete(k))
    ))
  );
  self.clients.claim();
});

function isDynamicDataRequest(url) {
  const href = url.href;
  if (href.includes('/api/') || href.includes('workers.dev')) return true;
  if (href.includes('googleapis.com') || href.includes('drive.google.com') || href.includes('usercontent.google.com')) return true;
  if (href.includes('raw.githubusercontent.com') || url.pathname.endsWith('.json')) {
    return !url.pathname.endsWith('/manifest.json') && !url.pathname.endsWith('manifest.json');
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (isDynamicDataRequest(url)) {
    // Network-First for API, GitHub JSON ledgers, Google Drive catalog/vault
    event.respondWith(
      fetch(req).then((resp) => {
        if (resp && resp.ok && url.origin === self.location.origin) {
          const clone = resp.clone();
          caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // Stale-While-Revalidate for HTML/JS/Icons
  event.respondWith(
    caches.match(req).then((cached) => {
      const netFetch = fetch(req).then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
      return cached || netFetch;
    })
  );
});
