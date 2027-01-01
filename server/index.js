require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

// Tangkap error dari handler async (Express 4 tidak melakukannya otomatis)
const Layer = require('express/lib/router/layer');
const _handleRequest = Layer.prototype.handle_request;
Layer.prototype.handle_request = function (req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next();
  try {
    const result = fn(req, res, next);
    if (result && typeof result.catch === 'function') result.catch(next);
  } catch (err) {
    next(err);
  }
};

const { initFirebase, resetConnection } = require('./config/firebase');
const { generalLimiter } = require('./middleware/rateLimiter');
const { sanitizeBody, secureHeaders } = require('./middleware/security');

// Initialize Firebase Admin.
// Jangan sampai crash saat load: kalau env belum benar, function tetap hidup dan
// endpoint yang butuh database akan membalas JSON error (bukan halaman 500 HTML).
try {
  initFirebase();
} catch (err) {
  console.error('[Firebase] Init gagal:', err.message);
}

const app = express();

// Di Vercel / reverse proxy lain: wajib agar req.ip = IP asli pengunjung.
// Tanpa ini SEMUA user berbagi satu kuota rate-limit (IP proxy) dan cepat kena "Terlalu banyak request".
app.set('trust proxy', 1);

// Security headers
app.use(secureHeaders());

// CORS - in production, restrict to your domain
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? [process.env.APP_URL, `https://${process.env.VERCEL_URL}`].filter(Boolean)
    : '*',
  credentials: true,
}));

// Body parsing
// Dua endpoint butuh body lebih besar dari 10kb. Parser khusus harus dipasang SEBELUM parser global.
//  - PUT /api/auth/profile : foto profil (data URL hasil resize di browser, maks ~150kb)
//  - POST /api/admin/emails : tambah email bulk (maks 200 email)
// Foto profil: gambar kecil (~150kb). Animasi GIF/MP4 (maks 5MB) diunggah per potongan 512KB supaya muat di batas request Vercel 4,5MB
app.use('/api/auth/profile', express.json({ limit: '300kb' }));
app.use('/api/auth/anim/chunk', express.json({ limit: '900kb' }));
app.use(/^\/api\/admin\/users\/[^/]+\/anim\/chunk$/, express.json({ limit: '900kb' }));
app.use('/api/admin/emails', express.json({ limit: '40kb' }));
//  - POST /api/admin/background : gambar background (data URL hasil kompres di browser, maks ~1,5MB)
app.use('/api/admin/background', express.json({ limit: '2mb' }));
//  - POST /api/admin/songs/chunk : potongan file lagu (512KB mentah ~ 683KB base64)
app.use('/api/admin/songs/chunk', express.json({ limit: '1mb' }));
//  - POST /api/chat/upload : gambar chat (data URL hasil kompres, maks ~230kb) | /api/chat/stickers/import : daftar link
app.use('/api/admin/lyrics', express.json({ limit: '60kb' }));
app.use('/api/bot/audio/chunk', express.json({ limit: '1mb' }));   // potongan lagu dari bot WA
app.use('/api/bot/audio/finish', express.json({ limit: '60kb' }));
app.use('/api/admin/ops/restore', express.json({ limit: '4mb' }));
app.use('/api/games/save', express.json({ limit: '12kb' }));
app.use('/api/chat/upload', express.json({ limit: '400kb' }));
app.use('/api/chat/voice', express.json({ limit: '400kb' }));
app.use('/api/chat/stickers/import', express.json({ limit: '60kb' }));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// Sanitize all inputs
// Chat: teks disimpan apa adanya (dibersihkan di chatService), ditampilkan klien dengan textContent
// Bot WhatsApp (/api/bot): dibersihkan sendiri di controller
app.use((req, res, next) => (req.path.startsWith('/api/chat/') || req.path.startsWith('/api/bot/') ? next() : sanitizeBody(req, res, next)));

// Batas waktu per request API: kalau database menggantung, balas JSON jelas
// (bukan menunggu sampai Vercel memutus dengan halaman 504 kosong).
// Pengecualian:
//  - /api/health punya timeout sendiri per tahap diagnosa
//  - /api/generator/send & /verify memanggil API pihak ketiga yang memang bisa makan puluhan detik
const LONG_ROUTES = ['/api/generator/send', '/api/generator/verify', '/api/chat/stickers/import', '/api/admin/ops/backup', '/api/admin/ops/backup/download', '/api/admin/ops/restore', '/api/admin/ops/health', '/api/bot/ai', '/api/bot/audio/finish'];  // /api/bot/ai menunggu Gemini (bisa >8 detik)   // impor stiker mengunduh banyak file dari Telegram/sticker.ly
app.use('/api/', (req, res, next) => {
  const path = req.originalUrl.split('?')[0].replace(/\/+$/, '');
  if (path === '/api/health') return next();

  const isLong = LONG_ROUTES.includes(path);
  const timer = setTimeout(() => {
    if (res.headersSent) return;
    console.error('[Timeout]', req.method, req.originalUrl);
    // Balas dulu, lalu jadikan semua balasan berikutnya no-op: handler masih berjalan di belakang layar
    // dan akan memanggil res.json() lagi (tanpa ini melempar "headers already sent").
    const reply = (status, message) => {
      res.status(status).json({ success: false, message });
      const noop = function () { return this; };
      res.json = noop; res.send = noop; res.sendFile = noop; res.status = noop;
    };
    if (isLong) return reply(504, 'Server pihak ketiga terlalu lama merespons. Coba lagi.');
    // Koneksi database kemungkinan mati: buat ulang supaya request berikutnya tidak ikut menggantung
    resetConnection();
    const mutating = req.method !== 'GET';
    return reply(504, 'Database tidak merespons.' + (mutating ? ' Periksa dulu apakah perubahan sudah tersimpan sebelum mengulang.' : '') + ' Buka /api/health?deep=1 untuk diagnosa.');
  }, isLong ? 55000 : 8000);
  res.on('finish', () => clearTimeout(timer));
  res.on('close', () => clearTimeout(timer));
  next();
});

// Apply general rate limit
app.use('/api/', generalLimiter);

// URL bersih: /dashboard (bukan /pages/dashboard.html). Di Vercel ini ditangani vercel.json;
// blok ini untuk menjalankan lokal / hosting lain (mis. Pterodactyl).
const CLEAN_PAGES = ['login', 'register', 'dashboard', 'generator', 'history', 'leaderboard', 'streak', 'redeem', 'games', 'play', 'updates', 'chat', 'profile', 'admin', 'owner', 'work', 'maintenance'];
const NOT_FOUND_PAGE = path.join(__dirname, '../public/404.html');
const sendNotFound = (req, res) => res.status(404).sendFile(NOT_FOUND_PAGE);

// URL lama /pages/xxx.html sudah dihapus: tampilkan halaman "Menu tidak ditemukan"
app.use('/pages', sendNotFound);
app.get(['/404', '/404.html', '/menu-tidak-ditemukan'], sendNotFound);

// Menu dibuka lewat shell (halaman induk yang memegang backsound supaya musik tidak putus saat pindah menu).
// Isi menu sebenarnya dimuat shell di iframe dengan ?_embed=1.
const SHELL_PAGE = path.join(__dirname, '../public/shell.html');
CLEAN_PAGES.forEach((name) => {
  app.get('/' + name, (req, res) => {
    if (req.query._embed !== undefined) return res.sendFile(path.join(__dirname, '../public/pages/' + name + '.html'));
    return res.sendFile(SHELL_PAGE);
  });
});

// Halaman legal (publik, tanpa login)
['privacy', 'terms'].forEach((name) => {
  app.get('/' + name, (req, res) => res.sendFile(path.join(__dirname, '../public/' + name + '.html')));
});

// Serve static files
app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    if (filePath.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
  },
}));

// Sesi login-sebagai-user = hanya lihat
app.use('/api', require('./middleware/impersonation').impersonationGate);

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/generator', require('./routes/generator'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/redeem', require('./routes/redeem'));
app.use('/api/games', require('./routes/games'));
app.use('/api/channel', require('./routes/channel'));
app.use('/api/public', require('./routes/public'));
app.use('/api/cron', require('./routes/cron'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/bot', require('./routes/bot'));

// Health check. ?deep=1 = diagnosa koneksi database (hanya menampilkan true/false & waktu, TIDAK pernah nilai secret)
app.get('/api/health', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const base = { status: 'ok', version: process.env.APP_VERSION || require('../package.json').version, ts: Date.now() };

  // ?warm=1 dipanggil otomatis oleh browser (boot.js): bangunkan function SEKALIGUS buka koneksi database
  // selagi SDK Firebase & script lain masih diunduh, supaya request pertama user tidak kena cold start penuh.
  if (req.query.warm === '1') {
    try {
      const { getDb, withTimeout } = require('./config/firebase');
      await withTimeout(getDb().ref('system/maintenance').once('value'), 4000, 'warm timeout');
      base.db = true;
    } catch (e) {
      base.db = false;
    }
    return res.json(base);
  }

  if (req.query.deep !== '1') return res.json(base);

  const env = {};
  ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'FIREBASE_DATABASE_URL',
   'FIREBASE_API_KEY', 'OWNER_UID', 'APP_URL'].forEach((k) => { env[k] = !!process.env[k]; });

  const report = { ...base, env, region: process.env.VERCEL_REGION || null };
  try {
    const { diagnose } = require('./config/firebase');
    const d = await diagnose();
    report.database = d;
    const ok = d.credential.ok !== false && d.rest.ok !== false && d.websocket.ok !== false;
    if (!ok) report.status = 'error';
    report.hint = diagnoseHint(d);
  } catch (err) {
    report.status = 'error';
    report.database = { error: String(err && err.message ? err.message : err).slice(0, 300) };
  }
  res.status(report.status === 'ok' ? 200 : 503).json(report);
});

// Terjemahkan hasil diagnosa jadi saran langsung
function diagnoseHint(d) {
  if (d.credential.ok === false) {
    return 'Credential Firebase ditolak: FIREBASE_PRIVATE_KEY / FIREBASE_CLIENT_EMAIL salah, kunci sudah dihapus/diganti, atau jam server bermasalah. Buat service account key BARU di Firebase Console > Project settings > Service accounts, lalu isi ulang kedua env itu persis dari file JSON dan Redeploy.';
  }
  if (d.credential.emailMatchesProject === false) {
    return 'FIREBASE_CLIENT_EMAIL bukan dari project yang sama dengan FIREBASE_PROJECT_ID.';
  }
  if (d.rest.ok === false && d.rest.status === 404) {
    return 'Alamat database tidak ditemukan. Cek FIREBASE_DATABASE_URL (salin persis dari Firebase Console > Realtime Database, termasuk region mis. .asia-southeast1.firebasedatabase.app).';
  }
  if (d.rest.ok === false && (d.rest.status === 401 || d.rest.status === 403)) {
    return 'Token ditolak oleh database: service account bukan dari project database ini.';
  }
  if (d.rest.ok === false) {
    return 'Server Vercel tidak bisa menjangkau database lewat HTTPS: ' + (d.rest.error || 'tidak ada detail');
  }
  if (d.websocket.ok === false) {
    return 'REST berhasil tapi WebSocket gagal. Biasanya koneksi basi setelah function idle; coba lagi, atau pindahkan Function Region Vercel dekat region database.';
  }
  return 'Semua normal.';
}

// Firebase config for client (public keys only - never private keys)
app.get('/api/firebase-config', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400');
  const config = {
    apiKey: process.env.FIREBASE_API_KEY,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN,
    databaseURL: process.env.FIREBASE_DATABASE_URL,
    projectId: process.env.FIREBASE_PROJECT_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.FIREBASE_APP_ID,
  };
  // Only return if all keys exist
  if (!config.apiKey || !config.projectId) {
    return res.status(503).json({ success: false, message: 'Firebase belum dikonfigurasi' });
  }
  res.json({ success: true, data: config });
});

// Catch-all: URL yang tidak dikenal -> halaman "Menu tidak ditemukan"
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan' });
  }
  return sendNotFound(req, res);
});

// Global error handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  // Body JSON rusak / terlalu besar -> 400/413, bukan 500
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Format JSON tidak valid' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Data terlalu besar' });
  }

  console.error('[Error]', err && err.stack ? err.stack : err);
  // Kabari owner lewat Telegram (maks 1 pesan per jenis error per 10 menit)
  try {
    const msg = String((err && err.message) || err).substring(0, 160);
    require('./services/telegramService').notify('error', `🔴 Error server
${req.method} ${String(req.originalUrl || req.url).split('?')[0].substring(0, 80)}
${msg}`, { key: 'err-' + msg.substring(0, 30), cooldownMs: 10 * 60 * 1000 }).catch(() => {});
  } catch (e) { /* abaikan */ }
  res.status(500).json({ success: false, message: 'Terjadi kesalahan server' });
});

// Di Vercel app diexport sebagai serverless function; listen hanya untuk lokal
if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`[Server] AM Premium Generator v2.0 running on port ${PORT}`);
  });
}

module.exports = app;
