// Wajib join grup WhatsApp sebelum Generator bisa dipakai. Channel hanya disarankan (tidak bisa dicek).
// Pengaturan owner: system/joinGate = { items: [{ id, name, type: 'group'|'channel', link, required, jid? }] } (maks 10).
// Data user: users/{uid}/joinPhone, joinPhoneAt, joinCheck {t, ok}. Nomor unik: joinPhones/{nomor} = uid. OTP: joinOtp/{uid}.
// Pengecekan keanggotaan dilakukan bot (POST {WA_NOTIFY_URL dengan /notify -> /join/check}); OTP dikirim lewat /notify.
const axios = require('axios');
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { normalizeNumber } = require('./waAlertService');

const MAX_ITEMS = 10;
const CACHE_MS = 2 * 60 * 1000;          // hasil cek per user dipakai ulang selama ini
const ENFORCE_MS = 10 * 60 * 1000;       // middleware generate: cek ulang ke bot kalau hasil lebih tua dari ini
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_TRIES = 5;
const PHONE_CHANGE_MS = 30 * 24 * 3600 * 1000;

const configured = () => !!(process.env.WA_NOTIFY_URL && process.env.WA_NOTIFY_KEY);
const botBase = () => String(process.env.WA_NOTIFY_URL || '').replace(/\/+$/, '').replace(/\/notify$/, '');
const hdr = () => ({ 'x-api-key': process.env.WA_NOTIFY_KEY, 'Content-Type': 'application/json' });

const GROUP_RE = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{10,40})\/?(\?.*)?$/;
const CHAN_RE = /^https:\/\/whatsapp\.com\/channel\/([A-Za-z0-9_-]{8,60})\/?(\?.*)?$/;

function cleanItems(input, prev) {
  const list = Array.isArray(input) ? input : [];
  const old = new Map((Array.isArray(prev) ? prev : []).map((x) => [x.id, x]));
  const out = [];
  for (const raw of list.slice(0, MAX_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = raw.type === 'channel' ? 'channel' : 'group';
    const link = String(raw.link || '').trim().slice(0, 200);
    if (!(type === 'group' ? GROUP_RE : CHAN_RE).test(link)) throw Object.assign(new Error('Link ' + (type === 'group' ? 'grup' : 'channel') + ' tidak valid: ' + link.slice(0, 60)), { status: 400 });
    const name = String(raw.name || '').replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, 40) || (type === 'group' ? 'Grup WhatsApp' : 'Channel WhatsApp');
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
async function writeItems(db, items) { await db.ref('system/joinGate').set({ items }); }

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
svc.sendOtpMessage = async function sendOtpMessage(to, code) {
  if (!configured()) return { ok: false, error: 'WA_NOTIFY belum diisi' };
  const message = `🔐 *AM Premium*\nKode verifikasi: *${code}*\nBerlaku 5 menit. Jangan bagikan kode ini ke siapa pun.`;
  try {
    const r = await axios.post(process.env.WA_NOTIFY_URL, { to, message }, { headers: hdr(), timeout: 15000, validateStatus: () => true });
    if (r.status >= 200 && r.status < 300 && r.data && r.data.ok === true) return { ok: true };
    return { ok: false, error: (r.data && r.data.message) || 'Gagal mengirim kode (HTTP ' + r.status + ')', notFound: r.status === 404 };
  } catch (e) { return { ok: false, error: 'Bot tidak bisa dihubungi' }; }
};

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
  if (!items.length) return { enabled: false, ok: true, phase: 'done', items: [] };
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
  for (const i of items) res[i.id] = i.type === 'channel' ? null : (r.results[i.id] === true ? true : r.results[i.id] === false ? false : null);
  const ok = !items.some((i) => i.required && res[i.id] === false);
  // simpan jid yang berhasil dikenali bot supaya tidak dicari ulang
  try {
    const rs = r.resolved || {};
    if (items.some((i) => rs[i.id] && rs[i.id] !== i.jid)) await writeItems(db, items.map((i) => (rs[i.id] ? Object.assign({}, i, { jid: rs[i.id] }) : i)));
  } catch (e) { /* abaikan */ }
  try { await db.ref(`users/${uid}/joinCheck`).set({ t: Date.now(), ok, res }); } catch (e) { /* abaikan */ }
  return { enabled: true, ok, phase: ok ? 'done' : 'check', phone: maskPhone(phone), items: items.map((i) => publicItem(i, res[i.id])) };
}

// ── nomor + OTP ──
const hashCode = (uid, code) => crypto.createHash('sha256').update(`${uid}:${code}:${process.env.JWT_SECRET || 'join'}`).digest('hex');

async function startOtp(db, uid, user, rawPhone) {
  const phone = normalizeNumber(rawPhone);
  if (!phone) return { status: 400, message: 'Nomor WhatsApp tidak valid' };
  if (user.joinPhone === phone) return { status: 400, message: 'Nomor ini sudah terverifikasi' };
  if (user.joinPhone && user.joinPhoneAt && Date.now() - user.joinPhoneAt < PHONE_CHANGE_MS) {
    const days = Math.ceil((PHONE_CHANGE_MS - (Date.now() - user.joinPhoneAt)) / 86400000);
    return { status: 429, message: 'Nomor baru bisa diganti lagi dalam ' + days + ' hari' };
  }
  const owner = (await db.ref(`joinPhones/${phone}`).once('value')).val();
  if (owner && owner !== uid) return { status: 409, message: 'Nomor ini sudah dipakai akun lain' };
  const prev = (await db.ref(`joinOtp/${uid}`).once('value')).val();
  if (prev && Date.now() - (prev.sentAt || 0) < 45000) return { status: 429, message: 'Tunggu sebentar sebelum minta kode lagi' };
  const code = String(crypto.randomInt(100000, 1000000));
  const s = await svc.sendOtpMessage(phone, code);
  if (!s.ok) return { status: s.notFound ? 400 : 502, message: s.notFound ? 'Nomor tidak terdaftar di WhatsApp' : (s.error || 'Gagal mengirim kode') };
  await db.ref(`joinOtp/${uid}`).set({ h: hashCode(uid, code), phone, exp: Date.now() + OTP_TTL_MS, tries: 0, sentAt: Date.now() });
  return { status: 200, message: 'Kode terkirim', data: { phone: maskPhone(phone) } };
}

async function verifyOtp(db, uid, user, code) {
  const rec = (await db.ref(`joinOtp/${uid}`).once('value')).val();
  if (!rec || !rec.h) return { status: 400, message: 'Minta kode dulu' };
  if (Date.now() > (rec.exp || 0)) { await db.ref(`joinOtp/${uid}`).remove(); return { status: 400, message: 'Kode kedaluwarsa' }; }
  if ((rec.tries || 0) >= OTP_MAX_TRIES) { await db.ref(`joinOtp/${uid}`).remove(); return { status: 429, message: 'Terlalu banyak percobaan, minta kode baru' }; }
  const given = String(code || '').replace(/\D/g, '');
  const a = Buffer.from(hashCode(uid, given)), b = Buffer.from(rec.h);
  if (given.length !== 6 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await db.ref(`joinOtp/${uid}/tries`).set((rec.tries || 0) + 1);
    return { status: 400, message: 'Kode salah' };
  }
  const phone = rec.phone;
  // klaim nomor (satu nomor satu akun)
  let claimed = false;
  await db.ref(`joinPhones/${phone}`).transaction((cur) => { if (cur && cur !== uid) return undefined; claimed = true; return uid; });
  if (!claimed) return { status: 409, message: 'Nomor ini sudah dipakai akun lain' };
  if (user.joinPhone && user.joinPhone !== phone) { try { await db.ref(`joinPhones/${user.joinPhone}`).remove(); } catch (e) { /* abaikan */ } }
  await db.ref(`users/${uid}`).update({ joinPhone: phone, joinPhoneAt: Date.now(), joinCheck: null });
  await db.ref(`joinOtp/${uid}`).remove();
  return { status: 200, message: 'Nomor terverifikasi', data: { phone: maskPhone(phone) } };
}

// Middleware untuk endpoint generate: blokir kalau belum memenuhi wajib join.
async function requireJoin(req, res, next) {
  try {
    const db = getDb();
    const items = await readItems(db);
    if (!items.length || (req.user && req.user.role === 'owner')) return next();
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

module.exports = { MAX_ITEMS, cleanItems, readItems, writeItems, evaluate, startOtp, verifyOtp, requireJoin, maskPhone, svc, configured, GROUP_RE, CHAN_RE };
