'use strict';
/* Service worker: membuat MusikKu bisa di-install & tampilan aplikasi tetap terbuka saat offline.
   Hanya file milik aplikasi yang di-cache; musik, video, dan data API tidak pernah disimpan. */

const VERSION = 'musikku-v33';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/firebase-config.js',
  './js/core.js',
  './js/i18n-en.js',
  './js/i18n.js',
  './js/sources.js',
  './js/library.js',
  './js/suggest.js',
  './js/cloud.js',
  './js/ui.js',
  './js/player.js',
  './js/nowplaying.js',
  './js/extras.js',
  './js/wrapped.js',
  './js/sharecard.js',
  './js/social.js',
  './js/jam.js',
  './js/push.js',
  './js/admin.js',
  './js/import.js',
  './js/badges.js',
  './js/foryou.js',
  './js/blend.js',
  './js/history.js',
  './js/homefeed.js',
  './js/homex.js',
  './js/connect.js',
  './js/qrlogin.js',
  './js/vendor/qrcode.js',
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

// Notifikasi push dari Panel Admin (FCM, pesan data)
self.addEventListener('push', (e) => {
  let d = {};
  try {
    const j = e.data ? e.data.json() : {};
    d = { ...(j.notification || {}), ...(j.data || {}) };
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(d.title || 'MusikKu', {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png',
    image: d.image || undefined, data: { link: d.link || '#/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = e.notification.data?.link || '#/';
  const url = new URL(link.startsWith('#') ? `./${link}` : link, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const win = list.find((c) => c.url.startsWith(self.registration.scope));
    if (win) return win.focus().then((c) => c.navigate(url));
    return self.clients.openWindow(url);
  }));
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
