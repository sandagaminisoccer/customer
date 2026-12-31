// sw.js — Service Worker untuk PWA Booking Lapangan
// VERSION dan APP_CSS diisi otomatis saat build. Kalau mengedit manual, ganti VERSION setiap deploy.
const VERSION = '6bd2855f-booking20';
const CACHE_NAME = 'booking-lapangan-' + VERSION;
const APP_CSS = 'app.973affff.css';
const INDEX_URL = new URL('./index.html', self.registration.scope).href;

// File inti: di-cache saat instal supaya web tetap terbuka walau sinyal lemah.
const CORE_ASSETS = ['./index.html', './' + APP_CSS, './manifest.json', './ikon.png', './latar.png', './logo.png'];
const PROTECTED = new Set(CORE_ASSETS.map((u) => new URL(u, self.registration.scope).href));
const MAX_RUNTIME_ENTRIES = 120;

// Host yang isinya tidak berubah per URL (SDK Firebase berversi, file font) -> cache dulu, tanpa cek ulang.
const IMMUTABLE_HOSTS = ['www.gstatic.com', 'fonts.gstatic.com'];
// File CSS ber-hash (app.xxxxxxxx.css): isinya tetap selama namanya sama.
const HASHED_ASSET = /\/app\.[0-9a-f]{8}\.css$/;

function bypass(host) {
  // Data realtime Firebase & API Google lain jangan dicampuri, KECUALI CSS font.
  if (host.endsWith('firebaseio.com') || host.endsWith('firebasedatabase.app')) return true;
  return host.endsWith('googleapis.com') && host !== 'fonts.googleapis.com';
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // cache:'reload' = ambil salinan terbaru dari server. Satu file gagal tidak menggagalkan instalasi.
      Promise.all(CORE_ASSETS.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((res) => {
            if (!res || !res.ok) return null;
            const key = url === './index.html' ? INDEX_URL : url;
            return cache.put(key, res);
          })
          .catch(() => null)
      ))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      const lama = keys.filter((key) => key !== CACHE_NAME);
      await Promise.all(lama.map((key) => caches.delete(key)));
      await self.clients.claim();
      // Hanya saat naik versi: beri tahu halaman yang terbuka. Halaman sendiri yang memutuskan
      // kapan reload (tidak dipaksa, supaya pengisian booking tidak terputus).
      if (!lama.length) return;
      const wins = await self.clients.matchAll({ type: 'window' });
      wins.forEach((c) => c.postMessage({ type: 'SW_UPDATED' }));
    })
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  const runtime = keys.filter((r) => !PROTECTED.has(r.url));
  if (runtime.length <= MAX_RUNTIME_ENTRIES) return;
  await Promise.all(runtime.slice(0, runtime.length - MAX_RUNTIME_ENTRIES).map((r) => cache.delete(r)));
}

function simpan(cache, key, res) {
  if (res && (res.ok || res.type === 'opaque') && !res.redirected) {
    return cache.put(key, res.clone()).then(() => trim(cache)).catch(() => null);
  }
  return null;
}

// File tidak berubah: ambil dari cache, hanya ke jaringan kalau belum ada.
async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    simpan(cache, req, res);
    return res;
  } catch (e) {
    return Response.error();
  }
}

// Buka halaman: tampilkan dari cache dulu (cepat), perbarui diam-diam untuk pembukaan berikutnya.
// Semua alamat halaman utama (termasuk yang pakai ?ref=... dsb) memakai SATU salinan index.html.
async function halaman(event) {
  const req = event.request;
  const url = new URL(req.url);
  const utama = url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  const key = utama ? INDEX_URL : req;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(key);
  const network = fetch(req, { cache: 'no-cache' })
    .then((res) => { simpan(cache, key, res); return res; })
    .catch(() => null);
  if (cached) { event.waitUntil(network); return cached; }
  const fresh = await network;
  if (fresh) return fresh;
  return (await cache.match(INDEX_URL)) || Response.error();
}

// File lain (gambar, ikon, CSS font, dll): cache dulu, perbarui di latar belakang.
async function staleWhileRevalidate(event) {
  const req = event.request;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  const network = fetch(req, { cache: 'no-cache' })
    .then((res) => { simpan(cache, req, res); return res; })
    .catch(() => null);
  if (cached) { event.waitUntil(network); return cached; }
  return (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (bypass(url.hostname)) return;

  if (req.mode === 'navigate') return event.respondWith(halaman(event));
  if (HASHED_ASSET.test(url.pathname) || IMMUTABLE_HOSTS.includes(url.hostname)) return event.respondWith(cacheFirst(req));
  event.respondWith(staleWhileRevalidate(event));
});
