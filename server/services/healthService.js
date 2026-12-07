// Cek kesehatan sistem: database, API provider, stok email, tingkat gagal hari ini. Alert Telegram kalau ada masalah.
const { getDb, withTimeout } = require('../config/firebase');
const { checkApiStatus } = require('./apiService');
const tg = require('./telegramService');
const stats = require('./statsService');
const waAlert = require('./waAlertService');

const LOW_EMAIL_STOCK = 10;

async function runHealth({ alert = true } = {}) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  const db = getDb();

  const t0 = Date.now();
  try { await withTimeout(db.ref('system/maintenance').once('value'), 6000, 'timeout 6 dtk'); add('Database', true, `${Date.now() - t0} ms`); }
  catch (e) { add('Database', false, e.message); }

  try {
    const r = await checkApiStatus();
    add('API provider', !!r.online, r.online ? `${r.latency} ms` : (r.error || `HTTP ${r.statusCode}`));
  } catch (e) { add('API provider', false, e.message); }

  try {
    const snap = await withTimeout(db.ref('emails').orderByChild('status').equalTo('available').once('value'), 8000, 'timeout');
    const n = snap.numChildren();
    if (await waAlert.isActive(db)) {
      // Peringatan stok dikirim lewat WhatsApp (bukan Telegram) sesuai pengaturan owner
      const low = n < (await waAlert.readSettings(db)).threshold;
      add('Stok email', true, `${n} tersedia${low ? ' (menipis, dikabari lewat WhatsApp)' : ''}`);
      await waAlert.check({ count: n, maxMs: 8000 });
    } else add('Stok email', n >= LOW_EMAIL_STOCK, `${n} tersedia${n < LOW_EMAIL_STOCK ? ` (di bawah ${LOW_EMAIL_STOCK})` : ''}`);
  } catch (e) { add('Stok email', true, 'dilewati'); }

  try {
    const [today] = (await stats.readDaily(1));
    if (today && today.total >= 10) add('Tingkat berhasil hari ini', today.successRate >= 50, `${today.successRate}% dari ${today.total} proses`);
  } catch (e) { /* abaikan */ }

  const bad = checks.filter((c) => !c.ok);
  const report = { ok: bad.length === 0, ts: Date.now(), checks };
  try { await db.ref('system/healthInfo').set({ ts: report.ts, ok: report.ok, bad: bad.map((b) => b.name) }); } catch (e) { /* abaikan */ }
  if (alert && bad.length) {
    await tg.notify('health', `⚠️ AM Premium: ada masalah\n` + bad.map((b) => `• ${b.name}: ${b.detail}`).join('\n'), { key: 'health-' + bad.map((b) => b.name).join('-'), cooldownMs: 6 * 3600 * 1000 });
  }
  return report;
}

module.exports = { runHealth };
