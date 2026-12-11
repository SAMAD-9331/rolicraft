/* Rolicraft service worker.
 *
 * Two jobs:
 *   1. Make the app installable and usable offline - the whole game is one index.html,
 *      so a single cache entry is enough to launch with no network at all.
 *   2. Never trap the player on an old build. The page is fetched network-first, and
 *      the cached copy is only a fallback when the network fails. When a new build is
 *      found the cache is replaced immediately.
 *
 * The page itself can also clear this worker: hold the title logo for three seconds
 * (the hidden gesture) to unregister it and drop Cache Storage, which this file allows.
 * CACHE must be bumped on every deploy. A service worker whose bytes never change is
 * never re-installed, and the phone keeps the first copy it ever downloaded.
 */
const CACHE = 'rolicraft-v3';     // bump on every deploy: an unchanged sw.js is never re-installed
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-512.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(c =>
      // One 404 must not cost the whole cache, which is what addAll() does.
      // Seed every asset independently and let the misses go.
      Promise.all(ASSETS.map(u => c.add(u).catch(() => 0)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      // Tell every open window that this worker is new. The page answers by clearing its
      // own caches and reloading, so a phone can never sit on a build from weeks ago.
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(clients => clients.forEach(c => { try { c.postMessage({ rolicraft: 'updated', cache: CACHE }); } catch (e) { } }))
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;          // never touch PeerJS / CDN traffic

  // The game document: try the network first so a deploy is picked up straight away,
  // fall back to the cached copy when offline.
  const isDoc = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html') ||
    url.pathname.endsWith('.html') || url.pathname === '/' || url.pathname.endsWith('/');

  if (isDoc) {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put('./index.html', copy)).catch(() => 0);
          return res;
        })
        .catch(() => caches.match('./index.html').then(r => r || caches.match('./')))
    );
    return;
  }

  // Icons, the manifest and other same-origin assets: cache first, refresh in background.
  event.respondWith(
    caches.match(req).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => 0);
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
