/* Daily 100 service worker: lets the app open with no connection.
   App files: newest from the network when online (3-second limit), saved copy when offline.
   Fonts and the pinned sync library never change, so they come from the saved copy first.
   Bump VERSION (and APP_VERSION in app.js) whenever app files change. */
const VERSION = 'd100-v13';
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

// Reminders from the Supabase function daily100-nudge. iPhone requires every push to show a notification.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  // Plain text only, kept short. Notifications can't run code; the text is just shown.
  const text = (v, n, dflt) => (typeof v === 'string' && v.trim() ? v : dflt).slice(0, n);
  e.waitUntil(self.registration.showNotification(text(d.title, 60, 'Daily 100'), {
    body: text(d.body, 220, 'Time for your workout.'),
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: text(d.tag, 80, 'daily100')
  }));
});

// Tapping a reminder opens this app and nothing else: the address is fixed here, never taken from the message.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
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
