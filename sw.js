const CACHE = "oss-daily-wod-v13";
// App shell files that decide which version runs. These are fetched network-first
// so a new push shows up on the next open without a hard refresh.
const FRESH_EXT = [".html", ".js", ".css", ".json", ".webmanifest"];
const SHELL = [
  "./",
  "./index.html",
  "./css/app.css",
  "./js/app.js",
  "./js/generator.js",
  "./js/audio.js",
  "./data/exercises.json",
  "./data/drills.json",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-180.png",
  "./icons/icon-512-maskable.png",
  "./icons/logo-header.png",
  "./icons/logo-header@2x.png",
  "./icons/logo-header@3x.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

function wantsFresh(request, url) {
  if (request.mode === "navigate") return true;
  if (url.pathname.endsWith("/")) return true;
  return FRESH_EXT.some((ext) => url.pathname.endsWith(ext));
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    // Bypass the browser HTTP cache (GitHub Pages sends max-age=600).
    const response = await fetch(request, { cache: "no-cache" });
    if (response && response.status === 200) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const fallback = await cache.match("./index.html");
      if (fallback) return fallback;
    }
    return Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fetched = fetch(request)
    .then((response) => {
      if (response && response.status === 200) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || fetched;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(wantsFresh(request, url) ? networkFirst(request) : staleWhileRevalidate(request));
});
