const ALTA_SW_CACHE = 'alta-pwa-v2.11.1';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './kuis.html',
  './wawancara.html',
  './admin.html',
  './alta-social.js',
  './alta-updater.js',
  './css/alta-theme.css',
  './css/alta-tailwind.css',
  './css/kuis.css',
  './css/wawancara.css',
  './css/admin.css',
  './css/admin-modal.css',
  './js/alta-fx-guard.js',
  './js/alta-boot.js',
  './js/alta-config.js',
  './js/alta-social-inline.js',
  './js/alta-storage-chain.js',
  './js/alta-player-ui.js',
  './js/alta-gameplay.js',
  './js/kuis-core.js',
  './js/wawancara-data.js',
  './js/wawancara-audio.js',
  './js/wawancara-sync.js',
  './js/wawancara-ai.js',
  './js/wawancara-engine.js',
  './js/wawancara-ui.js',
  './js/admin-auth.js',
  './js/admin-economy.js',
  './js/admin-interview.js',
  './js/admin-tools.js',
  './css/alta-studio.css',
  './css/admin-it.css',
  './js/alta-profile.js',
  './js/alta-studio.js',
  './js/admin-shell.js',
  './js/admin-studio.js',
  './css/pt-alta.css',
  './js/pt-alta-client.js',
  './js/admin-pt-alta.js',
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
    path.startsWith('/studio/') ||
    path.includes('/studio/') ||
    path.startsWith('/pt-alta/') ||
    path.includes('/pt-alta/') ||
    path.includes('/api/interview/room/') ||
    path === '/admin/presence'
  ) {
    return true;
  }
  if (
    path.endsWith('/customization-config.json') ||
    path === '/customization-config.json' ||
    path.endsWith('/interview-config.json') ||
    path === '/interview-config.json' ||
    path.endsWith('/ui-version.json') ||
    path === '/ui-version.json'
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
  if (path.endsWith('/') || path.endsWith('.html') || path.endsWith('.css') || path.endsWith('.js') || path.endsWith('.json')) {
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

  // 1. Network-Only mutlak untuk seluruh API Worker, /get, /set, /list, /delete, /economy/*, Google Drive
  if (isApiNetworkOnlyRequest(url)) {
    event.respondWith(fetch(req));
    return;
  }

  // 2. Network-First untuk UI/HTML/JS/JSON (termasuk ui-version.json, index.html, kuis.html, admin.html)
  if (isNetworkFirstUiRequest(req, url)) {
    const fetchReq = url.origin === self.location.origin
      ? new Request(req, { cache: 'no-store' })
      : req;
    event.respondWith(
      fetch(fetchReq).then((resp) => {
        if (resp && resp.ok && url.origin === self.location.origin && !url.pathname.endsWith('ui-version.json') && !url.pathname.endsWith('customization-config.json') && !url.pathname.endsWith('interview-config.json')) {
          const clone = resp.clone();
          caches.open(ALTA_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // 3. Stale-While-Revalidate untuk aset statis gambar/ikon/font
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
