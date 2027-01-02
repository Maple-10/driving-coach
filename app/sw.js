// Offline support: the app and its models are kept on the phone after the
// first visit, so it opens instantly and works with no signal.
// Bump VERSION whenever app files change.
const VERSION = 'v28';
const CORE = [
  './', './index.html', './styles.css', './main.js', './config.js', './manifest.webmanifest',
  './lib/analysis.js', './lib/coach.js', './lib/store.js', './lib/drives.js', './lib/drivesave.js', './lib/cloud.js',
  './lib/engine.js', './lib/recorder.js', './lib/motion.js', './lib/brand.js', './lib/leaves.js', './lib/livebg.js', './lib/citybar.js', './media/welcome.jpg', './lib/practice.js', './lib/shouldertest.js', './lib/i18n.js',
  './lib/i18n/fr.js', './lib/i18n/pa.js', './lib/i18n/zh.js', './lib/i18n/ar.js', './lib/i18n/es.js',
  './lib/native.js', './lib/install.js', './lib/version.js', './lib/tester.js', './lib/errors.js', './lib/frames.js', './lib/capture/route.js',
  './lib/capture/events.js', './lib/capture/fuse.js', './lib/capture/glance.js', './lib/capture/gps.js', './lib/capture/headpose.js',
  './lib/capture/headway.js', './lib/capture/imu.js', './lib/capture/lanes.js', './lib/capture/signal.js', './vendor/firebase.mjs',
  './practice.css', './icons/icon.svg', './icons/icon-192.png',
  './get.html', './get.js', './get.css', './privacy.html', './terms.html', './safety.html', './support.html', './sample/drive.json', './legal.css', './legal.js',
];
const HEAVY = [
  './vendor/vision_bundle.mjs', './vendor/wasm/vision_wasm_internal.js', './vendor/wasm/vision_wasm_internal.wasm',
  './models/face_landmarker.task', './models/efficientdet_lite0.tflite',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // cache: 'reload' skips the browser's own HTTP cache, which could hand back
    // files up to an hour old and freeze them into this version.
    await c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })));
    // The big model files are cached in the background; failures are fine.
    c.addAll(HEAVY).catch(() => {});
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Video is asked for in pieces, which a saved copy can't answer (iPhones then
  // refuse to play it). Let it go straight to the network; offline shows the still.
  if (url.pathname.endsWith('.mp4')) return;
  // Pages: try the network first so updates show up, fall back to the copy.
  // The app itself is cached as './'; other pages (privacy, terms, safety) under
  // their own address, so opening one never replaces the app's saved copy.
  if (e.request.mode === 'navigate') {
    const scope = new URL(self.registration.scope).pathname;
    const isApp = url.pathname === scope || url.pathname === `${scope}index.html`;
    const key = isApp ? './' : url.pathname;
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(key, copy)); }
      return r;
    }).catch(async () => (await caches.match(key)) || (!isApp && await caches.match(`${url.pathname}.html`)) || caches.match('./')));
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(e.request);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok && (url.pathname.includes('/vendor/') || url.pathname.includes('/models/'))) {
      const c = await caches.open(VERSION); c.put(e.request, res.clone());
    }
    return res;
  })());
});
