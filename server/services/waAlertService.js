// Peringatan stok Email Sistem lewat WhatsApp. Situs (Vercel) tidak bisa menjaga sesi WhatsApp,
// jadi pesan dikirim lewat bot WhatsApp owner (di Pterodactyl) yang membuka satu endpoint HTTP.
// Kalau bot mati, situs tetap jalan normal; peringatan hanya tidak terkirim (dicatat di system/waAlertStatus).
//
// Env: WA_NOTIFY_URL  (alamat endpoint bot, mis. https://bot.contoh.com/notify)
//      WA_NOTIFY_KEY  (kunci rahasia, dikirim sebagai header x-api-key)
// Kontrak ke bot:  POST WA_NOTIFY_URL  {"to":"6281234567890","message":"teks"}  -> 200 {"ok":true}
// Pengaturan owner: system/waAlert. Status: system/waAlertStatus. Keadaan terakhir: system/waAlertState.
const axios = require('axios');
const { getDb } = require('../config/firebase');

const DEFAULTS = { enabled: false, numbers: [], threshold: 10, reminderMin: 180, notifyRecovery: true };
const MAX_NUMBERS = 5;
const AUTO_GAP_MS = 90 * 1000;      // pengecekan otomatis (dipicu generate/tambah email) paling sering tiap 90 dtk per instance
const FAIL_BACKOFF_MS = 5 * 60 * 1000;
let lastAuto = 0;

const configured = () => !!(process.env.WA_NOTIFY_URL && process.env.WA_NOTIFY_KEY);

// '0812-3456-7890' | '+62 812...' | '812...' -> '6281234567890' (null kalau tidak masuk akal)
function normalizeNumber(raw) {
  let d = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
  if (!d) return null;
  if (d.startsWith('0')) d = '62' + d.substring(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^62[0-9]{8,13}$/.test(d) ? d : null;
}

function clean(input, prev) {
  const i = input && typeof input === 'object' ? input : {};
  const base = Object.assign({}, DEFAULTS, prev || {});
  const out = {};
  out.enabled = i.enabled === undefined ? !!base.enabled : i.enabled === true;
  const rawNums = i.numbers === undefined ? base.numbers : i.numbers;
  const list = Array.isArray(rawNums) ? rawNums : String(rawNums || '').split(/[\n,;]+/);
  out.numbers = [...new Set(list.map(normalizeNumber).filter(Boolean))].slice(0, MAX_NUMBERS);
  const th = Math.floor(Number(i.threshold === undefined ? base.threshold : i.threshold));
  out.threshold = Number.isFinite(th) ? Math.max(1, Math.min(1000, th)) : DEFAULTS.threshold;
  const rm = Math.floor(Number(i.reminderMin === undefined ? base.reminderMin : i.reminderMin));
  out.reminderMin = Number.isFinite(rm) ? Math.max(15, Math.min(1440, rm)) : DEFAULTS.reminderMin;
  out.notifyRecovery = i.notifyRecovery === undefined ? base.notifyRecovery !== false : i.notifyRecovery === true;
  return out;
}
const settingsOf = (raw) => clean(raw && typeof raw === 'object' ? raw : {}, DEFAULTS);

async function readSettings(db) {
  try { return settingsOf((await (db || getDb()).ref('system/waAlert').once('value')).val()); } catch (e) { return settingsOf({}); }
}
async function isActive(db) {
  if (!configured()) return false;
  const s = await readSettings(db);
  return s.enabled && s.numbers.length > 0;
}

// Kirim satu pesan ke satu nomor lewat bot. Tidak pernah melempar error.
async function sendOne(to, message) {
  try {
    const r = await axios.post(process.env.WA_NOTIFY_URL, { to, message }, {
      headers: { 'x-api-key': process.env.WA_NOTIFY_KEY, 'Content-Type': 'application/json' }, timeout: 6000, validateStatus: () => true,
    });
    if (r.status >= 200 && r.status < 300 && r.data && r.data.ok === true) return { ok: true };
    if (r.status >= 200 && r.status < 300) return { ok: false, error: 'Alamat WA_NOTIFY_URL bukan endpoint bot (balasan tidak dikenali)' };
    return { ok: false, error: `Bot menjawab HTTP ${r.status}${r.data && r.data.message ? ': ' + String(r.data.message).substring(0, 80) : ''}` };
  } catch (e) {
    return { ok: false, error: String(e.code || e.message).substring(0, 100) };
  }
}
async function sendAll(numbers, message) {
  const rs = await Promise.all(numbers.map((n) => sendOne(n, message)));
  const failed = rs.filter((r) => !r.ok);
  return { ok: failed.length === 0, sent: rs.length - failed.length, total: rs.length, error: failed.length ? failed[0].error : '' };
}

async function countAvailable(db) {
  return (await db.ref('emails').orderByChild('status').equalTo('available').once('value')).numChildren();
}

const lowText = (n, th) => `⚠️ *AM Premium*\nStok Email Sistem menipis.\nTersisa: *${n}* (batas peringatan: ${th}).\nMohon segera tambah stok email.`;
// Level peringatan bertahap: batas owner, lalu 10, 5, dan habis (<1). Hanya level di bawah batas owner yang dipakai.
const levelsOf = (th) => [...new Set([th, 10, 5, 1].filter((x) => x <= th))].sort((a, b) => b - a);
const levelIdx = (n, th) => levelsOf(th).filter((l) => n < l).length;   // 0 = aman
const lowText2 = (n, th, idx, total) => {
  if (n < 1) return '🚫 *AM Premium*\nStok Email Sistem *HABIS* (0).\nGenerator tidak bisa dipakai sampai stok ditambah.';
  if (idx > 1 && n <= 5) return `🔴 *AM Premium*\nStok Email Sistem menipis, hampir habis.\nTersisa: *${n}*.\nSegera tambah stok email.`;
  return lowText(n, th);
};
const okText = (n) => `✅ *AM Premium*\nStok Email Sistem sudah pulih. Tersedia: *${n}*.`;

// Bandingkan stok dengan batas, kirim peringatan seperlunya.
// opts.count: stok yang sudah diketahui. opts.auto: dipicu aktivitas (dibatasi frekuensinya). opts.maxMs: batas waktu tunggu.
async function check(opts = {}) {
  const run = async () => {
    const db = getDb();
    if (!configured()) return { skipped: 'env' };
    const s = await readSettings(db);
    if (!s.enabled || !s.numbers.length) return { skipped: 'off' };
    if (opts.auto) { const now = Date.now(); if (now - lastAuto < AUTO_GAP_MS) return { skipped: 'throttle' }; lastAuto = now; }

    const n = opts.count != null ? opts.count : await countAvailable(db);
    const stRef = db.ref('system/waAlertState');
    const st = (await stRef.once('value')).val() || {};
    const now = Date.now();
    const low = n < s.threshold;
    const idx = levelIdx(n, s.threshold);
    let text = null, kind = '';
    if (low && (!st.low || idx > (st.lvl == null ? idx : st.lvl) || now - (st.lastSent || 0) >= s.reminderMin * 60000)) { text = lowText2(n, s.threshold, idx); kind = 'low'; }
    else if (!low && st.low) { if (s.notifyRecovery) { text = okText(n); kind = 'ok'; } else { await stRef.update({ low: false, n, lvl: 0 }); return { n, sent: false }; } }
    // stok naik tapi masih menipis: turunkan level tersimpan supaya penurunan berikutnya diberi tahu lagi
    if (!text && low && idx < (st.lvl == null ? idx : st.lvl)) stRef.update({ lvl: idx, n }).catch(() => {});
    if (!text) { if (st.n !== n) stRef.update({ n }).catch(() => {}); return { n, sent: false }; }
    if (st.failTs && now - st.failTs < FAIL_BACKOFF_MS && !opts.force) return { n, sent: false, skipped: 'backoff' };

    // satu pengirim saja pada satu waktu (beberapa instance serverless bisa mengecek bersamaan)
    const claim = await db.ref('system/waAlertState/lock').transaction((cur) => (cur && now - cur < 45000 ? undefined : now));
    if (!claim.committed) return { n, sent: false, skipped: 'lock' };

    const r = await sendAll(s.numbers, text);
    if (r.sent > 0) await stRef.update({ low, n, lvl: low ? idx : 0, lastSent: now, failTs: null, lock: null });
    else await stRef.update({ n, failTs: now, lock: null });
    await db.ref('system/waAlertStatus').set({ ts: now, ok: r.ok, kind, sent: r.sent, total: r.total, error: r.error || '' }).catch(() => {});
    return { n, sent: r.sent > 0, kind, result: r };
  };
  // Di Vercel proses berhenti setelah respons dikirim, jadi pemanggil menunggu sebentar (maks maxMs) dan tidak boleh gagal karenanya.
  let timer;
  try {
    const maxMs = opts.maxMs || 5000;
    return await Promise.race([run(), new Promise((res) => { timer = setTimeout(() => res({ skipped: 'timeout' }), maxMs); })]);
  } catch (e) { return { skipped: 'error', error: e.message }; } finally { clearTimeout(timer); }
}

function _reset() { lastAuto = 0; }

module.exports = { levelsOf, levelIdx, DEFAULTS, MAX_NUMBERS, configured, normalizeNumber, clean, settingsOf, readSettings, isActive, sendAll, countAvailable, check, lowText, okText, _reset };
