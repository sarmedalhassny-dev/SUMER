/* SUMER service worker: network-first for pages, cache-first for static assets, never caches the API. */
const CACHE = "sumer-v6";
const PRECACHE = [
  "index.html",
  "about.html",
  "cities.html",
  "charge.html",
  "assets/js/charge.js",
  "subscribe.html",
  "404.html",
  "assets/css/sumer.css",
  "assets/js/i18n.js",
  "assets/js/app.js",
  "assets/js/home.js",
  "assets/js/subscribe.js",
  "assets/img/seal.png",
  "assets/img/scooter.png",
  "assets/img/seal-lg.png",
  "assets/img/logo-mark.svg",
  "assets/img/logo-seal-192.png",
  "assets/img/wordmark-gold.png",
  "assets/img/wordmark-brown.png",
  "assets/data/site.json",
  "assets/js/sumer3d.js",
  "favicon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin")) {
    return;
  }

  if (req.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname.endsWith(".js") || url.pathname.endsWith(".css")) {
    // Network first so edits appear immediately; fall back to cache offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
