'use strict';
/* Service worker: membuat MusikKu bisa di-install & tampilan aplikasi tetap terbuka saat offline.
   Hanya file milik aplikasi yang di-cache; musik, video, dan data API tidak pernah disimpan. */

const VERSION = 'musikku-v7';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/firebase-config.js',
  './js/core.js',
  './js/sources.js',
  './js/library.js',
  './js/cloud.js',
  './js/ui.js',
  './js/player.js',
  './js/nowplaying.js',
  './js/extras.js',
  './js/wrapped.js',
  './js/social.js',
  './js/jam.js',
  './js/admin.js',
  './js/pages.js',
  './js/main.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-48.png',
  './icons/logo.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Jaringan dulu (agar pembaruan langsung terasa), cache sebagai cadangan saat offline
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
  );
});
