// Asisten AI Global Chat. Klien pengirim pesan memanggil POST /api/chat/ai setelah pesannya terkirim; server yang
// memutuskan perlu membalas atau tidak, lalu menulis balasan sebagai "user" asisten (uid khusus, role 'ai').
// Dipisah dari /send supaya pengirim tidak menunggu Gemini, dan karena di Vercel proses berhenti begitu balasan terkirim.
const axios = require('axios');
const { getDb } = require('../config/firebase');
const chat = require('../services/chatService');
const ai = require('../services/aiService');
const { logAction } = require('../services/auditService');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const audit = (req, action, summary) => logAction({ actorUID: req.user.uid, actorRole: req.user.role, action, summary }).catch(() => {});

let cache = { t: 0, v: ai.settingsOf({}) };
async function loadSettings(db, force) {
  if (!force && Date.now() - cache.t < 5000) return cache.v;
  try { cache = { t: Date.now(), v: ai.settingsOf((await db.ref('system/ai').once('value')).val()) }; } catch (e) { /* pakai cache terakhir */ }
  return cache.v;
}
const hasKey = () => !!process.env.GEMINI_API_KEY;
const modelOf = (s) => s.model || process.env.GEMINI_MODEL || ai.DEFAULT_MODEL;
const dayKey = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);

// Info publik untuk klien chat: apakah asisten aktif dan di room mana
async function getAi(req, res) {
  const s = await loadSettings(getDb());
  const on = !!(s.enabled && hasKey());
  return res.json({ success: true, data: { on, name: s.name, username: s.username, badge: s.badge, rooms: on ? s.rooms : [], auto: s.auto } });
}

const lastByUser = new Map();
let minuteWin = [];
function cooldownOk(uid, sec) {
  const now = Date.now();
  if (now - (lastByUser.get(uid) || 0) < sec * 1000) return false;
  minuteWin = minuteWin.filter((t) => now - t < 60000);
  if (minuteWin.length >= 30) return false;
  lastByUser.set(uid, now); minuteWin.push(now);
  if (lastByUser.size > 2000) lastByUser.clear();
  return true;
}
function _reset() { lastByUser.clear(); minuteWin = []; cache = { t: 0, v: ai.settingsOf({}) }; }

async function askAi(req, res) {
  const db = getDb();
  const room = String((req.body && req.body.room) || '');
  const id = String((req.body && req.body.id) || '').replace(/[.#$\[\]\/]/g, '');
  if (!id) return fail(res, 400, 'ID pesan tidak valid');
  const s = await loadSettings(db);
  const no = (reason) => res.json({ success: true, data: { replied: false, reason } });
  if (!s.enabled || !hasKey()) return no('off');
  const target = chat.parseTarget({ room }, req.user.uid);
  if (!target || target.dm) return fail(res, 400, 'Tujuan chat tidak valid');
  if (!s.rooms.includes(target.room)) return no('room');
  if ((await db.ref(`chat/closed/${target.room}`).once('value')).val()) return no('closed');

  const path = chat.messagesPath(target);
  const msg = (await db.ref(`${path}/${id}`).once('value')).val();
  if (!msg || msg.uid !== req.user.uid) return no('notfound');
  if (Date.now() - (msg.ts || 0) > 2 * 60 * 1000) return no('old');
  const trig = ai.triggerOf(msg, s, msg.reply);
  if (!trig) return no('skip');
  if (!cooldownOk(req.user.uid, s.cooldownSec)) return no('cooldown');

  const claim = await db.ref(`chat/aiDone/${id}`).transaction((cur) => (cur ? undefined : Date.now()));
  if (!claim.committed) return no('done');
  const used = await db.ref(`chat/aiUsage/${dayKey()}`).transaction((n) => (Number(n) || 0) + 1);
  if ((used.snapshot.val() || 0) > s.perDay) return no('daylimit');

  let reply = '';
  try {
    const hist = [];
    const hs = await db.ref(path).orderByChild('ts').endAt(msg.ts).limitToLast(9).once('value');
    hs.forEach((c) => { if (c.key !== id) hist.push({ uid: c.val().uid, name: c.val().name, text: c.val().text }); });
    reply = ai.sanitizeReply(await ai.askGemini({
      key: process.env.GEMINI_API_KEY, model: modelOf(s), system: ai.systemPrompt(s),
      contents: ai.buildContents(hist.slice(-8), { name: msg.name, text: msg.text }), http: axios, timeoutMs: 15000,
    }), s);
  } catch (e) {
    console.warn('[ai] gagal:', e.message);
    db.ref('system/aiStatus').set({ ts: Date.now(), error: String(e.message).substring(0, 200) }).catch(() => {});
  }
  if (!reply) {
    if (trig === 'question') return no('error');                       // pertanyaan otomatis: diam saja kalau gagal
    reply = 'Maaf, aku lagi tidak bisa menjawab. Coba lagi sebentar ya.';
  } else db.ref('system/aiStatus').set({ ts: Date.now(), ok: true }).catch(() => {});

  await db.ref(path).push().set({
    uid: ai.AI_UID, name: s.name, username: s.username, role: 'ai', badge: s.badge, ai: true, ts: Date.now(), text: reply,
    reply: { id, uid: msg.uid, name: msg.name, text: chat.snippet(msg) },
  });
  return res.json({ success: true, data: { replied: true, trigger: trig } });
}

// Avatar asisten untuk getAvatars (uid khusus tidak punya userThumbs)
async function avatarUrl(db) {
  const s = await loadSettings(db);
  return s.avatar || '/assets/img/logo-mark.png';
}

// ─── Owner ───────────────────────────────────────────────────
async function adminGet(req, res) {
  const db = getDb();
  const [raw, st, used] = await Promise.all([db.ref('system/ai').once('value'), db.ref('system/aiStatus').once('value'), db.ref(`chat/aiUsage/${dayKey()}`).once('value')]);
  const s = ai.settingsOf(raw.val());
  return res.json({ success: true, data: { settings: s, hasKey: hasKey(), model: modelOf(s), usedToday: Number(used.val()) || 0, status: st.val() || null, defaultPersona: ai.DEFAULT_PERSONA, roomChoices: ai.ROOM_CHOICES.concat(Object.keys(chat.customRooms())) } });
}
async function adminPut(req, res) {
  const db = getDb();
  const cur = ai.settingsOf((await db.ref('system/ai').once('value')).val());
  const next = ai.cleanAi(req.body, cur);
  const taken = (await db.ref(`usernames/${next.username}`).once('value')).exists();
  if (taken) return fail(res, 409, `Username @${next.username} sudah dipakai user lain. Pilih yang lain.`);
  await db.ref('system/ai').set(next);
  cache = { t: 0, v: next };
  audit(req, 'ai_settings', `Asisten AI ${next.enabled ? 'aktif' : 'nonaktif'} (@${next.username}, room: ${next.rooms.join(',') || '-'})`);
  return res.json({ success: true, data: { settings: next } });
}

module.exports = { getAi, askAi, avatarUrl, adminGet, adminPut, _reset };
