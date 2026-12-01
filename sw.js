const C = "ajanda-v2";
const FILES = ["./", "index.html", "style.css", "app.js", "manifest.json", "icon.svg", "icon.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))));
// Önce ağ, yoksa önbellek: güncellemeler hemen gelir, internetsiz de açılır
self.addEventListener("fetch", e => e.respondWith(
  fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request))
));
