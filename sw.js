// Oli – Service Worker
// Bei jeder Änderung an einer Datei VERSION hochzählen, damit das Update ankommt.
const VERSION = 'oli-v1';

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
  e.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(DATEIEN)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const namen = await caches.keys();
    await Promise.all(namen.filter((n) => n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.typ === 'aktivieren') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const anfrage = e.request;
  if (anfrage.method !== 'GET' || new URL(anfrage.url).origin !== self.location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Seitenaufrufe immer mit der zwischengespeicherten index.html beantworten.
    if (anfrage.mode === 'navigate') {
      return (await cache.match('./index.html')) || fetch(anfrage);
    }
    return (await cache.match(anfrage, { ignoreSearch: true })) || fetch(anfrage);
  })());
});
