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
const songs = require('./songController');
const { orphanCleanupUpdates, trashUpdates } = songs;
const { lyricKey } = require('./songExtrasController');
const { readPlaylist, cleanCat, MAX_SONGS } = require('../services/playlistService');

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
async function rating(req, res) {
  return res.json({ success: true, data: await require('./ratingController').getStats(getDb()) });
}

async function joinWatch(req, res) {
  return res.json({ success: true, data: { groups: await require('../services/joinGateService').watchList(getDb()) } });
}
async function joinRecheck(req, res) {
  const n = await require('../services/joinGateService').recheckNumbers(getDb(), req.body && req.body.numbers);
  return res.json({ success: true, data: { checked: n } });
}

async function joinClaim(req, res) {
  const db = getDb(), jg = require('../services/joinGateService');
  const code = req.body && req.body.code;
  // Bot tidak membalas di WhatsApp: semua hasil dicatat di website (joinLog) dan tampil di halaman Wajib Join.
  if (req.body && req.body.error === 'NUMBER_UNREADABLE') {
    const rec = (await db.ref(`joinClaim/${String(code || '').trim().toUpperCase()}`).once('value')).val();
    if (rec && rec.uid) await jg.logClaim(db, rec.uid, 'warn', 'Bot tidak bisa membaca nomor WhatsApp kamu. Coba kirim kode dari chat pribadi, bukan dari grup.');
    return res.json({ success: true, data: { ok: false, error: true, missing: [] } });
  }
  const r = await jg.claimByBot(db, code, req.body && req.body.number);
  if (r.status !== 200) {
    await jg.logClaim(db, r.uid, 'err', r.message);
    return res.status(r.status).json({ success: false, message: r.message });
  }
  // setelah nomor terklaim, langsung cek keanggotaan grup
  const uid = r.data.uid;
  const user = (await db.ref(`users/${uid}`).once('value')).val() || {};
  const st = await jg.evaluate(db, uid, user, { force: true });
  const missing = (st.items || []).filter((i) => i.required && i.member === false).map((i) => i.name);
  if (st.ok) await jg.finishClaim(db, uid, code);
  if (st.error) await jg.logClaim(db, uid, 'warn', 'Nomor ' + r.data.phone + ' diterima, tapi pengecekan grup sedang bermasalah. Tekan Cek beberapa saat lagi.');
  else if (st.ok) await jg.logClaim(db, uid, 'ok', 'Berhasil! Nomor ' + r.data.phone + ' terverifikasi dan kamu sudah join semua grup wajib.');
  else await jg.logClaim(db, uid, 'err', 'Nomor ' + r.data.phone + ' diterima, tapi kamu belum join: ' + (missing.join(', ') || 'grup wajib') + '. Join dulu lalu tekan Cek.');
  return res.json({ success: true, message: r.message, data: { ok: !!st.ok, error: !!st.error, missing } });
}

async function stok(req, res) {
  const db = getDb(), wa = require('../services/waAlertService');
  const [available, cfg] = await Promise.all([wa.countAvailable(db), wa.readSettings(db)]);
  return res.json({ success: true, data: { available, threshold: cfg.threshold, low: available < cfg.threshold, empty: available < 1 } });
}

async function leaderboard(req, res) {
  const lb = await require('../services/levelService').leaderboard(getDb(), null, 10);
  return res.json({ success: true, data: { week: lb.week, endsAt: lb.endsAt, total: lb.total, top: lb.top.map((r) => ({ rank: r.rank, name: r.name, username: r.username, xp: r.xp, level: r.level })) } });
}

// Tambah email sistem dari bot (1addemail). Sama dengan tambah di panel: duplikat / tidak valid dilewati.
// Kalau admin bot dipetakan ke akun website (body.by), jumlah email dihitung di Papan Kerja akun itu.
async function addEmails(req, res) {
  let actor = { uid: 'bot', role: 'owner' };
  if (req.body && req.body.by) {
    const f = await findUser(req.body.by);
    if (!f.error) actor = { uid: f.uid, role: f.user.role || 'user' };
  }
  const body = { emails: req.body && req.body.emails, label: req.body && req.body.label, premiumOnly: !!(req.body && req.body.premiumOnly) };
  return require('./adminController').addEmail({ body, user: actor }, res);
}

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

// ─── Akun kembar (1 HP 1 akun): cek & blokir / buka dari bot ──────────────
async function twinsList(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  const db = getDb();
  const meta = (await db.ref(`userMeta/${f.uid}`).once('value')).val() || {};
  const ids = new Set([f.uid]);
  let links = {};
  if (meta.did) {
    links = (await db.ref(`deviceLinks/${meta.did}`).once('value')).val() || {};
    Object.keys(links).forEach((id) => ids.add(id));
  }
  // jaringan (IP) yang sama: info tambahan, bukan dasar pemblokiran
  let sameIp = [];
  if (meta.ip) {
    const ipl = (await db.ref(`ipLinks/${meta.ip}`).once('value')).val() || {};
    sameIp = Object.keys(ipl).filter((id) => !ids.has(id)).slice(0, 10);
  }
  const load = async (id) => {
    const u = (await db.ref(`users/${id}`).once('value')).val();
    return u ? { uid: id, username: u.username || '', name: u.name || '', role: u.role || 'user', blocked: u.multiBlocked === true, allowed: u.multiAllowed === true, banned: u.status === 'banned', firstSeen: Number(links[id]) || null, you: id === f.uid } : null;
  };
  const accounts = (await Promise.all([...ids].map(load))).filter(Boolean).sort((a, b) => (a.firstSeen || 9e15) - (b.firstSeen || 9e15));
  const ipAccounts = (await Promise.all(sameIp.map(load))).filter(Boolean);
  return res.json({ success: true, data: { target: f.username, hasDevice: !!meta.did, accounts, ipAccounts } });
}

async function twinsSet(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  if (f.user.role === 'owner' || f.user.role === 'righthand') return fail(res, 400, 'Owner / Tangan Kanan tidak bisa diblokir lewat fitur ini');
  const block = !!(req.body && req.body.blocked);
  const db = getDb();
  // blokir = suspend; buka = aktif + izinkan manual (multiAllowed) supaya sinkron perangkat berikutnya tidak memblokirnya lagi
  const dupe = require('../services/dupeService');
  if (block) await dupe.suspendDupe(db, f.uid); else await dupe.releaseDupe(db, f.uid);
  invalidateUser(f.uid);
  await logAction({ actorUID: 'bot', actorRole: 'owner', action: 'dupe_allow', targetUID: f.uid, targetUsername: f.username, summary: `${block ? 'Blokir' : 'Buka blokir'} akun kembar @${f.username} (via bot)` }).catch(() => {});
  return res.json({ success: true, data: { username: f.username, blocked: block } });
}

// Info singkat sebuah akun website (untuk memetakan admin bot -> akun website)
async function userInfo(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  return res.json({ success: true, data: { username: f.username, role: f.user.role || 'user', staff: access.isStaffRole(f.user.role) } });
}

// ─── Upload lagu dari bot: start -> chunk -> finish (langsung masuk playlist) ──
async function audioPlaylists(req, res) {
  const list = readPlaylist((await getDb().ref('system/backsoundPlaylist').once('value')).val());
  const cats = {};
  list.forEach((s) => { if (s.cat) cats[s.cat] = (cats[s.cat] || 0) + 1; });
  return res.json({ success: true, data: { total: list.length, max: null, cats: Object.entries(cats).map(([name, count]) => ({ name, count })) } });
}

// Daftar semua lagu playlist (urutan sama dengan di website)
async function audioList(req, res) {
  const list = readPlaylist((await getDb().ref('system/backsoundPlaylist').once('value')).val());
  return res.json({ success: true, data: { total: list.length, songs: list.map((s) => ({ title: s.title, cat: s.cat || '', url: s.url })) } });
}

// Hapus lagu (berdasarkan url) -> masuk Tempat Sampah 30 hari, bisa dipulihkan dari panel owner
async function audioDelete(req, res) {
  const urls = Array.isArray(req.body && req.body.urls) ? req.body.urls.map(String).slice(0, 200) : [];
  if (!urls.length) return fail(res, 400, 'Tidak ada lagu yang dipilih');
  const db = getDb();
  const oldList = readPlaylist((await db.ref('system/backsoundPlaylist').once('value')).val());
  const gone = new Set(urls);
  const removed = oldList.filter((x) => gone.has(x.url));
  if (!removed.length) return res.json({ success: true, data: { removed: 0, titles: [], total: oldList.length } });
  const list = oldList.filter((x) => !gone.has(x.url));
  const updates = { 'system/backsoundPlaylist': list.length ? list : null };
  Object.assign(updates, trashUpdates(oldList, list));
  const cleanup = await orphanCleanupUpdates(db, list);
  Object.keys(updates).filter((k) => k.startsWith('audioTrash/') && updates[k]).forEach((k) => { const id = String(updates[k].url).split('/').pop(); delete cleanup[`songMeta/${id}`]; delete cleanup[`songData/${id}`]; });
  Object.assign(updates, cleanup);
  await db.ref('/').update(updates);
  await logAction({ actorUID: 'bot', actorRole: 'owner', action: 'delete_song', summary: `Hapus ${removed.length} lagu dari playlist (via bot): ${removed.map((x) => x.title).join(', ').substring(0, 150)}` }).catch(() => {});
  return res.json({ success: true, data: { removed: removed.length, titles: removed.map((x) => x.title), total: list.length } });
}

async function audioStart(req, res) {
  const list = readPlaylist((await getDb().ref('system/backsoundPlaylist').once('value')).val());
  if (list.length >= MAX_SONGS) return fail(res, 400, `Playlist penuh (maks ${MAX_SONGS} lagu). Hapus lagu lama di panel owner dulu.`);
  return songs.startUpload(req, res);
}
const audioChunk = (req, res) => songs.uploadChunk(req, res);

async function audioFinish(req, res) {
  const id = String((req.body && req.body.id) || '');
  const title = String((req.body && req.body.title) || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().substring(0, 60);
  const cat = cleanCat(req.body && req.body.cat);
  const lyrics = String((req.body && req.body.lyrics) || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (lyrics.length > 12000) return fail(res, 400, 'Lirik terlalu panjang (maks 12000 karakter)');
  const db = getDb();
  const list = readPlaylist((await db.ref('system/backsoundPlaylist').once('value')).val());
  if (list.length >= MAX_SONGS) return fail(res, 400, `Playlist penuh (maks ${MAX_SONGS} lagu)`);
  const cap = { code: 200, body: null };
  const proxy = { status(c) { cap.code = c; return this; }, json(b) { cap.body = b; return this; } };
  await songs.finishUpload({ body: { id }, user: { uid: 'bot', role: 'owner' } }, proxy);
  if (!cap.body || !cap.body.success) return res.status(cap.code || 400).json(cap.body || { success: false, message: 'Upload gagal' });
  const url = cap.body.data.url;
  list.push({ title: title || String(cap.body.data.title || '').substring(0, 60) || `Lagu ${list.length + 1}`, url, cat });
  const updates = { 'system/backsoundPlaylist': list };
  if (lyrics) updates[`songLyrics/${lyricKey(url)}`] = { text: lyrics, ts: Date.now() };
  await db.ref('/').update(updates);
  // kalau admin bot dipetakan ke akun website, lagu dihitung sebagai aksi akun itu (poin Admin Teraktif)
  let actor = { uid: 'bot', role: 'owner', tag: '' };
  if (req.body && req.body.by) {
    const f = await findUser(req.body.by);
    if (!f.error) actor = { uid: f.uid, role: f.user.role || 'user', tag: ` oleh @${f.username}` };
  }
  if (actor.uid !== 'bot') await require('../services/workService').credit(actor.uid, actor.role, 'song', 1);   // dihitung ke Papan Kerja akun yang dipetakan
  await logAction({ actorUID: actor.uid, actorRole: actor.role, action: 'upload_song', summary: `Tambah lagu "${title}" ke playlist${cat ? ' ' + cat : ''} (via bot${actor.tag})` }).catch(() => {});
  return res.json({ success: true, data: { url, title: list[list.length - 1].title, cat, total: list.length, lyrics: !!lyrics } });
}

module.exports = { joinWatch, joinRecheck,
  audioList, audioDelete, userInfo, audioPlaylists, audioStart, audioChunk, audioFinish,
  twinsList, twinsSet,
  rating, stok, addEmails, leaderboard, joinClaim, topAdmins, putWaAdmins, botAuth, menus, getAccess, putAccess, staff, askWa, _resetAi };
