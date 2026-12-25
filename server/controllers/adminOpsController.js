// Statistik, notifikasi Telegram, backup/restore, dan health check — khusus owner.
const { getDb } = require('../config/firebase');
const stats = require('../services/statsService');
const tg = require('../services/telegramService');
const backup = require('../services/backupService');
const { runHealth } = require('../services/healthService');
const { logAction } = require('../services/auditService');
const audit = (req, action, summary) => logAction({ actorUID: req.user.uid, actorRole: req.user.role, action, summary }).catch(() => {});

const fail = (res, status, message) => res.status(status).json({ success: false, message });

async function getStats(req, res) {
  const days = await stats.readDaily(req.query.days);
  const totals = (await getDb().ref('system/stats').once('value')).val() || {};
  return res.json({ success: true, data: { days, totals } });
}

async function getOps(req, res) {
  const sys = (await getDb().ref('system').once('value')).val() || {};
  return res.json({ success: true, data: {
    telegram: { token: !!process.env.TELEGRAM_BOT_TOKEN, chatId: !!process.env.TELEGRAM_OWNER_CHAT_ID },
    flags: await tg.readFlags(),
    backupInfo: sys.backupInfo || null,
    healthInfo: sys.healthInfo || null,
    sections: backup.SECTIONS,
    maxAccounts: await (async () => { const v = (await getDb().ref('system/maxAccountsPerDevice').once('value')).val(); return v === null || v === undefined ? 1 : Number(v) || 0; })(),
    referralBonus: await require('./accountController').readBonus(getDb()),
    push: require('../services/pushService').configured(),
  } });
}

async function putFlags(req, res) {
  const body = (req.body && req.body.flags) || {};
  const updates = {};
  tg.FLAGS.forEach((f) => { if (typeof body[f] === 'boolean') updates[f] = body[f]; });
  if (!Object.keys(updates).length) return fail(res, 400, 'Tidak ada perubahan');
  await getDb().ref('system/alerts').update(updates);
  return res.json({ success: true, data: await tg.readFlags() });
}

async function testTelegram(req, res) {
  if (!tg.configured()) return fail(res, 400, 'Isi env TELEGRAM_BOT_TOKEN dan TELEGRAM_OWNER_CHAT_ID dulu, lalu Redeploy');
  const r = await tg.sendMessage('✅ Tes notifikasi AM Premium berhasil. Bot terhubung.');
  return r.ok ? res.json({ success: true }) : fail(res, 502, 'Telegram menolak: ' + r.reason);
}

async function backupNow(req, res) {
  const r = await backup.runBackup({ sendToTelegram: true });
  await audit(req, 'backup_run', `Backup manual (${(r.bytes / 1024).toFixed(0)} KB)`);
  const { buffer, ...info } = r;
  return res.json({ success: true, data: info });
}

async function backupDownload(req, res) {
  const r = await backup.runBackup({ sendToTelegram: false });
  res.set('Content-Type', 'application/gzip');
  res.set('Content-Disposition', `attachment; filename="${r.filename}"`);
  res.set('Cache-Control', 'no-store');
  return res.send(r.buffer);
}

async function restoreBackup(req, res) {
  if (!req.body || req.body.confirm !== 'RESTORE') return fail(res, 400, 'Ketik RESTORE untuk konfirmasi');
  let sections;
  try { sections = backup.validateBackup(req.body.backup, req.body.sections); }
  catch (e) { return fail(res, 400, e.message); }
  const done = await backup.restore(sections);
  await audit(req, 'backup_restore', 'Restore: ' + Object.entries(done).map(([k, v]) => `${k}=${v}`).join(', '));
  return res.json({ success: true, data: done });
}

async function healthNow(req, res) {
  return res.json({ success: true, data: await runHealth({ alert: true }) });
}

// Akun kembar: perangkat yang dipakai >1 akun (kuat) dan IP yang sama (lemah: bisa jaringan bersama)
async function getDupes(req, res) {
  const db = getDb();
  const [dev, ips, users] = await Promise.all([db.ref('deviceLinks').once('value'), db.ref('ipLinks').once('value'), db.ref('users').once('value')]);
  const U = users.val() || {};
  const q = String((req.query && req.query.q) || '').trim().toLowerCase().replace(/^@/, '');
  const who = (uid) => {
    const u = U[uid] || {};
    return { blocked: !!(u.multiBlocked && !u.multiAllowed), suspended: u.status === 'suspended', uid, name: u.name || '?', username: u.username || '', role: u.role || 'user', createdAt: u.createdAt || 0 };
  };
  const hit = (w) => !q || [w.name, w.username, w.uid].some((x) => String(x || '').toLowerCase().includes(q));
  const groups = (snap, kind) => {
    const out = [];
    snap.forEach((c) => {
      const ids = Object.keys(c.val() || {});
      if (ids.length < 2) return;
      const users = ids.slice(0, 12).map(who);
      if (users.some(hit)) out.push({ kind, users });   // pencarian: grup tampil utuh kalau salah satu akunnya cocok
    });
    return out;
  };
  const list = [...groups(dev, 'perangkat'), ...groups(ips, 'ip')].slice(0, 60);
  return res.json({ success: true, data: list });
}

// Suspend semua akun kembar yang sudah terdeteksi (termasuk akun lama) sekaligus
async function sweepDupes(req, res) {
  const r = await require('../services/dupeService').sweepAll(getDb());
  await audit(req, 'dupe_sweep', `Suspend akun kembar: ${r.suspended.length} akun di ${r.devices} perangkat`);
  return res.json({ success: true, data: { max: r.max, devices: r.devices, count: r.suspended.length, accounts: r.suspended.slice(0, 50) } });
}
async function putReferralBonus(req, res) {
  const n = Number(req.body && req.body.bonus);
  if (!Number.isInteger(n) || n < 0 || n > 20) return fail(res, 400, 'Bonus harus angka 0–20 (0 = referral nonaktif)');
  await getDb().ref('system/referralBonus').set(n);
  await audit(req, 'referral_bonus', `Bonus referral diatur ke ${n}`);
  return res.json({ success: true, data: { bonus: n } });
}

async function putMaxAccounts(req, res) {
  const n = Number(req.body && req.body.max);
  if (!Number.isInteger(n) || n < 0 || n > 20) return fail(res, 400, 'Isi angka 0–20 (0 = tanpa batas)');
  await getDb().ref('system/maxAccountsPerDevice').set(n);
  await audit(req, 'max_accounts', `Batas akun per perangkat: ${n}`);
  return res.json({ success: true, data: { max: n } });
}
async function allowDupe(req, res) {
  const uid = String((req.body && req.body.uid) || '');
  if (!/^[A-Za-z0-9_-]{2,128}$/.test(uid)) return fail(res, 400, 'UID tidak valid');
  const allow = req.body.allow !== false;
  const dupe = require('../services/dupeService');
  const tgt = (await getDb().ref(`users/${uid}`).once('value')).val();
  if (!tgt) return fail(res, 404, 'Akun tidak ditemukan');
  if (!allow && dupe.EXEMPT_ROLES.includes(tgt.role)) return fail(res, 400, 'Owner / Tangan Kanan tidak bisa disuspend lewat fitur ini');
  if (allow) await dupe.releaseDupe(getDb(), uid); else await dupe.suspendDupe(getDb(), uid);
  await audit(req, 'dupe_allow', `${allow ? 'Izinkan' : 'Blokir'} akun ${uid}`);
  return res.json({ success: true });
}

// Catatan pendapatan manual (belum ada data penjualan di database): statsDaily/{hari}/revenue
async function addRevenue(req, res) {
  const amount = Math.round(Number(req.body && req.body.amount));
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1e10) return fail(res, 400, 'Nominal tidak valid');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.day || '')) ? req.body.day : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const note = String((req.body && req.body.note) || '').replace(/[<>]/g, '').substring(0, 80);
  const db = getDb();
  await db.ref(`statsDaily/${day}/revenue`).transaction((v) => (v || 0) + amount);
  const logRef = db.ref('revenueLog').push();
  await logRef.set({ day, amount, note, by: req.user.uid, ts: Date.now() });
  await audit(req, 'revenue_add', `Pendapatan ${day}: ${amount}${note ? ' (' + note + ')' : ''}`);
  return res.json({ success: true });
}
async function revenueLog(req, res) {
  const snap = await getDb().ref('revenueLog').orderByChild('ts').limitToLast(15).once('value');
  const out = []; snap.forEach((c) => { out.push({ id: c.key, ...c.val() }); });
  return res.json({ success: true, data: out.reverse() });
}

module.exports = { putMaxAccounts, allowDupe, sweepDupes, addRevenue, revenueLog, getDupes, putReferralBonus, getStats, getOps, putFlags, testTelegram, backupNow, backupDownload, restoreBackup, healthNow };
