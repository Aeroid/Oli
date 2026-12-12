// Oli – Service Worker
// Bei jeder Änderung an einer Datei VERSION hochzählen, damit das Update ankommt.
const VERSION = 'oli-v5';
// Verlinkte Artikelbilder (fremde Adressen) werden beim ersten Anzeigen für den Offline-Betrieb
// zwischengespeichert. Dieser Cache bleibt über Versionen hinweg erhalten.
const BILDER = 'oli-bilder';

const DATEIEN = [
  './',
  './index.html',
  './app.js',
  './style.css',
  './manifest.webmanifest',
  './fonts/caudex-400.woff2',
  './fonts/caudex-700.woff2',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' umgeht den HTTP-Cache des Browsers (GitHub Pages: max-age=600),
  // sonst könnte eine neue Version alte Dateien übernehmen.
  e.waitUntil(caches.open(VERSION).then((cache) =>
    cache.addAll(DATEIEN.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const namen = await caches.keys();
    await Promise.all(namen.filter((n) => n !== VERSION && n !== BILDER).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.typ === 'aktivieren') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const anfrage = e.request;
  if (anfrage.method !== 'GET') return;

  if (new URL(anfrage.url).origin !== self.location.origin) {
    if (anfrage.destination !== 'image') return;
    e.respondWith((async () => {
      const cache = await caches.open(BILDER);
      const gespeichert = await cache.match(anfrage);
      if (gespeichert) return gespeichert;
      const antwort = await fetch(anfrage);
      if (antwort.ok || antwort.type === 'opaque') cache.put(anfrage, antwort.clone());
      return antwort;
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Seitenaufrufe immer mit der zwischengespeicherten index.html beantworten.
    if (anfrage.mode === 'navigate') {
      return (await cache.match('./index.html')) || fetch(anfrage);
    }
    return (await cache.match(anfrage, { ignoreSearch: true })) || fetch(anfrage);
  })());
});
