/* Earshot offline copy, for practice on the train. The network wins when it
   answers within three seconds; otherwise the last good copy is used. */
const CACHE = 'earshot-v1';
const SHELL = ['./', 'css/app.css', 'js/app.js', 'js/engine.js', 'js/synth.js', 'js/sound.js', 'icon.svg', 'manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Other apps share this origin, so only this app's old caches go.
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('earshot-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const font = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !font)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const old = await cache.match(e.request, { ignoreSearch: !font });
    if (font && old) return old;
    const fresh = fetch(e.request).then((r) => {
      if (r.ok || r.type === 'opaque') cache.put(e.request, r.clone());
      return r;
    });
    if (!old) return fresh;
    fresh.catch(() => {});
    const slow = new Promise((res) => setTimeout(res, 3000, old));
    return Promise.race([fresh.catch(() => old), slow]);
  })());
});
