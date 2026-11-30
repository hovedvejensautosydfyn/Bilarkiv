// Bilagsappens egne filer, så den kan åbnes uden internet. Altid nettet først, ellers den gemte udgave.
// Kun /Bilarkiv/bilag/ (scope). Rydder KUN sine egne gamle versioner (Bilarkivs cache "bilarkiv-app-…" røres aldrig).
// Kald til serveren (script.google.com) gemmes aldrig.
var CACHE = 'bilag-app-v2';
var FILES = ['./', 'index.html', 'bilag.css', 'bilag-pdf.js', 'bilag.js', 'icons/bilag-180.png', 'icons/bilag-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('bilag-app-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/bilag/') < 0) return;
  if (/manifest\.webmanifest$/.test(url.pathname)) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined); });
  }));
});
