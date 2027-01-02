const CACHE_NAME = 'nahid-fuel-cache-v3';
const APP_SHELL = ['/', '/manifest.json', '/icon.svg', '/pwa-192x192.png', '/pwa-512x512.png'];

function isRenderWakeupPage(text) {
  return (
    text.includes('SERVICE WAKING UP') ||
    text.includes('INCOMING HTTP REQUEST DETECTED') ||
    text.includes('ALLOCATING COMPUTE RESOURCES')
  );
}

async function fetchAndCacheShell(req) {
  const res = await fetch(req);
  if (res && res.status === 200 && res.type === 'basic') {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      const body = await res.clone().text();
      if (!isRenderWakeupPage(body) && body.includes('id="root"')) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put('/', res.clone());
        return res;
      }
      // Do not overwrite cached app shell with a hosting wake-up interstitial
      return null;
    }
  }
  return res;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: serve cached app shell INSTANTLY so Render sleep never blocks the app
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('/').then((cached) => {
        const refresh = fetchAndCacheShell(req).catch(() => null);
        if (cached) {
          event.waitUntil(refresh);
          return cached;
        }
        return refresh.then((fresh) => fresh || fetch(req));
      })
    );
    return;
  }

  // Static JS/CSS/icons/images: cache-first for fast, reliable mobile loads
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
});
