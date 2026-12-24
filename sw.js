/* Service Worker: macht die App offline nutzbar. Speichert nur die App-Dateien,
   keine Nutzerdaten. Bei jeder Änderung an den Dateien CACHE-Version erhöhen. */
const CACHE = 'ct-cache-v105';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/backup.js',
  'js/caffeine.js',
  'js/supp_catalog.js',
  'js/supplements.js',
  'js/timeline.js',
  'js/alcohol.js',
  'js/weightgoal.js',
  'js/food.js',
  'js/insights.js',
  'js/micro.js',
  'js/icons.js',
  'js/v2.js',
  'vendor/zxing.min.js',
  'data/bls.json',
  'data/bls_micro.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // 'reload': am Browser-Cache vorbei, sonst können alte Dateien in die neue Version geraten
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // Nur eigene Caches löschen: Die Origin st0ptv.github.io teilen sich mehrere Apps (v2.3.1).
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ct-cache-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // z. B. Open Food Facts: direkt ans Netz
  // Erst Netz (für Updates), bei Offline aus dem Cache
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        // Nur gültige Antworten speichern: Ein 404/500 (z. B. während eines Deploys) würde sonst die gute Kopie ersetzen
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; }
        return caches.match(e.request).then((r) => r || res); // Serverfehler: lieber die gute Kopie als eine kaputte App
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
