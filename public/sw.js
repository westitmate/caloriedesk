'use strict';

const prefix = 'calorie-diary-';
// Bump when changing any bundled app asset to replace the offline copy.
const version = 'v29';
const shellCache = prefix + 'shell-' + version;
const photoCache = prefix + 'ocr-' + version;
const shell = new Set([
  '/', '/style.css', '/icons.css', '/theme.js', '/app.js', '/food-tools.js', '/advanced.js', '/barcode.js', '/pwa.js', '/meal-tools.js', '/fonts/inter-latin.woff2', '/foods.json', '/afcd-foods.json', '/app-foods.json',
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
  '/icons/diary/breakfast.png', '/icons/diary/lunch.png', '/icons/diary/dinner.png', '/icons/diary/snacks.png',
  '/icons/diary/water.png', '/icons/diary/exercise.png', '/icons/diary/weight.png',
]);
const photoAssets = new Set([
  '/ocr/tesseract.min.js', '/ocr/worker.min.js', '/ocr/tesseract-core-lstm.wasm.js', '/ocr/eng.traineddata.gz',
]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(shellCache);
    await cache.addAll([...shell].map(path => new Request(path, { cache: 'reload' })));
    // Let the next load use the new shell even if another Calorie Desk tab is open.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== shellCache && name !== photoCache)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(fromCache('/', shellCache));
  } else if (shell.has(url.pathname)) {
    event.respondWith(fromCache(url.pathname, shellCache));
  } else if (photoAssets.has(url.pathname)) {
    event.respondWith(fromCache(url.pathname, photoCache));
  }
});

async function fromCache(path, name) {
  const cache = await caches.open(name);
  const cached = await cache.match(path);
  if (cached) return cached;
  const response = await fetch(path);
  if (response.ok && !response.redirected) {
    // A device with unavailable storage can still use the online response.
    await cache.put(path, response.clone()).catch(() => {});
  }
  return response;
}
