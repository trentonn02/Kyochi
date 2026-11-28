// Offline support (web version only): after the first visit the app works without a connection.
// - Page loads are network-first, so a new release is picked up as soon as you're online.
// - Hashed build files (assets/…) never change, so they're served from cache.
// - Everything else (geographic data, fonts) is served from cache immediately and refreshed in the
//   background, so data updated in a release reaches the browser on the next visit.
const CACHE = 'kyouchi-v3';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png','./data/units.json', './data/japan.topo.json', './data/facts.json', './data/order.json', './data/terrain/terrain.json', './data/terrain/height.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function store(req, res) {
  if (res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => store(req, res))
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => store(req, res))));
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => {
      const fresh = fetch(req).then((res) => store(req, res));
      if (hit) {
        e.waitUntil(fresh.catch(() => {}));
        return hit;
      }
      return fresh;
    })
  );
});
