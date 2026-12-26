/* QWER 手燈調色器 - Offline Service Worker */
var CACHE_NAME = 'qwer-lightstick-v1';
var PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/protocols.js',
  './js/color-wheel.js',
  './js/ble-adapter.js',
  './js/app.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          var req = new Request(url, { cache: 'reload' });
          return fetch(req).then(function (res) {
            if (!res || !res.ok) {
              throw new Error('Precache failed for ' + url + ': ' + (res ? res.status : 'no response'));
            }
            return cache.put(url, res);
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key.indexOf('qwer-lightstick-') === 0 && key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch (e) {
    return;
  }
  if (reqUrl.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(function (cachedIndex) {
        if (cachedIndex) return cachedIndex;
        return caches.match('./');
      }).then(function (cached) {
        if (cached) {
          event.waitUntil(
            fetch(new Request('./index.html', { cache: 'no-cache' }))
              .then(function (res) {
                if (res && res.ok && res.type === 'basic') {
                  var copyForRoot = res.clone();
                  var copyForIndex = res.clone();
                  return caches.open(CACHE_NAME).then(function (cache) {
                    return Promise.all([
                      cache.put('./', copyForRoot),
                      cache.put('./index.html', copyForIndex)
                    ]);
                  });
                }
                return null;
              })
              .catch(function () {})
          );
          return cached;
        }
        return fetch(req).then(function (res) {
          if (res && res.ok && res.type === 'basic') {
            var copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put('./index.html', copy);
            }).catch(function () {});
          }
          return res;
        }).catch(function () {
          return caches.match('./index.html').then(function (fallback) {
            return fallback || caches.match('./');
          });
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      if (cached) {
        event.waitUntil(
          fetch(req).then(function (res) {
            if (res && res.ok && res.type === 'basic') {
              var copy = res.clone();
              return caches.open(CACHE_NAME).then(function (cache) {
                return cache.put(req, copy);
              });
            }
            return null;
          }).catch(function () {})
        );
        return cached;
      }
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            return cache.put(req, copy);
          }).catch(function () {});
        }
        return res;
      });
    })
  );
});
