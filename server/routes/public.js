const express = require('express');
const router = express.Router();
const { getDb } = require('../config/firebase');
const { checkApiStatus } = require('../services/apiService');
const { readPlaylist } = require('../services/playlistService');
const { readTicker } = require('../services/tickerService');
const birthdaySvc = require('../services/birthdayService');
const { streamSong } = require('../controllers/songController');
const extras = require('../controllers/songExtrasController');
const { adsOf } = require('../services/adsService');

const DEFAULT_BACKSOUND_URL = 'https://u.pone.rs/lgqzjhof.mp3';

// Info background untuk klien. Gambar upload disajikan lewat /api/public/background?v=<versi>
// (data gambar disimpan terpisah dari 'system' supaya /status tetap kecil).
function backgroundInfo(sys) {
  const version = sys.bgVersion || 0;
  const isUpload = sys.bgSource === 'upload';
  const url = isUpload ? (sys.bgHasUpload === true ? `/api/public/background?v=${version}` : '') : (sys.bgUrl || '');
  const blur = Number.isFinite(Number(sys.bgBlur)) ? Math.min(24, Math.max(0, Number(sys.bgBlur))) : 6;
  return { enabled: sys.bgEnabled === true && !!url, url, blur, version };
}

router.get('/background', async (req, res) => {
  const db = getDb();
  const snap = await db.ref('backgroundAsset').once('value');
  const asset = snap.val();
  if (!asset || typeof asset.data !== 'string') {
    return res.status(404).json({ success: false, message: 'Background tidak ada' });
  }
  const type = asset.type === 'png' || asset.type === 'webp' ? asset.type : 'jpeg';
  const buf = Buffer.from(asset.data.slice(asset.data.indexOf(',') + 1), 'base64');
  res.set({
    'Content-Type': `image/${type}`,
    'X-Content-Type-Options': 'nosniff',
    // URL selalu membawa ?v=<versi>, jadi aman di-cache lama; ganti gambar = URL baru
    'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
  });
  return res.send(buf);
});

// Lagu yang diupload owner (mendukung HTTP Range). Lihat controllers/songController.js
router.get('/song/:id', streamSong);
router.get('/lyrics', extras.getLyrics);
router.get('/role-colors', require('../controllers/roleColorController').getPublic);
router.get('/ui-config', require('../controllers/uiConfigController').getPublic);
// PP bergerak (GIF/MP4). URL selalu membawa ?v=<versi> jadi aman di-cache. MP4 butuh HTTP Range (Safari).
router.get('/avatar/:file', async (req, res) => {
  const m = /^([A-Za-z0-9_-]{6,128})\.(gif|mp4)$/.exec(String(req.params.file || ''));
  if (!m) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const db = getDb();
  const meta = (await db.ref(`userAnimMeta/${m[1]}`).once('value')).val();
  if (!meta || meta.t !== m[2] || !meta.n) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const parts = await Promise.all(Array.from({ length: meta.n }, (_, i) => db.ref(`userAnimData/${m[1]}/${i}`).once('value').then((x) => x.val())));
  if (parts.some((x) => typeof x !== 'string')) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const buf = Buffer.concat(parts.map((x) => Buffer.from(x, 'base64')));
  const range = require('../services/songService').parseRange(req.headers.range, buf.length);
  const head = { 'Content-Type': m[2] === 'gif' ? 'image/gif' : 'video/mp4', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' };
  if (!range) { res.set({ ...head, 'Content-Range': `bytes */${buf.length}` }); return res.status(416).end(); }
  if (!range.partial) { res.set({ ...head, 'Content-Length': String(buf.length) }); return res.send(buf); }
  res.set({ ...head, 'Content-Range': `bytes ${range.start}-${range.end}/${buf.length}`, 'Content-Length': String(range.end - range.start + 1) });
  return res.status(206).send(buf.subarray(range.start, range.end + 1));
});

// Banner profil hasil unggahan (MP4). Versi di ?v= jadi aman di-cache lama.
router.get('/banner/:file', async (req, res) => {
  const m = /^([A-Za-z0-9_-]{6,128})\.mp4$/.exec(String(req.params.file || ''));
  if (!m) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const db = getDb();
  const meta = (await db.ref(`userBannerMeta/${m[1]}`).once('value')).val();
  if (!meta || !meta.n) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const parts = await Promise.all(Array.from({ length: meta.n }, (_, i) => db.ref(`userBannerData/${m[1]}/${i}`).once('value').then((x) => x.val())));
  if (parts.some((x) => typeof x !== 'string')) return res.status(404).json({ success: false, message: 'Tidak ditemukan' });
  const buf = Buffer.concat(parts.map((x) => Buffer.from(x, 'base64')));
  const range = require('../services/songService').parseRange(req.headers.range, buf.length);
  const head = { 'Content-Type': 'video/mp4', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' };
  if (!range) { res.set({ ...head, 'Content-Range': `bytes */${buf.length}` }); return res.status(416).end(); }
  if (!range.partial) { res.set({ ...head, 'Content-Length': String(buf.length) }); return res.send(buf); }
  res.set({ ...head, 'Content-Range': `bytes ${range.start}-${range.end}/${buf.length}`, 'Content-Length': String(range.end - range.start + 1) });
  return res.status(206).send(buf.subarray(range.start, range.end + 1));
});

// Public announcements (active only) — di-cache di edge Vercel supaya tidak kena cold start
router.get('/announcements', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
  const db = getDb();
  const snap = await db.ref('announcements').orderByChild('active').equalTo(true).once('value');
  const items = [];
  snap.forEach(child => {
    const v = child.val();
    if (v.active) items.push({ id: child.key, title: v.title, content: v.content, priority: v.priority, createdAt: v.createdAt });
  });
  items.sort((a, b) => (b.priority || 0) - (a.priority || 0) || (b.createdAt || 0) - (a.createdAt || 0));
  return res.json({ success: true, data: items });
});

// Status API pihak ketiga. TIDAK memakai database/token: status layanan harus tetap
// bisa diperiksa walau database sedang bermasalah. Hasil di-cache 30 dtk (apiService) & di edge Vercel.
router.get('/api-status', async (req, res) => {
  res.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
  const status = await checkApiStatus();
  return res.json({ success: true, data: status });
});

// System status (maintenance, version)
// Cache memori 15 dtk di server (instance yang sama) + cache CDN 30 dtk: ribuan permintaan klien jadi segelintir baca database.
let statusCache = { t: 0, body: null };
router.get('/status', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=300');
  if (statusCache.body && Date.now() - statusCache.t < 15000) return res.json(statusCache.body);
  const db = getDb();
  const snap = await db.ref('system').once('value');
  const sys = snap.val() || {};
  const body = {
    success: true,
    data: {
      maintenance: sys.maintenance === true,
      maintenanceMessage: sys.maintenanceMessage || '',
      adsEnabled: sys.adsEnabled !== false,
      ads: sys.adsEnabled === false ? [] : adsOf(sys).filter((a) => a.enabled !== false).map((a) => ({ id: a.id, label: a.label, title: a.title, text: a.text, button: a.button, url: a.url })),
      genLock: sys.genLock === true,
      genLockMessage: sys.genLockMessage || '',
      appVersion: sys.appVersion || process.env.APP_VERSION || require('../../package.json').version,
      apiStatus: sys.apiStatus || 'unknown',
      // Backsound: default aktif; owner bisa mengganti URL & default aktif/nonaktif
      backsound: {
        enabled: sys.backsoundEnabled !== false,
        url: sys.backsoundUrl || DEFAULT_BACKSOUND_URL,
        // Playlist (kosong = klien memakai 'url' di atas sebagai satu-satunya lagu)
        playlist: readPlaylist(sys.backsoundPlaylist),
      },
      // Background kustom (default nonaktif = tampilan bawaan)
      background: backgroundInfo(sys),
      // Tampilan dashboard: 'gray' (bawaan) atau 'rgb' (RGB bergerak)
      dashboardStyle: sys.dashboardStyle === 'rgb' ? 'rgb' : 'gray',
      // Tata letak bawaan untuk semua user ('v2' = baru, 'classic') dan tema musiman ('auto' mengikuti tanggal)
      layoutDefault: sys.layoutDefault === 'classic' ? 'classic' : 'v2',
      season: ['none', 'christmas', 'newyear', 'ramadan', 'eid', 'birthday'].includes(sys.season) ? sys.season : 'auto',
      birthdays: birthdaySvc.read(sys.birthdays).map((b) => ({ n: b.name, r: b.role || '', d: b.day, m: b.month })),
      // Running text di Dashboard
      ticker: readTicker(sys.ticker),
    }
  };
  statusCache = { t: Date.now(), body };
  return res.json(body);
});

module.exports = router;
