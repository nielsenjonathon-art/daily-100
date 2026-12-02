/* Daily 100 service worker: lets the app open with no connection.
   App files: newest from the network when online (3-second limit), saved copy when offline.
   Fonts and the pinned sync library never change, so they come from the saved copy first.
   Bump VERSION (and APP_VERSION in app.js) whenever app files change. */
const VERSION = 'd100-v6';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'sync.js', 'config.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const FIXED_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (FIXED_HOSTS.includes(url.hostname)) return e.respondWith(cacheFirst(req));
  if (url.origin === location.origin) return e.respondWith(networkFirst(req));
  // Anything else (the Supabase server) goes straight to the network, never cached.
});

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  const nav = req.mode === 'navigate';
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000))
    ]);
    if (res.ok) cache.put(nav ? 'index.html' : req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(nav ? 'index.html' : req, { ignoreSearch: nav });
    if (hit) return hit;
    throw err;
  }
}
