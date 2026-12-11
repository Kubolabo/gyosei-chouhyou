// スマート行政書士帳票 スマホ版PWA オフラインキャッシュ Service Worker
const CACHE_NAME = "smart-gyosei-pwa-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./config.js",
  "./sync_engine.js",
  "./gdrive_sync.js",
  "./pwa_host.js",
  "./app_core.js",
  "./favicon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/tailwind.js",
  "./assets/fontawesome.min.css",
  "./assets/webfonts/fa-solid-900.woff2",
  "./assets/webfonts/fa-regular-400.woff2",
  "./assets/webfonts/fa-brands-400.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp && resp.status === 200 && event.request.method === "GET") {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      }).catch(() => caches.match("./index.html"));
    })
  );
});
