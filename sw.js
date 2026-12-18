/* SISTEM - ALTA Canonical Service Worker (Single SW Source • 0-KV Hybrid Strategy) */
const ALTA_SW_VERSION = 'v2.6.2';
const ALTA_SW_CACHE = 'alta-pwa-v2.6.2';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './kuis.html',
  './alta-updater.js',
  './alta-account.js',
  './alta-install-prompt.js',
  './alta-social.js',
  './manifest.json',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ALTA_SW_CACHE)
      .then((cache) => Promise.all(
        APP_SHELL_ASSETS.map((asset) => cache.add(new Request(asset, { cache: 'reload' })).catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys.filter((k) => k !== ALTA_SW_CACHE).map((k) => caches.delete(k).catch(() => false))
    );
    await self.clients.claim();
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
    for (const client of clientsList) {
      try {
        client.postMessage({
          type: 'ALTA_SW_UPDATED',
          cacheName: ALTA_SW_CACHE,
          version: ALTA_SW_VERSION
        });
      } catch (_) {}
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event && event.data && event.data.type === 'ALTA_CLEAR_UI_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => false))))
    );
  }
});

function isApiNetworkOnlyRequest(url) {
  const href = url.href;
  const path = url.pathname || '';
  if (url.hostname === 'alta-social-backend.opguwehmc.workers.dev' || url.hostname.endsWith('.workers.dev')) {
    return true;
  }
  if (
    path.startsWith('/api/') ||
    path.includes('/api/') ||
    path === '/get' ||
    path === '/set' ||
    path === '/list' ||
    path === '/delete' ||
    path === '/status' ||
    path === '/online-count' ||
    path.startsWith('/economy/') ||
    path.startsWith('/presence') ||
    path.startsWith('/chat/') ||
    path.startsWith('/admin/') ||
    path === '/system/version' ||
    path.startsWith('/system/') ||
    path.startsWith('/live-message/') ||
    path.startsWith('/bugs/') ||
    path.startsWith('/player/') ||
    path.startsWith('/artifacts/') ||
    path.startsWith('/catalog/') ||
    path.startsWith('/account/') ||
    path.startsWith('/quiz/') ||
    path.startsWith('/tower/') ||
    path.startsWith('/pvp/') ||
    path.startsWith('/arena/') ||
    path.startsWith('/events/') ||
    path.startsWith('/online/') ||
    path.endsWith('/ui-version.json') ||
    path.startsWith('/permissions/')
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
  if (
    path.endsWith('/') ||
    path.endsWith('.html') ||
    path.endsWith('.js') ||
    path.endsWith('.css') ||
    path.endsWith('.json')
  ) {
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

  // 1. Network-Only mutlak untuk Worker (alta-social-backend.opguwehmc.workers.dev), API & Drive
  if (isApiNetworkOnlyRequest(url)) {
    event.respondWith(fetch(req));
    return;
  }

  // 2. Network-First (no-store) untuk HTML/CSS/JS/JSON
  if (isNetworkFirstUiRequest(req, url)) {
    const fetchReq = url.origin === self.location.origin
      ? new Request(req, { cache: 'no-store' })
      : req;
    event.respondWith(
      fetch(fetchReq)
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin && !url.pathname.endsWith('ui-version.json')) {
            const clone = resp.clone();
            caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return resp;
        })
        .catch(async () => {
          const cached = await caches.match(req, { ignoreSearch: true });
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('./index.html', { ignoreSearch: true });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // 3. Stale-While-Revalidate untuk aset statis gambar/ikon/font
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const netFetch = fetch(req)
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin) {
            const clone = resp.clone();
            caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return resp;
        })
        .catch(() => cached);
      return cached || netFetch;
    })
  );
});
