// Keeps the app's own files, so it opens without a connection once installed. Messages still need
// the internet. Bump VERSION whenever a file below changes.
const VERSION = "covatom-web-2";
const FILES = ["./", "index.html", "app.css", "app.js", "core.js", "store.js", "relay.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "fonts/PlusJakartaSans-Regular.ttf", "fonts/PlusJakartaSans-SemiBold.ttf",
  "fonts/PlusJakartaSans-Bold.ttf", "fonts/PlusJakartaSans-ExtraBold.ttf"];

self.addEventListener("install", e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// The network first, so a new version shows at once; the kept copy when there is no connection.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) {
      const copy = r.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
    }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html"))));
});
