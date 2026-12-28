// Wajib join grup WhatsApp sebelum Generator bisa dipakai. Channel hanya disarankan (tidak bisa dicek).
// Pengaturan owner: system/joinGate = { items: [{ id, name, type: 'group'|'channel', link, required, jid? }] } (maks 10).
// Data user: users/{uid}/joinPhone, joinPhoneAt, joinCheck {t, ok}. Nomor unik: joinPhones/{nomor} = uid. Klaim: joinClaim/{KODE} = {uid, exp}, joinClaimUid/{uid} = KODE.
// Pengecekan keanggotaan dilakukan bot (POST {WA_NOTIFY_URL dengan /notify -> /join/check}); nomor diverifikasi terbalik: user mengirim kode ke bot, bot memanggil /api/bot/join-claim.
const axios = require('axios');
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { normalizeNumber } = require('./waAlertService');

const MAX_ITEMS = 10;
const CACHE_MS = 2 * 60 * 1000;          // hasil cek per user dipakai ulang selama ini
const ENFORCE_MS = 2 * 60 * 1000;        // middleware generate: cek ulang ke bot kalau hasil lebih tua dari ini
const PHONE_CHANGE_MS = 30 * 24 * 3600 * 1000;

const configured = () => !!(process.env.WA_NOTIFY_URL && process.env.WA_NOTIFY_KEY);
const botBase = () => String(process.env.WA_NOTIFY_URL || '').replace(/\/+$/, '').replace(/\/notify$/, '');
const hdr = () => ({ 'x-api-key': process.env.WA_NOTIFY_KEY, 'Content-Type': 'application/json' });

const GROUP_RE = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{10,40})\/?(\?.*)?$/;
const TIKTOK_RE = /^https:\/\/((www|vm|vt|m)\.)?tiktok\.com\/[^\s]{1,150}$/;
const CHAN_RE = /^https:\/\/whatsapp\.com\/channel\/([A-Za-z0-9_-]{8,60})\/?(\?.*)?$/;

function cleanItems(input, prev) {
  const list = Array.isArray(input) ? input : [];
  const old = new Map((Array.isArray(prev) ? prev : []).map((x) => [x.id, x]));
  const out = [];
  for (const raw of list.slice(0, MAX_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = raw.type === 'channel' ? 'channel' : raw.type === 'tiktok' ? 'tiktok' : 'group';
    const link = String(raw.link || '').trim().slice(0, 200);
    if (!({ group: GROUP_RE, channel: CHAN_RE, tiktok: TIKTOK_RE })[type].test(link)) throw Object.assign(new Error('Link ' + ({ group: 'grup', channel: 'channel', tiktok: 'TikTok' })[type] + ' tidak valid: ' + link.slice(0, 60)), { status: 400 });
    const name = String(raw.name || '').replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, 40) || ({ group: 'Grup WhatsApp', channel: 'Channel WhatsApp', tiktok: 'TikTok' })[type];
    const id = /^[a-z0-9]{6,12}$/.test(String(raw.id || '')) ? raw.id : crypto.randomBytes(5).toString('hex');
    const prevItem = old.get(id);
    out.push({
      id, name, type, link,
      required: type === 'group' && raw.required !== false,   // channel selalu opsional
      jid: prevItem && prevItem.link === link && prevItem.jid ? prevItem.jid : null,
    });
  }
  return out;
}

async function readItems(db) {
  try {
    const v = (await (db || getDb()).ref('system/joinGate/items').once('value')).val();
    const arr = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
    return arr.filter((x) => x && x.link).slice(0, MAX_ITEMS);
  } catch (e) { return []; }
}
async function writeItems(db, items) { await db.ref('system/joinGate/items').set(items); }
async function readEnabled(db) {
  try { return (await (db || getDb()).ref('system/joinGate/enabled').once('value')).val() !== false; } catch (e) { return true; }
}
async function writeEnabled(db, on) { await db.ref('system/joinGate/enabled').set(on !== false && on !== 'false' && on !== 0); }
async function readBotNumber(db) {
  try { const v = (await (db || getDb()).ref('system/joinGate/botNumber').once('value')).val(); return normalizeNumber(v) || intlNumber(v) || normalizeNumber(process.env.JOIN_BOT_NUMBER) || null; } catch (e) { return normalizeNumber(process.env.JOIN_BOT_NUMBER) || null; }
}
async function readDonate(db) {
  try { const v = (await (db || getDb()).ref('system/joinGate/donateUrl').once('value')).val(); return typeof v === 'string' && /^https:\/\//.test(v) ? v : ''; } catch (e) { return ''; }
}
async function writeDonate(db, raw) {
  const v = String(raw || '').trim();
  if (v) {
    let u; try { u = new URL(v); } catch (e) { throw Object.assign(new Error('Link donasi tidak valid'), { status: 400 }); }
    if (u.protocol !== 'https:' || u.username || u.password || v.length > 300) throw Object.assign(new Error('Link donasi harus https:// (maks 300 karakter)'), { status: 400 });
  }
  await db.ref('system/joinGate/donateUrl').set(v || null);
  return v;
}
async function writeBotNumber(db, raw) {
  const n = String(raw || '').trim() ? (normalizeNumber(raw) || intlNumber(raw)) : '';
  if (String(raw || '').trim() && !n) throw Object.assign(new Error('Nomor bot tidak valid'), { status: 400 });
  await db.ref('system/joinGate/botNumber').set(n || null);
  return n || null;
}

// ── bot ──
// Mengembalikan { ok:true, results:{id: true|false|null}, resolved:{id: jid} } atau { ok:false, error }
const svc = {};
svc.checkViaBot = async function checkViaBot(number, items) {
  if (!configured()) return { ok: false, error: 'WA_NOTIFY belum diisi' };
  try {
    const r = await axios.post(botBase() + '/join/check', { number, items: items.map((i) => ({ id: i.id, link: i.link, jid: i.jid || undefined })) }, { headers: hdr(), timeout: 20000, validateStatus: () => true });
    if (r.status >= 200 && r.status < 300 && r.data && r.data.ok === true && r.data.results) return { ok: true, results: r.data.results, resolved: r.data.resolved || {} };
    return { ok: false, error: (r.data && r.data.message) || 'Bot menolak (HTTP ' + r.status + ')' };
  } catch (e) { return { ok: false, error: 'Bot tidak bisa dihubungi' }; }
};

// Nomor bot pengecek yang sedang tersambung (kolam di bot). Dipakai acak untuk menerima kode; kosong/gagal -> nomor bot di pengaturan owner.
let numCache = { t: 0, list: [] };
svc.joinNumbers = async function joinNumbers() {
  if (Date.now() - numCache.t < 20000) return numCache.list;
  let list = [];
  try {
    if (configured()) {
      const r = await axios.get(botBase() + '/join/numbers', { headers: hdr(), timeout: 4000, validateStatus: () => true });
      if (r.status === 200 && r.data && r.data.ok === true && Array.isArray(r.data.numbers)) list = r.data.numbers.map(intlNumber).filter(Boolean);
    }
  } catch (e) { list = []; }
  numCache = { t: Date.now(), list };
  return list;
};
const resetNumCache = () => { numCache = { t: 0, list: [] }; };

// ── status ──
const publicItem = (i, member) => ({ id: i.id, name: i.name, type: i.type, link: i.link, required: !!i.required, member });
const maskPhone = (p) => (p ? p.slice(0, 4) + '****' + p.slice(-3) : null);

/**
 * Hitung status wajib join seorang user.
 * Hasil: { enabled, exempt, ok, phase: 'phone'|'check'|'done', phone, items:[...], error? }
 *  - ok       : boleh memakai Generator
 *  - member   : true / false / null (null = tidak bisa dicek: channel atau grup yang tidak terbaca bot)
 */
async function evaluate(db, uid, user, { force = false } = {}) {
  const items = await readItems(db);
  if (!items.length || !(await readEnabled(db))) return { enabled: false, ok: true, phase: 'done', items: [] };
  if (user && user.role === 'owner') return { enabled: true, exempt: true, ok: true, phase: 'done', items: items.map((i) => publicItem(i, null)) };
  const phone = user && user.joinPhone ? String(user.joinPhone) : null;
  if (!phone) return { enabled: true, ok: false, phase: 'phone', phone: null, items: items.map((i) => publicItem(i, null)) };

  const cache = user.joinCheck;
  if (!force && cache && Date.now() - (cache.t || 0) < CACHE_MS && cache.res) {
    const byId = cache.res;
    const view = items.map((i) => publicItem(i, byId[i.id] === undefined ? null : byId[i.id]));
    return { enabled: true, ok: !!cache.ok, phase: cache.ok ? 'done' : 'check', phone: maskPhone(phone), items: view, cached: true };
  }
  const r = await svc.checkViaBot(phone, items);
  if (!r.ok) return { enabled: true, ok: false, phase: 'check', phone: maskPhone(phone), items: items.map((i) => publicItem(i, null)), error: r.error || 'Bot tidak bisa dihubungi' };

  const res = {};
  for (const i of items) res[i.id] = i.type !== 'group' ? null : (r.results[i.id] === true ? true : r.results[i.id] === false ? false : null);
  // grup wajib yang tidak terbaca bot = pengecekan bermasalah (jangan loloskan diam-diam)
  const unreadable = items.filter((i) => i.required && i.type === 'group' && res[i.id] === null);
  if (unreadable.length) {
    return { enabled: true, ok: false, phase: 'check', phone: maskPhone(phone), items: items.map((i) => publicItem(i, res[i.id])), error: 'Bot belum bisa membaca grup: ' + unreadable.map((i) => i.name).join(', ') };
  }
  const ok = !items.some((i) => i.required && res[i.id] === false);
  // simpan jid yang berhasil dikenali bot supaya tidak dicari ulang
  try {
    const rs = r.resolved || {};
    if (items.some((i) => rs[i.id] && rs[i.id] !== i.jid)) await writeItems(db, items.map((i) => (rs[i.id] ? Object.assign({}, i, { jid: rs[i.id] }) : i)));
  } catch (e) { /* abaikan */ }
  // user yang sudah pernah lolos tidak dikunci lagi: keluar grup = limit dikurangi (joinPenaltyService)
  let penalty = null;
  try { penalty = await require('./joinPenaltyService').apply(db, uid, user, items, res, ok); } catch (e) { console.warn('[joinPenalty]', e.message); }
  const okEff = ok || require('./joinPenaltyService').isVerified(user);
  try { await db.ref(`users/${uid}/joinCheck`).set({ t: Date.now(), ok: okEff, res }); } catch (e) { /* abaikan */ }
  return { enabled: true, ok: okEff, phase: okEff ? 'done' : 'check', phone: maskPhone(phone), items: items.map((i) => publicItem(i, res[i.id])), penalty };
}

// ── nomor: verifikasi terbalik (user mengirim kode ke bot) ──
const CLAIM_TTL_MS = 10 * 60 * 1000;
const CODE_RE = /^(HANZLUVNALT-[A-Z0-9]{5}|HANZNECA-[A-Z0-9]{5}|HANZ-VERIF-[A-Z0-9]{5}|HANZ-[A-Z0-9]{5}|JOIN-[A-Z0-9]{6})$/;   // format sebelumnya masih diterima (kode yang sudah beredar)
// Nomor internasional dari bot (sudah baku, tanpa 0 di depan): 8-15 digit. Ketikan manual (owner) 08xx tetap diubah ke 62.
const intlNumber = (raw) => { const d = String(raw == null ? '' : raw).replace(/\D/g, ''); return /^[1-9]\d{7,14}$/.test(d) ? d : null; };
const randCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 5; i++) c += A[crypto.randomInt(0, A.length)]; return 'HANZLUVNALT-' + c; };

function changeBlock(user) {
  if (user.joinPhone && user.joinPhoneAt && Date.now() - user.joinPhoneAt < PHONE_CHANGE_MS) {
    const days = Math.ceil((PHONE_CHANGE_MS - (Date.now() - user.joinPhoneAt)) / 86400000);
    return { status: 429, message: 'Nomor baru bisa diganti lagi dalam ' + days + ' hari' };
  }
  return null;
}

async function startClaim(db, uid, user) {
  const blocked = changeBlock(user);
  if (blocked) return blocked;
  const pool = await svc.joinNumbers();
  const botNumber = pool.length ? pool[crypto.randomInt(0, pool.length)] : await readBotNumber(db);
  if (!botNumber) return { status: 503, message: 'Nomor bot belum diatur' };
  let code = (await db.ref(`joinClaimUid/${uid}`).once('value')).val();
  const cur = code ? (await db.ref(`joinClaim/${code}`).once('value')).val() : null;
  if (!cur || cur.uid !== uid || Date.now() > (cur.exp || 0) - 60000) {
    if (code) { try { await db.ref(`joinClaim/${code}`).remove(); } catch (e) { /* abaikan */ } }
    code = randCode();
    await db.ref(`joinClaim/${code}`).set({ uid, exp: Date.now() + CLAIM_TTL_MS });
    await db.ref(`joinClaimUid/${uid}`).set(code);
  }
  return { status: 200, message: 'OK', data: { code, botNumber, link: `https://wa.me/${botNumber}?text=${encodeURIComponent(code)}` } };
}

// Dipanggil bot setelah user mengirim kode. number = nomor pengirim (dibaca bot dari WhatsApp).
async function claimByBot(db, rawCode, rawNumber) {
  const code = String(rawCode || '').trim().toUpperCase();
  const phone = intlNumber(rawNumber);
  if (!CODE_RE.test(code)) return { status: 400, message: 'Kode salah' };
  if (!phone) return { status: 400, message: 'Nomor WhatsApp tidak valid' };
  const rec = (await db.ref(`joinClaim/${code}`).once('value')).val();
  if (!rec || !rec.uid) return { status: 400, message: 'Kode salah' };
  if (Date.now() > (rec.exp || 0)) { await db.ref(`joinClaim/${code}`).remove(); return { status: 400, message: 'Kode kedaluwarsa', uid: rec.uid }; }
  const uid = rec.uid;
  const user = (await db.ref(`users/${uid}`).once('value')).val() || {};
  if (user.joinPhone === phone) return { status: 200, message: 'Nomor terverifikasi', data: { phone: maskPhone(phone), uid } };
  const blocked = changeBlock(user);
  if (blocked) return { ...blocked, uid };
  const tx = await db.ref(`joinPhones/${phone}`).transaction((cur) => (cur && cur !== uid ? undefined : uid));
  if (!tx || !tx.committed) return { status: 409, message: 'Nomor ini sudah dipakai akun lain', uid };
  if (user.joinPhone && user.joinPhone !== phone) { try { await db.ref(`joinPhones/${user.joinPhone}`).remove(); } catch (e) { /* abaikan */ } }
  await db.ref(`users/${uid}`).update({ joinPhone: phone, joinPhoneAt: Date.now(), joinCheck: null, joinVerifiedAt: null });
  // kode dibiarkan sampai semua grup terpenuhi (finishClaim), supaya user bisa kirim ulang setelah join
  return { status: 200, message: 'Nomor terverifikasi', data: { phone: maskPhone(phone), uid } };
}

// Bot melaporkan ada yang keluar/masuk grup: cek ulang tiap nomor (hasil dipakai untuk pengurangan limit)
async function recheckNumbers(db, numbers) {
  let n = 0;
  for (const raw of (Array.isArray(numbers) ? numbers : []).slice(0, 20)) {
    const phone = intlNumber(raw);
    if (!phone) continue;
    const uid = (await db.ref(`joinPhones/${phone}`).once('value')).val();
    if (!uid || typeof uid !== 'string') continue;
    const user = (await db.ref(`users/${uid}`).once('value')).val();
    if (!user || user.joinPhone !== phone) continue;
    await evaluate(db, uid, user, { force: true });
    n++;
  }
  return n;
}
// Grup wajib yang perlu dipantau bot (bot hanya melapor kalau grupnya ada di daftar ini)
async function watchList(db) {
  return (await readItems(db)).filter((i) => i.required && i.type === 'group').map((i) => ({ link: i.link, jid: i.jid || null }));
}

// Catatan hasil verifikasi per user (tampil di halaman Wajib Join). Bot tidak membalas apa pun di WhatsApp.
const LOG_MAX = 8;
async function logClaim(db, uid, level, msg) {
  if (!uid) return;
  try {
    const cur = (await db.ref(`joinLog/${uid}`).once('value')).val();
    const list = (Array.isArray(cur) ? cur : []).filter(Boolean).slice(0, LOG_MAX - 1);
    list.unshift({ t: Date.now(), l: level, m: String(msg || '').slice(0, 200) });
    await db.ref(`joinLog/${uid}`).set(list);
  } catch (e) { /* log tidak boleh menggagalkan verifikasi */ }
}
async function readLog(db, uid) {
  try { const v = (await db.ref(`joinLog/${uid}`).once('value')).val(); return Array.isArray(v) ? v.filter(Boolean) : []; } catch (e) { return []; }
}

// Hapus semua nomor terverifikasi + kode klaim. Semua user harus verifikasi nomor lagi.
async function resetAll(db) {
  const [phones, claims, codes] = await Promise.all([
    db.ref('joinPhones').once('value'), db.ref('joinClaimUid').once('value'), db.ref('joinClaim').once('value'),
  ]);
  const upd = {};
  let users = 0;
  const pv = phones.val() || {};
  for (const phone of Object.keys(pv)) {
    upd[`joinPhones/${phone}`] = null;
    const uid = pv[phone];
    if (uid && typeof uid === 'string') { upd[`users/${uid}/joinPhone`] = null; upd[`users/${uid}/joinPhoneAt`] = null; upd[`users/${uid}/joinCheck`] = null; upd[`users/${uid}/joinVerifiedAt`] = null; users++; }
  }
  for (const uid of Object.keys(claims.val() || {})) upd[`joinClaimUid/${uid}`] = null;
  for (const code of Object.keys(codes.val() || {})) upd[`joinClaim/${code}`] = null;
  upd.joinLog = null;
  if (Object.keys(upd).length) await db.ref().update(upd);
  return { users, phones: Object.keys(pv).length };
}

async function finishClaim(db, uid, code) {
  try { await db.ref(`joinClaim/${String(code || '').toUpperCase()}`).remove(); } catch (e) { /* abaikan */ }
  try { await db.ref(`joinClaimUid/${uid}`).remove(); } catch (e) { /* abaikan */ }
}

// Middleware untuk endpoint generate: blokir kalau belum memenuhi wajib join.
async function requireJoin(req, res, next) {
  try {
    const db = getDb();
    const items = await readItems(db);
    if (!items.length || (req.user && req.user.role === 'owner') || !(await readEnabled(db))) return next();
    const user = (await db.ref(`users/${req.user.uid}`).once('value')).val() || {};
    user.role = req.user.role;
    const c = user.joinCheck;
    if (user.joinPhone && c && c.ok === true && Date.now() - (c.t || 0) < ENFORCE_MS) return next();
    const st = await evaluate(db, req.user.uid, user, { force: !!user.joinPhone });
    if (st.ok) return next();
    return res.status(403).json({ success: false, code: 'JOIN_REQUIRED', message: st.error ? 'Pengecekan grup sedang bermasalah, coba lagi' : 'Wajib join grup dulu' });
  } catch (e) {
    return res.status(503).json({ success: false, code: 'JOIN_REQUIRED', message: 'Pengecekan grup sedang bermasalah, coba lagi' });
  }
}

module.exports = { readDonate, writeDonate, recheckNumbers, watchList, logClaim, readLog, resetAll, MAX_ITEMS, cleanItems, readItems, writeItems, evaluate, startClaim, claimByBot, finishClaim, readBotNumber, writeBotNumber, readEnabled, writeEnabled, CODE_RE, requireJoin, maskPhone, svc, resetNumCache, configured, GROUP_RE, CHAN_RE };
