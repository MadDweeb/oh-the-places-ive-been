// Offline support. Online, every request goes to the network first so a new
// version shows up straight away; offline (or on a very slow connection) the
// cached copy is used. Bump VERSION whenever files change.
const VERSION = 'v15';
const CACHE = `otpib-${VERSION}`;
const NETWORK_TIMEOUT_MS = 4000;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/backup.js',
  'js/city-sheet.js',
  'js/color.js',
  'js/countries.js',
  'js/country-sheet.js',
  'js/db.js',
  'js/dom.js',
  'js/filter.js',
  'js/geo.js',
  'js/home.js',
  'js/import-sheet.js',
  'js/layers.js',
  'js/lightbox.js',
  'js/list-sheet.js',
  'js/map.js',
  'js/palette.js',
  'js/peek-sheet.js',
  'js/people-sheet.js',
  'js/photos.js',
  'js/pins.js',
  'js/places.js',
  'js/search.js',
  'js/settings-sheet.js',
  'js/shapes.js',
  'js/sheets.js',
  'js/stats.js',
  'js/store.js',
  'js/theme.js',
  'js/toast.js',
  'js/visit-cards.js',
  'js/visit-editor.js',
  'data/country-names.json',
  'data/cities.tsv',
  'data/countries.topo.json',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/topojson-client.min.js',
  'vendor/polygon-clipping/polygon-clipping.umd.min.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
  // cache: 'reload' skips the browser's HTTP cache, so we never store stale files.
  event.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('otpib-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const network = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch (e) { /* offline */ }
    const cached = await cache.match(req, { ignoreSearch: true });
    return cached || network;
  })());
});
