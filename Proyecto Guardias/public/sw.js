var CACHE = 'west-cache-v3';
var STATIC = [
  '/',
  '/index.html',
  '/login.html',
  '/css/style.css',
  '/js/app.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(STATIC);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  // NEVER intercept admin panel requests — always go to network
  if (url.pathname.startsWith('/admin/') || url.pathname.startsWith('/js/admin-')) {
    return;
  }
  // API calls: network first, cache fallback for GET only
  if (url.pathname.startsWith('/api/')) {
    if (e.request.method === 'GET') {
      e.respondWith(
        fetch(e.request).then(function (res) {
          return caches.open(CACHE).then(function (c) {
            c.put(e.request, res.clone());
            return res;
          });
        }).catch(function () {
          return caches.match(e.request).then(function (cached) {
            return cached || new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
          });
        })
      );
    }
    return;
  }
  // HTML pages: network first (always fresh), cache fallback for offline
  if (url.pathname.endsWith('.html') || url.pathname === '/' || url.pathname.endsWith('/')) {
    e.respondWith(
      fetch(e.request).then(function (res) {
        return caches.open(CACHE).then(function (c) {
          c.put(e.request, res.clone());
          return res;
        });
      }).catch(function () {
        return caches.match(e.request).then(function (cached) {
          return cached || new Response('Offline', { status: 503 });
        });
      })
    );
    return;
  }
  // static assets (JS, CSS, images) for guard page: cache first, network fallback
  e.respondWith(
    caches.match(e.request).then(function (cached) {
      return cached || fetch(e.request).then(function (res) {
        return caches.open(CACHE).then(function (c) {
          c.put(e.request, res.clone());
          return res;
        });
      }).catch(function () {
        return new Response('Offline', { status: 503 });
      });
    })
  );
});
