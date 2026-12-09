/**
 * botController — API khusus bot WhatsApp owner untuk mengatur akses menu staf.
 * Autentikasi: header x-api-key = env BOT_API_KEY (tanpa BOT_API_KEY, semua endpoint menolak).
 */
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { invalidateUser } = require('../middleware/auth');
const { logAction } = require('../services/auditService');
const access = require('../services/accessService');
const aiSvc = require('../services/aiService');
const axios = require('axios');

const HITS = [];
function limited() {
  const now = Date.now();
  while (HITS.length && now - HITS[0] > 60000) HITS.shift();
  if (HITS.length >= 120) return true;
  HITS.push(now);
  return false;
}

function botAuth(req, res, next) {
  const want = String(process.env.BOT_API_KEY || '');
  if (!want) return res.status(503).json({ success: false, message: 'BOT_API_KEY belum diisi di server' });
  const given = req.headers['x-api-key'];
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  if (typeof given !== 'string' || !crypto.timingSafeEqual(h(given), h(want))) {
    return res.status(401).json({ success: false, message: 'Kunci salah' });
  }
  if (limited()) return res.status(429).json({ success: false, message: 'Terlalu sering' });
  next();
}

const fail = (res, code, message) => res.status(code).json({ success: false, message });

async function findUser(raw) {
  const username = String(raw || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) return { error: 'Username tidak valid' };
  const db = getDb();
  const s = (await db.ref(`usernames/${username}`).once('value')).val();
  const uid = s && (s.uid || (typeof s === 'string' ? s : null));
  if (!uid) return { error: `Username "${username}" tidak ditemukan` };
  const u = (await db.ref(`users/${uid}`).once('value')).val();
  if (!u) return { error: 'Akun tidak ditemukan' };
  return { uid, username, user: u };
}

const view = (uid, username, u) => ({
  uid, username, name: u.name || username, role: u.role || 'user',
  staff: access.isStaffRole(u.role),
  custom: !!(u.menuAccess && typeof u.menuAccess === 'object'),
  access: access.effective(u.role, u.menuAccess),
});

async function menus(req, res) {
  return res.json({ success: true, data: access.MENUS.map(({ id, label }) => ({ id, label })) });
}

async function getAccess(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  return res.json({ success: true, data: view(f.uid, f.username, f.user) });
}

// body: { toggle:[ids] } | { set:{id:bool} } | { all:true|false } | { reset:true } (kembali ikut role)
async function putAccess(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  const u = f.user;
  if (u.role === 'owner') return fail(res, 400, 'Owner selalu punya akses penuh');
  if (u.role === 'righthand') return fail(res, 400, 'Tangan Kanan aksesnya tetap: semua menu kecuali Danger Zone');
  if (!access.isStaffRole(u.role)) return fail(res, 400, `@${f.username} bukan staf (role: ${u.role || 'user'}). Jadikan moderator/admin/manager/tangan kanan dulu.`);

  const b = req.body || {};
  const db = getDb();
  if (b.reset === true) {
    await db.ref(`users/${f.uid}/menuAccess`).remove();
    u.menuAccess = null;
  } else {
    const cur = access.effective(u.role, u.menuAccess);
    if (Array.isArray(b.toggle)) {
      for (const id of b.toggle) if (access.MENU_IDS.includes(id)) cur[id] = !cur[id];
    }
    if (b.set && typeof b.set === 'object') {
      for (const id of access.MENU_IDS) if (typeof b.set[id] === 'boolean') cur[id] = b.set[id];
    }
    if (typeof b.all === 'boolean') for (const id of access.MENU_IDS) cur[id] = b.all;
    u.menuAccess = access.sanitize(cur);
    await db.ref(`users/${f.uid}/menuAccess`).set(u.menuAccess);
  }
  invalidateUser(f.uid);
  await logAction({ actorUID: 'bot', actorRole: 'owner', action: 'update_menu_access', targetUID: f.uid, targetUsername: f.username, summary: `Akses menu @${f.username}: ${access.MENU_IDS.filter((id) => access.effective(u.role, u.menuAccess)[id]).join(', ') || 'tidak ada'}` }).catch(() => {});
  return res.json({ success: true, data: view(f.uid, f.username, u) });
}

// Ranking admin teraktif di website (untuk perintah bot)
async function topAdmins(req, res) {
  const svc = require('../services/adminActivityService');
  const period = svc.PERIODS[req.query.period] === undefined ? 'week' : String(req.query.period);
  return res.json({ success: true, data: { period, web: await svc.ranking(period, 10) } });
}
// Bot mengirim ranking admin grup WhatsApp (jumlah pesan admin grup) supaya tampil di website
async function putWaAdmins(req, res) {
  const list = (Array.isArray(req.body && req.body.list) ? req.body.list : []).slice(0, 20).map((x) => ({
    name: String((x && x.name) || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().substring(0, 40) || 'Admin',
    tag: String((x && x.tag) || '').replace(/[^0-9•*]/g, '').substring(0, 20),
    n: Math.max(0, Math.min(1e9, parseInt(x && x.n, 10) || 0)),
    groups: Math.max(0, Math.min(1e4, parseInt(x && x.groups, 10) || 0)),
  })).filter((x) => x.n > 0);
  await getDb().ref('system/waAdminTop').set({ list, at: Date.now() });
  return res.json({ success: true, data: { saved: list.length } });
}

async function staff(req, res) {
  const db = getDb();
  const out = [];
  for (const role of access.STAFF) {
    const snap = await db.ref('users').orderByChild('role').equalTo(role).once('value');
    snap.forEach((c) => { const u = c.val(); if (u && u.username) out.push(view(c.key, u.username, u)); });
  }
  out.sort((a, b) => a.username.localeCompare(b.username));
  return res.json({ success: true, data: out.slice(0, 100) });
}

// ─── AI untuk WhatsApp ──────────────────────────────────────
// Bot mengirim pesan + konteks; server memakai pengaturan AI yang sama dengan Global Chat (system/ai:
// persona, model, batas total per hari; nyala/mati WhatsApp diatur dari bot) dan kunci GEMINI_API_KEY di Vercel. Batas harian dihitung per nomor pengirim.
const dayKey = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);
const lastByNum = new Map();
const WA_NOTE = '\nKamu sedang membalas lewat WhatsApp (bukan di situs). Jawab singkat dan jelas, tanpa markdown berat.';

async function askWa(req, res) {
  const b = req.body || {};
  const from = String(b.from || '').replace(/\D/g, '').substring(0, 20);
  const text = String(b.text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().substring(0, 800);
  if (from.length < 8 || !text) return fail(res, 400, 'from/text tidak valid');
  const no = (reason, extra) => res.json({ success: true, data: Object.assign({ replied: false, reason }, extra || {}) });

  const db = getDb();
  const s = aiSvc.settingsOf((await db.ref('system/ai').once('value')).val());
  const key = process.env.GEMINI_API_KEY;
  // Saklar AI WhatsApp ada di bot (1aiwa on). Di sini cukup kunci Gemini; persona & model tetap dari pengaturan website.
  if (!key) return no('nokey');

  const group = b.chat === 'group';
  let trig = 'dm';
  if (group) {
    if (b.mentioned === true) trig = 'mention';
    else if (b.replyToBot === true) trig = 'reply';
    else {
      trig = aiSvc.triggerOf({ text, uid: 'wa-user' }, s, b.replyToOther === true ? { uid: 'other' } : null);
      if (trig === 'question' && b.auto === false) trig = null;
    }
    if (!trig) return no('skip');
  }

  const now = Date.now();
  if (now - (lastByNum.get(from) || 0) < 3000) return no('cooldown');
  lastByNum.set(from, now);
  if (lastByNum.size > 3000) lastByNum.clear();

  const limit = b.unlimited === true ? 0 : Math.max(1, Math.min(500, Math.floor(Number(b.limit)) || 20));
  const day = dayKey();
  const uRef = db.ref(`botAiUsage/${day}/u/${from}`);
  const aRef = db.ref(`botAiUsage/${day}/all`);
  const all = await aRef.transaction((n) => (Number(n) || 0) + 1);
  if ((all.snapshot.val() || 0) > s.perDay) { aRef.transaction((n) => Math.max(0, (Number(n) || 1) - 1)).catch(() => {}); return no('daylimit'); }
  const used = await uRef.transaction((n) => (Number(n) || 0) + 1);
  const usedNow = used.snapshot.val() || 0;
  if (limit && usedNow > limit) {
    aRef.transaction((n) => Math.max(0, (Number(n) || 1) - 1)).catch(() => {});
    return no('limit', { limit, used: limit });
  }

  try {
    const hist = (Array.isArray(b.history) ? b.history : []).slice(-8).map((h) => ({
      uid: h && h.ai ? aiSvc.AI_UID : 'wa-user', name: h && h.name, text: String((h && h.text) || '').substring(0, 300),
    }));
    const model = s.model || process.env.GEMINI_MODEL || aiSvc.DEFAULT_MODEL;
    const raw = await aiSvc.askGemini({
      key, model, system: aiSvc.systemPrompt(s) + WA_NOTE,
      contents: aiSvc.buildContents(hist, { name: b.name, text }), http: axios, timeoutMs: 15000,
    });
    const reply = aiSvc.sanitizeReply(raw, s);
    if (!reply) throw new Error('Balasan kosong');
    return res.json({ success: true, data: { replied: true, text: reply, trigger: trig, used: usedNow, limit: limit || null, left: limit ? Math.max(0, limit - usedNow) : null } });
  } catch (e) {
    console.warn('[bot-ai] gagal:', e.message);
    uRef.transaction((n) => Math.max(0, (Number(n) || 1) - 1)).catch(() => {});
    aRef.transaction((n) => Math.max(0, (Number(n) || 1) - 1)).catch(() => {});
    db.ref('system/aiStatus').set({ ts: Date.now(), error: String(e.message).substring(0, 200) }).catch(() => {});
    return no('error');
  }
}

function _resetAi() { lastByNum.clear(); }

module.exports = {
  topAdmins, putWaAdmins, botAuth, menus, getAccess, putAccess, staff, askWa, _resetAi };
