
/* Good Life — Service Worker (offline-first app shell)
 *
 * Key behaviors:
 * - Precache core shell on install using Cache.addAll (MDN pattern). 【4-d5835c】
 * - Serve offline.html ONLY on failed navigation requests (web.dev offline fallback pattern). 【1-d9b9f9】【2-90db3c】
 * - Service workers require a secure context (HTTPS) or localhost. 【3-fa37c9】
 */

const CACHE_VERSION = "v2";
const APP_CACHE = `goodlife-app-${CACHE_VERSION}`;
const RUNTIME_CACHE = `goodlife-runtime-${CACHE_VERSION}`;

const OFFLINE_URL = "./offline.html";

// Core app-shell assets: must exist, otherwise install might fail.
// Keep this list aligned with your repo structure.
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.webmanifest",

  "./assets/app.css",

  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-192-maskable.png",
  "./assets/icons/icon-512-maskable.png",

  "./src/app.js",
  "./src/data/pois.json",

  "./src/ui/shell.js",
  "./src/ui/router.js",

  "./src/map/azuremaps.js"
];

// Optional assets: we try to cache them, but failure must NOT break installation.
// Example: the 3D model may not be in the repo yet.
const OPTIONAL_ASSETS = [
  "./assets/model/goodlife.glb"
];

// --- INSTALL: precache app-shell
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);

    // MDN-style addAll for core. 【4-d5835c】
    await cache.addAll(CORE_ASSETS);

    // Optional assets: best-effort
    await Promise.allSettled(
      OPTIONAL_ASSETS.map(async (url) => {
        try { await cache.add(url); } catch { /* ignore */ }
      })
    );

    self.skipWaiting();
  })());
});

// --- ACTIVATE: cleanup old caches + take control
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

// --- FETCH: cache strategies + offline fallback
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Always bypass for range requests (video/audio/partial content); avoids known issues.
  // Pattern appears in common offline-fallback examples. 【2-90db3c】
  if (request.headers && request.headers.has("range")) return;

  event.respondWith((async () => {
    // 1) Try cache first (fast)
    const cached = await caches.match(request);
    if (cached) return cached;

    // 2) Else try network
    try {
      const response = await fetch(request);

      // 3) Cache successful responses (best effort)
      // Same-origin assets go to APP_CACHE, cross-origin to RUNTIME_CACHE
      const cacheName = (url.origin === self.location.origin) ? APP_CACHE : RUNTIME_CACHE;
      const cache = await caches.open(cacheName);

      // put() can fail for some opaque responses; ignore errors
      try { await cache.put(request, response.clone()); } catch {}

      return response;
    } catch (err) {
      // 4) Offline fallback: ONLY for navigation requests
      // "pre-cache offline.html and serve it on failing navigation requests" pattern. 【1-d9b9f9】【2-90db3c】
      if (request.mode === "navigate" || request.destination === "document") {
        const cache = await caches.open(APP_CACHE);
        return (await cache.match(OFFLINE_URL)) ||
               (await cache.match("./index.html")) ||
               Response.error();
      }
      // Non-navigation request failed; rethrow
      throw err;
    }
  })());
});
