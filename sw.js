
/* Good Life — Service Worker (offline-first app shell) */

const CACHE_VERSION = "v3";
const APP_CACHE = `goodlife-app-${CACHE_VERSION}`;
const RUNTIME_CACHE = `goodlife-runtime-${CACHE_VERSION}`;
const OFFLINE_URL = "./offline.html";

/**
 * Core assets MUST exist. Keep aligned with repo structure.
 * IMPORTANT: do not include files that might not be present, otherwise install fails.
 */
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.webmanifest",
  "./assets/app.css",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./src/app.js",
  "./src/data/pois.json",
  "./src/ui/shell.js",
  "./src/ui/router.js",
  "./src/map/azuremaps.js"
];

// Optional assets: best-effort cache; failures won't break installation.
const OPTIONAL_ASSETS = [
  "./assets/icons/icon-192-maskable.png",
  "./assets/icons/icon-512-maskable.png",
  "./assets/model/goodlife.glb"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await cache.addAll(CORE_ASSETS);

    await Promise.allSettled(
      OPTIONAL_ASSETS.map(async (url) => {
        try { await cache.add(url); } catch { /* ignore */ }
      })
    );

    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => ![APP_CACHE, RUNTIME_CACHE].includes(k))
        .map((k) => caches.delete(k))
    );
    self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Only handle GET requests; let others pass through.
  if (req.method !== "GET") return;

  // Avoid issues with partial content requests
  if (req.headers && req.headers.has("range")) return;

  event.respondWith((async () => {
    const url = new URL(req.url);

    // 1) Cache-first for same-origin app shell assets
    const cached = await caches.match(req);
    if (cached) return cached;

    // 2) Network
    try {
      const res = await fetch(req);

      // 3) Cache successful responses (best-effort)
      const cacheName = (url.origin === self.location.origin) ? APP_CACHE : RUNTIME_CACHE;
      const cache = await caches.open(cacheName);
      try { await cache.put(req, res.clone()); } catch { /* ignore */ }

      return res;
    } catch (err) {
      // 4) Offline fallback ONLY for navigations/documents
      const isNav = req.mode === "navigate" || req.destination === "document";
      if (isNav) {
        const cache = await caches.open(APP_CACHE);
        return (await cache.match(OFFLINE_URL))
          || (await cache.match("./index.html"))
          || Response.error();
      }
      throw err;
    }
  })());
});
