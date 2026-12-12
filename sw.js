// sw.js — Service Worker untuk PWA Booking Lapangan
// Naikkan angka versi ini setiap kali kamu update tampilan/isi index.html
// supaya cache lama dibuang.
const CACHE_NAME = 'booking-lapangan-cache-v38';

// File inti yang di-cache supaya web tetap terbuka walau sinyal lemah.
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './ikon.png',
  './latar.png'
];

// Saat instal: simpan file inti ke cache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Ambil salinan TERBARU dari server (cache:'reload'), bukan dari cache browser.
      // Kalau salah satu file tidak ditemukan, instalasi tetap lanjut.
      return Promise.all(CORE_ASSETS.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((res) => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      ));
    })
  );
  self.skipWaiting();
});

// Saat aktif: hapus cache versi lama
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const lama = keys.filter((key) => key !== CACHE_NAME);
      return Promise.all(lama.map((key) => caches.delete(key)))
        .then(() => self.clients.claim())
        .then(() => {
          // Hanya saat naik versi (ada cache lama): muat ulang halaman yang sedang terbuka
          // supaya langsung memakai versi baru tanpa harus dibuka dua kali.
          if (!lama.length) return null;
          return self.clients.matchAll({ type: 'window' }).then((wins) =>
            Promise.all(wins.map((c) => (c.navigate ? c.navigate(c.url).catch(() => null) : null)))
          );
        });
    })
  );
});

// Strategi: CACHE DULU, perbarui di latar belakang (stale-while-revalidate).
// - Aplikasi terbuka cepat karena file diambil dari cache, tidak menunggu internet.
// - Salinan terbaru diunduh diam-diam dan dipakai pada pembukaan berikutnya.
// - Data booking/jadwal TIDAK lewat sini (diambil langsung dari Firebase).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  // Jangan campuri koneksi data Firebase (long-polling dsb).
  if (url.hostname.endsWith('firebaseio.com') || url.hostname.endsWith('googleapis.com')) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: false });

      const network = fetch(req, { cache: 'no-cache' })
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            cache.put(req, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        // Biarkan pembaruan tetap berjalan walau respons cache sudah dikirim.
        event.waitUntil(network);
        return cached;
      }
      const fresh = await network;
      return fresh || Response.error();
    })
  );
});
