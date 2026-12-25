/* Ma Bibliothèque : fonctionne hors ligne. Les fichiers de l'application sont servis depuis le cache puis mis à jour en arrière-plan.
   Les résumés eux-mêmes sont dans IndexedDB (pas dans ce cache).
   Quand vous changez les fichiers, augmentez le numéro de VERSION pour forcer la mise à jour.
   IMPORTANT : ne supprimer que les caches « bib-… » (d autres applications peuvent partager le même domaine github.io). */
var VERSION = 'bib-v11';
var FILES = ['./', './index.html', './app.js', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './pdfjs/pdf.min.mjs', './pdfjs/pdf.worker.min.mjs'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bib-') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET') return;
  var u = new URL(r.url); if (u.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(function (c) {
    return c.match(r, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(r.mode === 'navigate' ? r.url : r, { cache: 'no-cache' }).then(function (res) { if (res && res.ok) { c.put(r, res.clone()); } return res; }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
