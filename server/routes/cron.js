// Perawatan terjadwal (Vercel Cron, lihat vercel.json). Dilindungi CRON_SECRET:
// Vercel otomatis mengirim "Authorization: Bearer <CRON_SECRET>" bila env CRON_SECRET diisi.
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { getDb } = require('../config/firebase');
const { maintainEmails } = require('../services/emailService');
const { purgeRateLimits } = require('../middleware/dbRateLimit');

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

router.get('/cleanup', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ success: false, message: 'CRON_SECRET belum diisi' });
  if (!safeEqual(req.headers.authorization || '', `Bearer ${secret}`)) {
    return res.status(401).json({ success: false, message: 'Tidak diizinkan' });
  }
  const db = getDb();
  const emails = await maintainEmails(db);        // hapus email 'used' > 7 hari, lepas kunci basi
  const rateLimits = await purgeRateLimits(db);   // bersihkan bucket rate limit yang sudah lewat
  return res.json({ success: true, data: { emails, rateLimits } });
});

// Untuk pinger gratis (mis. cron-job.org tiap 5–10 menit): GET /api/cron/health?secret=CRON_SECRET
// Alert Telegram dikirim bila ada masalah (maks 1x per 6 jam per jenis masalah).
router.get('/health', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ success: false, message: 'CRON_SECRET belum diisi' });
  const given = String(req.query.secret || '') || String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (!safeEqual(given, secret)) return res.status(401).json({ success: false, message: 'Tidak diizinkan' });
  try { await require('../controllers/communityController').runDaily(); } catch (e) { /* kuis harian opsional */ }
  const r = await require('../services/healthService').runHealth({ alert: true });
  return res.status(r.ok ? 200 : 503).json({ success: r.ok, data: r });
});

// Harian: health check (alert bila bermasalah) + backup ke Telegram + catat jumlah user untuk grafik
router.get('/daily', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ success: false, message: 'CRON_SECRET belum diisi' });
  if (!safeEqual(req.headers.authorization || '', `Bearer ${secret}`)) {
    return res.status(401).json({ success: false, message: 'Tidak diizinkan' });
  }
  const out = {};
  try { out.health = (await require('../services/healthService').runHealth({ alert: true })).ok; } catch (e) { out.health = 'error: ' + e.message; }
  try { const lv = require('../services/levelService'); out.premiumPrize = await lv.payPremiumWeek(getDb(), lv.weekInfo().prevKey); } catch (e) { out.premiumPrize = 'error: ' + e.message; }
  try { out.weeklyPrize = await require('../services/weeklyPrizeService').settleCurrent(getDb()); } catch (e) { out.weeklyPrize = 'error: ' + e.message; }
  try {
    const b = await require('../services/backupService').runBackup({ sendToTelegram: true });
    out.backup = { bytes: b.bytes, telegram: b.telegram };
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    await getDb().ref(`statsDaily/${day}/users`).set(b.counts.users || 0);
    if (b.telegram && !b.telegram.ok && require('../services/telegramService').configured()) {
      await require('../services/telegramService').notify('health', '⚠️ Backup otomatis gagal dikirim: ' + b.telegram.reason, { key: 'backup-fail', cooldownMs: 20 * 3600 * 1000 });
    }
  } catch (e) { out.backup = 'error: ' + e.message; }
  return res.json({ success: true, data: out });
});

module.exports = router;
