// Gemmer appens egne filer, så appen kan åbnes uden internet. Altid nettet først (så opdateringer kommer med det samme), ellers den gemte udgave.
// Kald til serveren (script.google.com) gemmes aldrig.
var CACHE = 'bilarkiv-app-v36';
// Billedzoom: bibliotek og model (ca. 35 MB) hentes først, når et billede skal zoomes, og har deres egen cache, så de ikke hentes igen ved hver opdatering af appen.
// Ændres filerne i zoom/, skal tallet her tælles op.
var ZOOM = 'bilarkiv-zoom-1';
var FILES = ['./', 'index.html', 'app.css', 'config.js', 'manifest.webmanifest', 'js/util.js', 'js/docs.js', 'js/sign.js', 'js/views-sign.js', 'js/todo.js', 'js/ui.js', 'js/store.js', 'js/images.js', 'js/zoom.js', 'js/views-zoom.js', 'js/views-list.js', 'js/views-car.js', 'js/views-todo.js', 'js/views-flow.js', 'js/ad.js', 'js/econ.js', 'js/views-docs.js', 'js/views-bytte.js', 'js/views-econ.js', 'js/main.js', 'icons/logo-hvid.png', 'icons/ikon3-180.png', 'icons/ikon3-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  // Ryd kun vores egne gamle versioner: andre apps ligger på samme adresse.
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return (k.indexOf('bilarkiv-app-') === 0 && k !== CACHE) || (k.indexOf('bilarkiv-zoom-') === 0 && k !== ZOOM); }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Manifestet og ikonerne hentes af browseren selv (ved installation); dem blander vi os ikke i.
  if (/manifest\.webmanifest$/.test(url.pathname) || url.pathname.indexOf('/icons/') >= 0) return;
  // Kundesiden (b/) er ikke en del af appen: den må aldrig få appens sider i stedet
  if (/\/b\/(index\.html)?$/.test(url.pathname)) return;
  // Bilagsappen (bilag/) er en selvstændig app med sin egen service worker: den må aldrig få Bilarkivs sider eller ligge i Bilarkivs cache
  if (url.pathname.indexOf('/bilag/') >= 0) return;
  if (url.pathname.indexOf('/zoom/') >= 0) {
    e.respondWith(caches.open(ZOOM).then(function (c) {
      return c.match(req, { ignoreSearch: true }).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          if (res && res.status === 200) { var copy = res.clone(); c.put(req, copy).catch(function () { /* ingen plads: hentes igen næste gang */ }); }
          return res;
        });
      });
    }));
    return;
  }
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined);
    });
  }));
});
