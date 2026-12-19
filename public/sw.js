const ALTA_SW_CACHE = 'alta-pwa-v2.7';
const APP_SHELL_ASSETS = [
  '../',
  '../index.html',
  '../kuis.html',
  '../alta-social.js',
  '../manifest.json',
  './icon.svg',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png'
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
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isApiNetworkOnlyRequest(url) {
  const href = url.href;
  const path = url.pathname || '';
  if (url.hostname.endsWith('workers.dev')) return true;
  if (
    path.startsWith('/api/') ||
    path.includes('/api/') ||
    path === '/get' ||
    path === '/set' ||
    path === '/list' ||
    path === '/delete' ||
    path.startsWith('/economy/') ||
    path.startsWith('/presence') ||
    path.startsWith('/chat/') ||
    path === '/admin/presence'
  ) {
    return true;
  }
  if (href.includes('googleapis.com') || href.includes('drive.google.com') || href.includes('usercontent.google.com')) {
    return true;
  }
  return false;
}

function isNetworkFirstUiRequest(req, url) {
  if (req.mode === 'navigate') return true;
  const path = url.pathname || '';
  if (path.endsWith('/') || path.endsWith('.html') || path.endsWith('.js') || path.endsWith('.json')) {
    return true;
  }
  if (url.hostname.includes('raw.githubusercontent.com')) return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (isApiNetworkOnlyRequest(url)) {
    event.respondWith(fetch(req));
    return;
  }

  if (isNetworkFirstUiRequest(req, url)) {
    const fetchReq = url.origin === self.location.origin
      ? new Request(req, { cache: 'no-store' })
      : req;
    event.respondWith(
      fetch(fetchReq).then((resp) => {
        if (resp && resp.ok && url.origin === self.location.origin && !url.pathname.endsWith('ui-version.json')) {
          const clone = resp.clone();
          caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const netFetch = fetch(req).then((resp) => {
        if (resp && resp.ok && url.origin === self.location.origin) {
          const clone = resp.clone();
          caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
      return cached || netFetch;
    })
  );
});
