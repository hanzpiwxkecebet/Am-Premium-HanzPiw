// Level/XP, frame & tema, papan peringkat, giveaway, kuis harian, dan pengaturannya untuk owner.
const axios = require('axios');
const { getDb } = require('../config/firebase');
const chat = require('../services/chatService');
const level = require('../services/levelService');
const comm = require('../services/communityService');
const ai = require('../services/aiService');
const push = require('../services/pushService');
const { logAction } = require('../services/auditService');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const ok = (res, data) => res.json({ success: true, data });
const target = (req) => chat.parseTarget(Object.assign({}, req.query, req.body), req.user.uid);
const rank = (role) => ({ user: 0, premium: 1, moderator: 2, admin: 3, manager: 4, owner: 5 }[role] || 0);
const audit = (req, action, summary, extra) => logAction(Object.assign({ actorUID: req.user.uid, actorRole: req.user.role, action, summary }, extra || {})).catch(() => {});
const wrapErr = (res, e) => (e && e.status ? fail(res, e.status, e.message) : fail(res, 500, 'Terjadi kesalahan'));

// Identitas pengirim di chat (sama seperti chatController)
async function identity(db, user) {
  const [name, username] = await Promise.all([db.ref(`users/${user.uid}/name`).once('value').then((s) => s.val()), db.ref(`users/${user.uid}/username`).once('value').then((s) => s.val())]);
  return { name: String(name || user.name || 'User').substring(0, 40), username: String(username || '').substring(0, 30) };
}
async function levelOf(db, user) {
  if (user.role === 'owner') return level.LEVEL_MAX;
  return level.levelOfXp(((await db.ref(`userXp/${user.uid}/xp`).once('value')).val()) || 0);
}

// ─── Level & penampilan ───
async function getLevel(req, res) {
  const db = getDb();
  try { await level.award(db, req.user.uid, 'visit', { role: req.user.role }); } catch (e) { /* abaikan */ }
  const stats = await level.getStats(db, req.user.uid, req.user.role);
  return ok(res, { stats, frames: level.FRAMES, themes: level.THEMES, max: level.LEVEL_MAX });
}
async function putCosmetics(req, res) {
  try { return ok(res, await level.setCosmetics(getDb(), req.user.uid, req.user.role, req.body)); } catch (e) { return wrapErr(res, e); }
}
const wp = () => require('../services/weeklyPrizeService');
async function getChampions(req, res) {
  res.set('Cache-Control', 'private, max-age=20');
  return ok(res, await wp().overview(getDb()));
}
async function putChampion(req, res) {
  const b = req.body || {};
  try {
    const db = getDb();
    if (b.song !== undefined) return ok(res, { song: await wp().setKingSong(db, req.user.uid, b.song) });
    if (b.broadcast !== undefined) return ok(res, await wp().kingBroadcast(db, req.user.uid, b.broadcast));
    return ok(res, { message: await wp().setKingMessage(db, req.user.uid, b.message) });
  } catch (e) { return wrapErr(res, e); }
}
async function getLeaderboard(req, res) {
  try { await wp().settleCurrent(getDb()); } catch (e) { /* dicoba lagi nanti */ }
  const data = req.query.board === 'premium'
    ? await level.premiumLeaderboard(getDb(), req.user.uid, req.query.limit)
    : await level.leaderboard(getDb(), req.user.uid, req.query.limit);
  res.set('Cache-Control', 'private, max-age=15');
  if (req.user.role === 'owner') data.event = { joined: await level.isEventJoined(getDb(), req.user.uid) };
  return ok(res, data);
}
async function setEventJoin(req, res) {
  if (req.user.role !== 'owner') return fail(res, 403, 'Khusus owner');
  const joined = await level.setEventJoin(getDb(), req.user.uid, !!(req.body && req.body.join));
  return ok(res, { joined });
}

// ─── Giveaway ───
async function createGiveaway(req, res) {
  if (rank(req.user.role) < rank('admin')) return fail(res, 403, 'Hanya admin ke atas yang bisa membuat giveaway');
  const t = target(req);
  if (!t || t.dm) return fail(res, 400, 'Giveaway hanya untuk room');
  const db = getDb();
  try {
    const r = await comm.createGiveaway(db, { user: req.user, ident: await identity(db, req.user), target: t, body: req.body });
    audit(req, 'giveaway_create', `Giveaway "${r.gv.prize}" (${r.gv.w} pemenang)`);
    return ok(res, r);
  } catch (e) { return wrapErr(res, e); }
}
async function joinGiveaway(req, res) {
  const t = target(req);
  if (!t || t.dm) return fail(res, 400, 'Permintaan tidak valid');
  const db = getDb();
  try { return ok(res, await comm.joinGiveaway(db, { user: req.user, target: t, id: req.body && req.body.id, levelOfUser: await levelOf(db, req.user) })); } catch (e) { return wrapErr(res, e); }
}
async function finishGiveaway(req, res) {
  const t = target(req);
  if (!t || t.dm) return fail(res, 400, 'Permintaan tidak valid');
  try {
    const b = req.body || {};
    return ok(res, await comm.finishGiveaway(getDb(), { user: req.user, target: t, id: b.id, force: b.force === true, cancel: b.cancel === true, notify: (uid, p) => push.sendToUser(uid, p).catch(() => {}) }));
  } catch (e) { return wrapErr(res, e); }
}

// ─── Kuis ───
async function answerQuiz(req, res) {
  const t = target(req);
  if (!t || t.dm) return fail(res, 400, 'Permintaan tidak valid');
  try { return ok(res, await comm.answerQuiz(getDb(), { user: req.user, target: t, id: req.body && req.body.id, opt: req.body && req.body.opt })); } catch (e) { return wrapErr(res, e); }
}
async function getMine(req, res) { return ok(res, await comm.getMine(getDb(), req.user.uid)); }

const hasKey = () => !!process.env.GEMINI_API_KEY;
const modelOf = (s) => (s && s.model) || process.env.GEMINI_MODEL || ai.DEFAULT_MODEL;
async function aiIdent(db) {
  const s = ai.settingsOf((await db.ref('system/ai').once('value')).val());
  return { ident: { name: 'Kuis AM', username: s.username || 'asisten' }, model: modelOf(s) };
}
function deps(db, extra) {
  return aiIdent(db).then((a) => Object.assign({ http: axios, key: process.env.GEMINI_API_KEY, model: a.model, aiIdent: a.ident }, extra || {}));
}

// Dipanggil klien saat chat dibuka (dibatasi per instance) dan oleh pinger: kirim kuis harian kalau sudah waktunya.
let lastTick = 0;
async function tick(req, res) {
  const now = Date.now();
  if (now - lastTick < 60 * 1000) return ok(res, { posted: false, reason: 'throttle' });
  lastTick = now;
  const db = getDb();
  try { return ok(res, await comm.maybePostDaily(db, await deps(db))); } catch (e) { console.warn('[quiz] tick gagal:', e.message); return ok(res, { posted: false, reason: 'error' }); }
}
const runDaily = async () => { const db = getDb(); return comm.maybePostDaily(db, await deps(db)); };

// ─── Owner ───
async function getCommunity(req, res) {
  const db = getDb();
  const [qs, st] = await Promise.all([db.ref('system/quiz').once('value'), db.ref('system/quizState').once('value')]);
  const rooms = Object.keys(chat.ROOMS).concat(Object.keys(chat.customRooms()));
  return ok(res, { quiz: comm.quizSettings(qs.val()), state: st.val() || null, hasKey: hasKey(), bankSize: comm.BANK.length, rooms: [...new Set(rooms)] });
}
async function putQuiz(req, res) {
  const db = getDb();
  const prev = (await db.ref('system/quiz').once('value')).val();
  const s = comm.cleanQuizSettings(req.body, comm.quizSettings(prev));
  await db.ref('system/quiz').set(s);
  audit(req, 'quiz_settings', `Kuis harian ${s.enabled ? 'aktif' : 'mati'} (jam ${s.hour} WIB, room ${s.room})`);
  return ok(res, s);
}
async function quizNow(req, res) {
  const db = getDb();
  const s = comm.quizSettings((await db.ref('system/quiz').once('value')).val());
  try {
    const r = await comm.postQuiz(db, Object.assign(await deps(db), { settings: s, force: true }));
    if (!r.posted) return fail(res, 409, r.reason === 'lock' ? 'Sedang membuat kuis, tunggu sebentar' : 'Kuis tidak terkirim');
    audit(req, 'quiz_now', `Kuis dikirim manual ke room ${r.room} (${r.src})`);
    return ok(res, r);
  } catch (e) { console.warn('[quiz] gagal:', e.message); return fail(res, 500, 'Gagal membuat kuis'); }
}

async function findUser(db, q) {
  const raw = String(q || '').trim().replace(/^@/, '');
  if (!raw) return null;
  let uid = null;
  if (/^[a-z0-9_.]{3,30}$/i.test(raw)) { const u = (await db.ref(`usernames/${raw.toLowerCase()}`).once('value')).val(); uid = u && (u.uid || (typeof u === 'string' ? u : null)); }
  if (!uid && raw.length >= 20 && chat.UID_RE.test(raw)) uid = raw;
  if (!uid) return null;
  const rec = (await db.ref(`users/${uid}`).once('value')).val();
  return rec ? { uid, name: rec.name, username: rec.username, role: rec.role || 'user' } : null;
}
async function lookupLevel(req, res) {
  const db = getDb();
  const u = await findUser(db, req.query.q);
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  return ok(res, Object.assign(u, { stats: await level.getStats(db, u.uid, u.role) }));
}
async function setUserLevel(req, res) {
  const db = getDb();
  const u = await findUser(db, req.body && (req.body.username || req.body.uid));
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  if (u.role === 'owner') return fail(res, 400, 'Owner selalu Level MAX');
  try {
    const r = await level.setLevel(db, u.uid, req.body.level);
    audit(req, 'set_level', `Level ${u.username} diatur ke ${r.level}`, { targetUID: u.uid, targetUsername: u.username });
    return ok(res, Object.assign({ username: u.username, name: u.name }, r));
  } catch (e) { return wrapErr(res, e); }
}
async function addUserXp(req, res) {
  if (req.user.role !== 'owner') return fail(res, 403, 'Khusus owner');
  const db = getDb();
  const u = await findUser(db, req.body && (req.body.username || req.body.uid));
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  try {
    const r = await level.addXp(db, u.uid, u.role, req.body.amount);
    if (!r.gained) return fail(res, 400, 'XP tidak bertambah');
    audit(req, 'add_xp', `+${r.gained} XP untuk ${u.username}`, { targetUID: u.uid, targetUsername: u.username });
    return ok(res, { username: u.username, name: u.name, gained: r.gained, xp: r.xp, level: r.level });
  } catch (e) { return wrapErr(res, e); }
}
async function subUserXp(req, res) {
  if (req.user.role !== 'owner') return fail(res, 403, 'Khusus owner');
  const db = getDb();
  const u = await findUser(db, req.body && (req.body.username || req.body.uid));
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  try {
    const r = await level.subXp(db, u.uid, u.role, req.body.amount);
    if (!r.removed) return fail(res, 400, 'User ini belum punya XP');
    audit(req, 'sub_xp', `-${r.removed} XP untuk ${u.username}`, { targetUID: u.uid, targetUsername: u.username });
    return ok(res, { username: u.username, name: u.name, removed: r.removed, xp: r.xp, level: r.level });
  } catch (e) { return wrapErr(res, e); }
}

module.exports = { subUserXp, addUserXp, getChampions, putChampion, getLevel, putCosmetics, getLeaderboard, setEventJoin, createGiveaway, joinGiveaway, finishGiveaway, answerQuiz, getMine, tick, runDaily, getCommunity, putQuiz, quizNow, lookupLevel, setUserLevel };
