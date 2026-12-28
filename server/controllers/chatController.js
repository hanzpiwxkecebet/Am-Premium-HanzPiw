// Global Chat. Pesan DITULIS lewat server (validasi, rate limit, role); DIBACA klien langsung dari Firebase
// secara realtime (rules: chat/* hanya baca). Kalau realtime tidak tersedia, klien memakai GET /state (polling).
const crypto = require('crypto');
const axios = require('axios');
const { getDb } = require('../config/firebase');
const { readPlaylist } = require('../services/playlistService');
const chat = require('../services/chatService');
const push = require('../services/pushService');
const linkPreview = require('../services/linkPreviewService');
const level = require('../services/levelService');

const ONLINE_WINDOW_MS = 45 * 1000;

// Anti-spam: teks yang sama dikirim berulang (3x dalam 60 detik) ditolak. Per instance; cukup untuk menahan flood sederhana.
const recentText = new Map();
function isRepeatSpam(uid, text) {
  if (!text || text.length < 3) return false;
  const now = Date.now(), key = uid + '|' + text.toLowerCase();
  const arr = (recentText.get(key) || []).filter((t) => now - t < 60 * 1000);
  arr.push(now);
  recentText.set(key, arr);
  if (recentText.size > 3000) recentText.clear();
  return arr.length > 2;
}

function newId() { return crypto.randomBytes(8).toString('hex'); }
function fail(res, status, message) { return res.status(status).json({ success: false, message }); }
const isStaff = (role) => role === 'moderator' || role === 'admin' || role === 'manager' || role === 'righthand' || role === 'owner';

// username jarang berubah: simpan di memori instance
const nameCache = new Map();
async function getIdentity(db, user) {
  const hit = nameCache.get(user.uid);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const [name, username] = await Promise.all([
    db.ref(`users/${user.uid}/name`).once('value').then((s) => s.val()),
    db.ref(`users/${user.uid}/username`).once('value').then((s) => s.val()),
  ]);
  const v = { name: String(name || user.name || 'User').substring(0, 40), username: String(username || '').substring(0, 30) };
  if (nameCache.size > 500) nameCache.clear();
  nameCache.set(user.uid, { t: Date.now(), v });
  return v;
}

// ─── Grup (room) buatan owner & penutupan room ──────────────
// Daftar grup + status tutup di-cache 5 detik per instance (satu pembacaan DB untuk semua permintaan chat).
let roomCache = { t: 0, closed: {} };
async function refreshRooms(db, force) {
  if (!force && Date.now() - roomCache.t < 5000) return;
  const [rl, cl] = await Promise.all([db.ref('chat/roomList').once('value'), db.ref('chat/closed').once('value')]);
  chat.setCustomRooms(rl.val() || {});
  roomCache = { t: Date.now(), closed: cl.val() || {} };
}
async function loadRoomsMw(req, res, next) {
  try { await refreshRooms(getDb()); } catch (e) { /* DB gagal: pakai cache terakhir */ }
  next();
}
const isAdminUp = (role) => role === 'admin' || role === 'manager' || role === 'righthand' || role === 'owner';
const roomList = () => {
  const out = Object.keys(chat.ROOMS).map((id) => ({ id, name: chat.ROOMS[id], custom: false, closed: !!roomCache.closed[id] }));
  const c = chat.customRooms();
  Object.keys(c).sort((a, b) => (c[a].ts || 0) - (c[b].ts || 0)).forEach((id) => out.push({ id, name: c[id].name, custom: true, closed: !!roomCache.closed[id] }));
  return out;
};

// /closegc & /opengc (admin/owner): menutup/membuka satu room. Tanpa argumen = room yang sedang dibuka.
async function runRoomCommand(db, req, res, target, cmd, arg) {
  if (!isAdminUp(req.user.role)) return fail(res, 403, 'Perintah ini hanya untuk admin');
  const room = arg ? chat.findRoom(arg) : (target.dm ? null : target.room);
  if (!room) return fail(res, 400, target.dm && !arg ? 'Perintah ini hanya di room. Contoh: /closegc umum' : 'Room "' + arg + '" tidak ditemukan');
  const close = cmd === 'closegc';
  const ident = await getIdentity(db, req.user);
  await db.ref(`chat/closed/${room}`).set(close ? { by: req.user.uid, name: ident.name, ts: Date.now() } : null);
  roomCache.closed = Object.assign({}, roomCache.closed); if (close) roomCache.closed[room] = { by: req.user.uid, name: ident.name, ts: Date.now() }; else delete roomCache.closed[room];
  return res.json({ success: true, data: { command: cmd, room, name: chat.roomLabel(room), closed: close } });
}

async function createRoom(req, res) {
  const db = getDb();
  await refreshRooms(db, true);
  const name = chat.cleanRoomName(req.body && req.body.name);
  if (name.length < 2) return fail(res, 400, 'Nama grup minimal 2 karakter');
  let id = chat.slugRoom(name);
  if (id.length < 2) return fail(res, 400, 'Nama grup harus memakai huruf atau angka');
  if (chat.RESERVED_ROOMS.includes(id)) return fail(res, 400, 'Nama grup itu sudah dipakai');
  const taken = (n) => chat.findRoom(n);
  if (taken(name) || chat.isRoom(id)) return fail(res, 400, 'Grup dengan nama itu sudah ada');
  if (Object.keys(chat.customRooms()).length >= chat.MAX_CUSTOM_ROOMS) return fail(res, 400, 'Maksimal ' + chat.MAX_CUSTOM_ROOMS + ' grup tambahan');
  await db.ref(`chat/roomList/${id}`).set({ name, ts: Date.now(), by: req.user.uid });
  await refreshRooms(db, true);
  return res.json({ success: true, data: { id, name } });
}
async function deleteRoom(req, res) {
  const db = getDb();
  await refreshRooms(db, true);
  const id = String(req.params.id || '');
  if (!Object.prototype.hasOwnProperty.call(chat.customRooms(), id)) return fail(res, 404, 'Grup tidak ditemukan (grup bawaan tidak bisa dihapus)');
  await db.ref('/').update({ [`chat/roomList/${id}`]: null, [`chat/closed/${id}`]: null, [`chat/rooms/${id}`]: null, [`chat/typing/${id}`]: null, [`chat/reads/${id}`]: null });
  await refreshRooms(db, true);
  return res.json({ success: true });
}
async function getRooms(req, res) { return res.json({ success: true, data: roomList() }); }

const tgt = (req) => chat.parseTarget(Object.assign({}, req.query, req.body), req.user.uid);
const mpath = (t) => chat.messagesPath(t);

// ─── Pesan ───────────────────────────────────────────────────
async function sendMessage(req, res) {
  const db = getDb();
  const { reply, img, st, song, voice } = req.body || {};
  const target = tgt(req);
  if (!target) return fail(res, 400, 'Tujuan chat tidak valid');
  if (target.dm && !(await db.ref(`users/${target.to}/name`).once('value')).exists()) return fail(res, 404, 'User tujuan tidak ditemukan');
  const text = chat.cleanText(req.body && req.body.text);
  if (!text && !img && !st && !song && !voice) return fail(res, 400, 'Pesan kosong');
  const cmdM = !img && !st && !song && !voice ? /^\/(closegc|opengc)(?:\s+(.{1,30}))?$/i.exec(text) : null;
  if (cmdM) return runRoomCommand(db, req, res, target, cmdM[1].toLowerCase(), (cmdM[2] || '').trim());
  if (!target.dm && roomCache.closed[target.room] && !isAdminUp(req.user.role)) return fail(res, 403, 'Room ' + chat.roomLabel(target.room) + ' sedang ditutup oleh admin');
  if (isRepeatSpam(req.user.uid, text)) return fail(res, 429, 'Jangan mengirim pesan yang sama berulang-ulang.');
  if ((img && st) || (song && (img || st)) || (voice && (img || st || song)) || ((img || st || song || voice) && text.length > 200)) return fail(res, 400, 'Kirim gambar/stiker/suara dengan teks singkat saja');

  require('../services/adminActivityService').bump(req.user.uid, req.user.role, 'chat');
  const ident = await getIdentity(db, req.user);
  const msg = { uid: req.user.uid, name: ident.name, username: ident.username, role: req.user.role || 'user', ts: Date.now() };
  try { const st = await level.chatStamp(db, req.user.uid, msg.role); msg.lv = st.lv; if (st.fr && st.fr !== 'none' && !(level.frameById(st.fr) || {}).champ) msg.fr = st.fr; if (st.tt) msg.tt = st.tt; if (st.gw) msg.gw = 1; } catch (e) { /* level opsional */ }
  if (text) msg.text = text;

  if (img) {
    if (!chat.validMediaId(img)) return fail(res, 400, 'Gambar tidak valid');
    const m = await db.ref(`chatMedia/${img}/uid`).once('value');
    if (m.val() !== req.user.uid) return fail(res, 400, 'Gambar tidak ditemukan, unggah ulang');
    msg.img = img;
  }
  if (st) {
    if (!chat.validMediaId(st)) return fail(res, 400, 'Stiker tidak valid');
    const m = await db.ref(`chat/stickers/${st}/m`).once('value');
    if (!m.exists()) return fail(res, 400, 'Stiker tidak ditemukan');
    msg.st = st;
  }
  if (voice) {
    if (!chat.validMediaId(voice)) return fail(res, 400, 'Pesan suara tidak valid');
    const m = (await db.ref(`chatMedia/${voice}`).once('value')).val();
    if (!m || m.uid !== req.user.uid || !m.voice) return fail(res, 400, 'Pesan suara tidak ditemukan, rekam ulang');
    msg.voice = voice;
    msg.dur = Math.max(1, Math.min(chat.MAX_VOICE_SEC, Math.round(Number(req.body.dur) || 1)));
  }
  if (song) {
    // Lagu harus benar-benar ada di playlist owner; judul/kategori diambil dari server, bukan dari klien
    const url = String(song.url || '');
    const sysSnap = await db.ref('system').once('value');
    const sys = sysSnap.val() || {};
    const list = readPlaylist(sys.backsoundPlaylist);
    const found = list.find((s) => s.url === url) || (!list.length && sys.backsoundUrl === url ? { title: 'Backsound', url, cat: '' } : null);
    if (!found) return fail(res, 400, 'Lagu tidak ada di playlist');
    msg.song = { url: found.url, title: String(found.title).substring(0, 60), cat: String(found.cat || '').substring(0, 20) };
  }
  if (reply) {
    const rs = await db.ref(`${mpath(target)}/${String(reply).replace(/[.#$\[\]\/]/g, '')}`).once('value');
    const r = rs.val();
    if (r) msg.reply = { id: rs.key, uid: r.uid, name: r.name, text: chat.snippet(r) };
  }

  const ref = db.ref(mpath(target)).push();
  await ref.set(msg);
  // Notifikasi HANYA untuk yang di-tag (@username) atau @semua (khusus owner). Pesan biasa tidak membuat notifikasi.
  // Ditunggu (bukan fire-and-forget) karena di Vercel proses dihentikan begitu balasan terkirim.
  let streakOut = null;
  if (target.dm) {
    let st = null;
    try {
      const sk = require('../services/streakService');
      st = await sk.touch(db, target.pair, req.user.uid);
      if (st.rewards.length) {
        const paid = await sk.payAll(db, [req.user.uid, target.to], st.rewards);
        st.paid = paid.map((p) => ({ tier: p.tier, mine: p.per[req.user.uid] || {} }));
      }
      streakOut = { count: st.count, tier: st.tier, done: st.done, rewards: st.paid || [] };
    } catch (e) { console.warn('[chat] streak gagal:', e.message); }
    try { await notifyDm(db, req.user, ident, target, msg, ref.key, st); } catch (e) { console.warn('[chat] notif DM gagal:', e.message); }
  }
  else if (text) { try { await notifyMentions(db, req.user, ident, msg, ref.key); } catch (e) { console.warn('[chat] notif gagal:', e.message); } }
  trimOld(db, mpath(target)).catch(() => {});
  let xp = null;
  try { const r = await level.award(db, req.user.uid, 'chat', { role: msg.role }); if (r.gained) xp = { gained: r.gained, level: r.level, leveled: !!r.leveled }; } catch (e) { /* XP opsional */ }
  return res.json({ success: true, data: { id: ref.key, ts: msg.ts, xp, ...(streakOut ? { streak: streakOut } : {}) } });
}

// DM: catatan notifikasi untuk penerima + indeks percakapan (daftar DM) untuk kedua pihak
async function notifyDm(db, user, ident, target, msg, msgId, st) {
  const sx = st && st.last ? { st: st.count, sd: st.last } : {};
  const snip = chat.snippet(msg, 90) || (msg.voice ? '[suara]' : '');
  const toName = (await db.ref(`users/${target.to}/name`).once('value')).val() || 'User';
  const toUser = (await db.ref(`users/${target.to}/username`).once('value')).val() || '';
  await db.ref('/').update({
    [`chatMentions/${target.to}/${msgId}`]: { from: ident.name, role: msg.role, text: snip, ts: msg.ts, dm: user.uid },
    [`chatDm/${target.to}/${user.uid}`]: { name: ident.name, username: ident.username, text: snip, ts: msg.ts, unread: true, ...sx },
    [`chatDm/${user.uid}/${target.to}`]: { name: String(toName).substring(0, 40), username: String(toUser).substring(0, 30), text: snip, ts: msg.ts, ...sx },
  });
  await push.sendToUser(target.to, { title: 'DM dari ' + ident.name, body: snip, url: '/chat', tag: 'dm-' + user.uid });
}

async function notifyMentions(db, user, ident, msg, msgId) {
  const men = chat.extractMentions(msg.text);
  const note = { from: ident.name, role: msg.role, text: chat.snippet(msg, 90), ts: msg.ts };
  const updates = {};
  const pushTo = [];
  let pushAll = false;
  if (men.all && (user.role === 'owner' || user.role === 'righthand')) {
    // satu catatan untuk semua orang (tanpa menulis ke tiap user)
    updates['chat/allMention'] = { id: msgId, uid: user.uid, ...note };
    pushAll = true;
  }
  if (men.handles.length) {
    const uids = await Promise.all(men.handles.map((h) => db.ref(`usernames/${h}/uid`).once('value').then((s) => s.val()).catch(() => null)));
    uids.forEach((uid) => {
      if (typeof uid === 'string' && /^[A-Za-z0-9_-]{2,128}$/.test(uid) && uid !== user.uid) { updates[`chatMentions/${uid}/${msgId}`] = note; pushTo.push(uid); }
    });
  }
  if (Object.keys(updates).length) await db.ref('/').update(updates);
  if (pushAll) await push.sendToAll({ title: ident.name + ' (owner) memanggil semua', body: note.text, url: '/chat', tag: 'mention-all' }, { exceptUid: user.uid });
  await Promise.all(pushTo.map((u) => push.sendToUser(u, { title: ident.name + ' menyebutmu', body: note.text, url: '/chat', tag: 'mention' })));
  // Pesan biasa: notifikasi ke semua perangkat yang push-nya aktif. Dibatasi 1 siaran per 15 detik agar tidak spam / membebani server.
  if (!pushAll && push.configured()) {
    try {
      const now = Date.now();
      const gate = await db.ref('chat/pushAt').transaction((cur) => (typeof cur === 'number' && now - cur < 15000 ? undefined : now));
      if (gate && gate.committed) {
        const skip = new Set(pushTo);
        await push.sendToAll({ title: 'Global Chat • ' + ident.name, body: note.text, url: '/chat', tag: 'chat-all', quiet: true }, { exceptUid: user.uid, exceptUids: skip });
      }
    } catch (e) { /* notifikasi tidak boleh menggagalkan pesan */ }
  }
}

// ─── Daftar anggota (untuk popup @ dan cari user DM) ─────────
// Tanpa ?q= : daftar awal (maks MEMBERS_DEFAULT). Dengan ?q= : pencarian ke SEMUA user di server,
// supaya user yang tidak masuk daftar awal (akun banyak) tetap bisa ditemukan dan di-tag.
const MEMBERS_DEFAULT = 1500, MEMBERS_SCAN = 30000, SEARCH_MAX = 30;
let membersCache = { t: 0, v: [] };
const memberOf = (uid, u) => ({ uid, name: String(u.name || '').substring(0, 40), username: String(u.username || ''), role: u.role || 'user' });
async function loadMembers() {
  if (Date.now() - membersCache.t > 60 * 1000) {
    const all = (await getDb().ref('users').once('value')).val() || {};
    membersCache = {
      t: Date.now(),
      v: Object.keys(all).filter((uid) => { const u = all[uid] || {}; return u.username && u.status !== 'banned'; })
        .map((uid) => memberOf(uid, all[uid])).slice(0, MEMBERS_SCAN),
    };
  }
  return membersCache.v;
}
async function getMembers(req, res) {
  const q = String((req.query && req.query.q) || '').trim().toLowerCase().replace(/[^a-z0-9_. ]/g, '').substring(0, 30);
  const list = await loadMembers();
  res.set('Cache-Control', 'private, max-age=30');
  if (!q) return res.json({ success: true, data: list.slice(0, MEMBERS_DEFAULT) });
  const hit = list.filter((u) => u.username.toLowerCase().indexOf(q) >= 0 || u.name.toLowerCase().indexOf(q) >= 0);
  hit.sort((a, b) => (a.username.toLowerCase().indexOf(q) === 0 ? 0 : 1) - (b.username.toLowerCase().indexOf(q) === 0 ? 0 : 1));
  const out = hit.slice(0, SEARCH_MAX);
  // Akun yang baru daftar (belum masuk cache 60 detik) dicari lewat indeks username
  if (out.length < SEARCH_MAX && /^[a-z0-9_.]{2,30}$/.test(q)) {
    try {
      const snap = await getDb().ref('usernames').orderByKey().startAt(q).endAt(q + '\uf8ff').limitToFirst(10).once('value');
      const have = new Set(out.map((u) => u.uid)); const extra = [];
      snap.forEach((c) => { const uid = c.val() && c.val().uid; if (uid && !have.has(uid)) extra.push(uid); });
      for (const uid of extra) {
        const u = (await getDb().ref(`users/${uid}`).once('value')).val();
        if (u && u.username && u.status !== 'banned') out.push(memberOf(uid, u));
      }
    } catch (e) { /* cukup hasil dari cache */ }
  }
  return res.json({ success: true, data: out });
}

async function getMentions(req, res) {
  const db = getDb();
  const [mine, all] = await Promise.all([
    db.ref(`chatMentions/${req.user.uid}`).once('value'),
    db.ref('chat/allMention').once('value'),
  ]);
  const items = [];
  mine.forEach((c) => { items.push({ id: c.key, ...c.val() }); });
  items.sort((a, b) => a.ts - b.ts);
  const a = all.val();
  return res.json({ success: true, data: { items: items.slice(-30), all: a && a.uid !== req.user.uid ? a : null } });
}

async function clearMentions(req, res) {
  await getDb().ref(`chatMentions/${req.user.uid}`).remove();
  return res.json({ success: true });
}

// Buang pesan lama (+ media-nya) supaya database tidak membengkak. Dijalankan acak, tidak menahan balasan.
async function trimOld(db, path) {
  if (Math.random() > 0.12) return;
  const snap = await db.ref(path).orderByChild('ts').limitToLast(chat.KEEP_MESSAGES + 60).once('value');
  const all = [];
  snap.forEach((c) => { all.push({ id: c.key, img: c.val().img, voice: c.val().voice, poll: !!c.val().poll }); });
  const extra = all.length - chat.KEEP_MESSAGES;
  if (extra <= 0) return;
  const updates = {};
  all.slice(0, extra).forEach((m) => {
    updates[`${path}/${m.id}`] = null;
    if (m.img) updates[`chatMedia/${m.img}`] = null;
    if (m.voice) updates[`chatMedia/${m.voice}`] = null;
    if (m.poll) updates[`chat/polls/${m.id}`] = null;
  });
  await db.ref('/').update(updates);
}

async function deleteMessage(req, res) {
  const db = getDb();
  const id = String(req.params.id || '').replace(/[.#$\[\]\/]/g, '');
  if (!id) return fail(res, 400, 'ID pesan tidak valid');
  const target = tgt(req);
  if (!target) return fail(res, 400, 'Tujuan chat tidak valid');
  const snap = await db.ref(`${mpath(target)}/${id}`).once('value');
  const m = snap.val();
  if (!m) return res.json({ success: true });
  // di DM hanya pemilik pesan yang boleh menghapus (staff tidak mengintip DM)
  if (m.uid !== req.user.uid && (target.dm || !isStaff(req.user.role))) return fail(res, 403, 'Kamu hanya bisa menghapus pesanmu sendiri');
  const updates = { [`${mpath(target)}/${id}`]: null };
  if (m.img) updates[`chatMedia/${m.img}`] = null;
  if (m.voice) updates[`chatMedia/${m.voice}`] = null;
  if (m.poll) updates[`chat/polls/${id}`] = null;
  if (!target.dm) {
    if (target.room === 'umum') {
      const pin = (await db.ref('chat/pin/msgId').once('value')).val();
      if (pin === id) updates['chat/pin'] = null;
    }
    const pv = (await db.ref(`chat/pins/${target.room}`).once('value')).val() || {};
    Object.keys(pv).forEach((k) => { if (pv[k] && pv[k].msgId === id) updates[`chat/pins/${target.room}/${k}`] = null; });
  }
  await db.ref('/').update(updates);
  return res.json({ success: true });
}

// ─── Pratinjau link ───────────────────────────────────────────
async function getPreview(req, res) {
  const url = String(req.query.url || '');
  if (!chat.isSafePublicUrl(url)) return res.json({ success: true, data: null });
  const data = await linkPreview.fetchPreview(url);
  res.set('Cache-Control', 'private, max-age=600');
  return res.json({ success: true, data });
}

// ─── Edit pesan (hanya milik sendiri, maksimal 5 menit setelah dikirim) ───
const EDIT_WINDOW_MS = 5 * 60 * 1000;
async function editMessage(req, res) {
  const db = getDb();
  const id = String((req.body && req.body.id) || '').replace(/[.#$\[\]\/]/g, '');
  if (!id) return fail(res, 400, 'ID pesan tidak valid');
  const target = tgt(req);
  if (!target) return fail(res, 400, 'Tujuan chat tidak valid');
  const text = chat.cleanText(req.body && req.body.text);
  if (!text) return fail(res, 400, 'Teks tidak boleh kosong');
  const base = `${mpath(target)}/${id}`;
  const m = (await db.ref(base).once('value')).val();
  if (!m) return fail(res, 404, 'Pesan tidak ditemukan');
  if (m.uid !== req.user.uid) return fail(res, 403, 'Kamu hanya bisa mengedit pesanmu sendiri');
  if (m.poll || m.song || m.voice) return fail(res, 400, 'Pesan jenis ini tidak bisa diedit');
  if (Date.now() - (m.ts || 0) > EDIT_WINDOW_MS) return fail(res, 403, 'Batas waktu edit (5 menit) sudah lewat');
  if ((m.img || m.st) && text.length > 200) return fail(res, 400, 'Teks pesan bergambar/stiker maksimal 200 karakter');
  if (text === m.text) return res.json({ success: true, data: { id, text, edited: !!m.edited } });
  const now = Date.now();
  const updates = { [`${base}/text`]: text, [`${base}/edited`]: true, [`${base}/editedAt`]: now };
  if (!target.dm) {
    const merged = Object.assign({}, m, { text });
    const pv = (await db.ref(`chat/pins/${target.room}`).once('value')).val() || {};
    Object.keys(pv).forEach((k) => { if (pv[k] && pv[k].msgId === id) updates[`chat/pins/${target.room}/${k}/text`] = chat.snippet(merged, 200); });
  }
  await db.ref('/').update(updates);
  return res.json({ success: true, data: { id, text, edited: true, editedAt: now } });
}

// ─── Reaksi emoji (toggle) ───────────────────────────────────
async function reactMessage(req, res) {
  const db = getDb();
  const id = String((req.body && req.body.id) || '').replace(/[.#$\[\]\/]/g, '');
  const key = String((req.body && req.body.emoji) || '');
  if (!id) return fail(res, 400, 'ID pesan tidak valid');
  if (!chat.validReaction(key)) return fail(res, 400, 'Reaksi tidak valid');
  const target = tgt(req);
  if (!target) return fail(res, 400, 'Tujuan chat tidak valid');
  const base = `${mpath(target)}/${id}`;
  if (!(await db.ref(`${base}/ts`).once('value')).exists()) return fail(res, 404, 'Pesan tidak ditemukan');
  const ref = db.ref(`${base}/reactions/${key}/${req.user.uid}`);
  const had = (await ref.once('value')).exists();
  if (had) await ref.remove(); else await ref.set(true);
  const all = (await db.ref(`${base}/reactions`).once('value')).val() || {};
  return res.json({ success: true, on: !had, reactions: all });
}

// ─── Polling (owner membuat, semua user memilih) ─────────────
async function createPoll(req, res) {
  const db = getDb();
  const poll = chat.cleanPoll(req.body);
  if (!poll) return fail(res, 400, 'Isi pertanyaan dan 2–6 pilihan');
  const target = tgt(req);
  if (!target || target.dm) return fail(res, 400, 'Polling hanya untuk room');
  const ident = await getIdentity(db, req.user);
  const msg = { uid: req.user.uid, name: ident.name, username: ident.username, role: req.user.role, ts: Date.now(), poll };
  try { const st = await level.chatStamp(db, req.user.uid, msg.role); msg.lv = st.lv; if (st.fr && st.fr !== 'none' && !(level.frameById(st.fr) || {}).champ) msg.fr = st.fr; if (st.tt) msg.tt = st.tt; if (st.gw) msg.gw = 1; } catch (e) { /* level opsional */ }
  const ref = db.ref(mpath(target)).push();
  await ref.set(msg);
  return res.json({ success: true, data: { id: ref.key } });
}
async function votePoll(req, res) {
  const db = getDb();
  const id = String((req.body && req.body.id) || '').replace(/[.#$\[\]\/]/g, '');
  const opt = Number(req.body && req.body.opt);
  const target = tgt(req);
  if (!id || !target || target.dm) return fail(res, 400, 'Permintaan tidak valid');
  const m = (await db.ref(`${mpath(target)}/${id}`).once('value')).val();
  if (!m || !m.poll) return fail(res, 404, 'Polling tidak ditemukan');
  if (!Number.isInteger(opt) || opt < 0 || opt >= m.poll.opts.length) return fail(res, 400, 'Pilihan tidak valid');
  const ref = db.ref(`chat/polls/${id}/${req.user.uid}`);
  const cur = (await ref.once('value')).val();
  if (cur === opt) await ref.remove(); else await ref.set(opt);   // ketuk lagi = batalkan pilihan
  const votes = (await db.ref(`chat/polls/${id}`).once('value')).val() || {};
  return res.json({ success: true, votes });
}

// ─── Pesan suara ─────────────────────────────────────────────
async function uploadVoice(req, res) {
  const parsed = chat.parseAudioDataUrl(req.body && req.body.data);
  if (!parsed) return fail(res, 400, 'Rekaman tidak valid atau terlalu besar (maks 60 detik)');
  const id = newId();
  await getDb().ref(`chatMedia/${id}`).set({ d: parsed.buf.toString('base64'), m: parsed.mime, uid: req.user.uid, ts: Date.now(), voice: true });
  return res.json({ success: true, data: { id } });
}

// ─── Daftar DM ───────────────────────────────────────────────
async function getDms(req, res) {
  const v = (await getDb().ref(`chatDm/${req.user.uid}`).once('value')).val() || {};
  const items = Object.keys(v).map((uid) => ({ uid, ...v[uid] })).sort((a, b) => b.ts - a.ts).slice(0, 50);
  return res.json({ success: true, data: items });
}
async function readDm(req, res) {
  const other = String((req.body && req.body.uid) || '');
  if (!chat.UID_RE.test(other)) return fail(res, 400, 'UID tidak valid');
  const ref = getDb().ref(`chatDm/${req.user.uid}/${other}/unread`);
  if ((await ref.once('value')).exists()) await ref.remove();
  return res.json({ success: true });
}

// ─── Pin (maks. 5 per room) ──────────────────────────────────
const MAX_PINS = 5;
function pinList(val) {
  return Object.keys(val || {}).map((k) => ({ id: k, ...val[k] })).filter((p) => p && (p.text || p.img || p.st) && !(p.exp && p.exp < Date.now())).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}
// Pin lama (satu pin global di chat/pin) dipindah menjadi pin pertama di room Umum
async function migrateLegacyPin(db) {
  const old = (await db.ref('chat/pin').once('value')).val();
  if (!old) return;
  const key = db.ref('chat/pins/umum').push().key;
  await db.ref('/').update({ [`chat/pins/umum/${key}`]: old, 'chat/pin': null });
}
async function setPin(req, res) {
  const db = getDb();
  const target = chat.parseTarget({ room: String((req.body && req.body.room) || 'umum') }, req.user.uid);
  if (!target || target.dm) return fail(res, 400, 'Pin hanya untuk room');
  const room = target.room;
  const ident = await getIdentity(db, req.user);
  const pin = { name: ident.name, role: req.user.role, ts: Date.now() };
  const id = req.body && req.body.id ? String(req.body.id).replace(/[.#$\[\]\/]/g, '') : '';
  if (id) {
    const m = (await db.ref(`${mpath(target)}/${id}`).once('value')).val();
    if (!m) return fail(res, 404, 'Pesan tidak ditemukan');
    pin.msgId = id;
    pin.name = m.name; pin.role = m.role;
    pin.text = chat.snippet(m, 200);
    if (m.img) pin.img = m.img;
    if (m.st) pin.st = m.st;
  } else {
    const text = chat.cleanText(req.body && req.body.text).substring(0, 200);
    if (!text) return fail(res, 400, 'Teks pin kosong');
    pin.text = text;
  }
  if (room === 'umum') await migrateLegacyPin(db);
  const ref = db.ref(`chat/pins/${room}`);
  const key = ref.push().key;
  const tx = await ref.transaction((cur) => {
    const c = cur || {}; const vals = Object.values(c);
    if (vals.length >= MAX_PINS) return;
    if (pin.msgId && vals.some((v) => v && v.msgId === pin.msgId)) return;
    c[key] = pin; return c;
  });
  if (!tx.committed) {
    const cur = Object.values(tx.snapshot.val() || {});
    if (pin.msgId && cur.some((v) => v && v.msgId === pin.msgId)) return fail(res, 409, 'Pesan ini sudah dipin');
    return fail(res, 409, `Maksimal ${MAX_PINS} pin di room ini. Lepas salah satu dulu.`);
  }
  return res.json({ success: true, data: { id: key } });
}
async function clearPin(req, res) {
  const db = getDb();
  const q = Object.assign({}, req.query || {}, req.body && typeof req.body === 'object' ? req.body : {});
  const id = String(q.id || '').replace(/[.#$\[\]\/]/g, '');
  if (id === 'legacy') { await db.ref('chat/pin').set(null); return res.json({ success: true }); }
  const target = chat.parseTarget({ room: String(q.room || 'umum') }, req.user.uid);
  if (!target || target.dm) return fail(res, 400, 'Pin hanya untuk room');
  if (q.all === '1' || q.all === true) {
    await db.ref(`chat/pins/${target.room}`).set(null);
    if (target.room === 'umum') await db.ref('chat/pin').set(null);
    return res.json({ success: true });
  }
  if (!id) return fail(res, 400, 'ID pin kosong');
  await db.ref(`chat/pins/${target.room}/${id}`).set(null);
  return res.json({ success: true });
}

// ─── Gambar chat ─────────────────────────────────────────────
async function uploadImage(req, res) {
  const parsed = chat.parseImageDataUrl(req.body && req.body.data);
  if (!parsed) return fail(res, 400, 'Gambar tidak valid atau terlalu besar (maks ~230 KB, JPG/PNG/WebP)');
  const id = newId();
  await getDb().ref(`chatMedia/${id}`).set({ d: parsed.buf.toString('base64'), m: parsed.mime, uid: req.user.uid, ts: Date.now() });
  return res.json({ success: true, data: { id } });
}

async function serveBlob(node, req, res) {
  const id = req.params.id;
  if (!chat.validMediaId(id)) return res.status(404).end();
  const snap = await getDb().ref(`${node}/${id}`).once('value');
  const v = snap.val();
  if (!v || !v.d) return res.status(404).end();
  res.set('Content-Type', v.m || 'application/octet-stream');
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.set('X-Content-Type-Options', 'nosniff');
  return res.send(Buffer.from(v.d, 'base64'));
}
const serveMedia = (req, res) => serveBlob('chatMedia', req, res);
const serveSticker = (req, res) => serveBlob('chatSticker', req, res);

// ─── Avatar (thumbnail 64px) ─────────────────────────────────
const photoSvc = require('../services/photoService');
async function getAvatars(req, res) {
  const uids = String(req.query.uids || '').split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_-]{6,128}$/.test(s)).slice(0, 30);
  const db = getDb();
  const out = {};
  await Promise.all(uids.map(async (uid) => {
    if (uid === require('../services/aiService').AI_UID) { out[uid] = await require('./aiController').avatarUrl(db); return; }
    const [v, am] = await Promise.all([db.ref(`userThumbs/${uid}`).once('value').then((x) => x.val()), photoSvc.getAnimMeta(db, uid).catch(() => null)]);
    // PP bergerak: kirim URL animasinya (GIF/MP4); kalau tidak ada, thumbnail diam seperti biasa
    out[uid] = am ? photoSvc.animUrl(uid, am) : (typeof v === 'string' && /^data:image\//.test(v) ? v : '');
  }));
  res.set('Cache-Control', 'private, max-age=300');
  return res.json({ success: true, data: out });
}

// ─── Cadangan tanpa realtime: polling ────────────────────────
// Dipakai klien kalau Firebase realtime gagal (rules belum dipasang / blokir jaringan).
async function getState(req, res) {
  const db = getDb();
  const since = Number(req.query.since) || 0;
  const now = Date.now();
  if (req.query.ping === '1') {
    const ident = await getIdentity(db, req.user);
    db.ref(`chat/presence/${req.user.uid}`).set({ name: ident.name, ts: now }).catch(() => {});
  }
  const target = chat.parseTarget(req.query, req.user.uid);
  if (!target) return fail(res, 400, 'Tujuan chat tidak valid');
  let q = db.ref(mpath(target)).orderByChild('ts');
  q = since > 0 ? q.startAt(since + 1).limitToLast(100) : q.limitToLast(60);
  const [msgs, pinsSnap, stk, pres, polls, typ, rds] = await Promise.all([
    q.once('value'), target.dm ? Promise.resolve(null) : db.ref(`chat/pins/${target.room}`).once('value'),
    since > 0 && req.query.stk !== '1' ? Promise.resolve(null) : db.ref('chat/stickers').once('value'),
    db.ref('chat/presence').once('value'),
    db.ref('chat/polls').once('value'),
    db.ref(`chat/typing/${target.dm ? target.pair : target.room}`).once('value'),
    db.ref(`chat/reads/${target.dm ? target.pair : target.room}`).once('value'),
  ]);
  const messages = [];
  msgs.forEach((c) => { messages.push({ id: c.key, ...c.val() }); });
  let pins = pinsSnap ? pinList(pinsSnap.val()) : [];
  if (!target.dm && target.room === 'umum') {
    const legacy = (await db.ref('chat/pin').once('value')).val();
    if (legacy) pins = pins.concat([{ id: 'legacy', ...legacy }]).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  pins = pins.slice(0, MAX_PINS);
  let online = 0;
  const stale = [];
  pres.forEach((c) => {
    const ts = (c.val() && c.val().ts) || 0;
    if (now - ts < ONLINE_WINDOW_MS) online++;
    else if (now - ts > 10 * 60 * 1000) stale.push(c.key);
  });
  stale.slice(0, 20).forEach((k) => db.ref(`chat/presence/${k}`).remove().catch(() => {}));
  return res.json({ success: true, data: { rooms: roomList().filter((r) => r.custom).map((r) => ({ id: r.id, name: r.name })), closed: roomCache.closed, messages, pins: pins, stickers: stk ? (stk.val() || {}) : undefined, polls: polls.val() || {}, typing: typ.val() || {}, reads: rds.val() || {}, online, now } });
}

// ─── Stiker (owner) ──────────────────────────────────────────
function tgApi(method, params) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { const e = new Error('TELEGRAM_BOT_TOKEN belum diisi di environment server. Buat bot lewat @BotFather lalu isi token-nya.'); e.status = 400; throw e; }
  return axios.get(`https://api.telegram.org/bot${token}/${method}`, { params, timeout: 8000 })
    .then((r) => r.data.result)
    .catch((err) => {
      if (err.status) throw err;
      const e = new Error(err.response && err.response.status === 400 ? 'Pack stiker Telegram tidak ditemukan' : 'Gagal menghubungi Telegram');
      e.status = 400; throw e;
    });
}
async function tgDownload(fileId) {
  const file = await tgApi('getFile', { file_id: fileId });
  const r = await axios.get(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`, {
    responseType: 'arraybuffer', timeout: 10000, maxContentLength: chat.MAX_STICKER_BYTES,
  });
  return Buffer.from(r.data);
}
async function downloadUrl(url) {
  if (!chat.isSafePublicUrl(url)) throw new Error('URL tidak aman');
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000, maxContentLength: chat.MAX_STICKER_BYTES, maxRedirects: 2,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AMPremiumBot/2.0)' } });
  return Buffer.from(r.data);
}

// Satu panggilan memproses maksimal BATCH stiker (batas waktu serverless); klien mengulang sampai selesai.
const BATCH = 8;
async function importStickers(req, res) {
  const db = getDb();
  const offset = Math.max(0, parseInt(req.body && req.body.offset, 10) || 0);
  let items = [];     // [{ key, fetch: async () => Buffer }]
  let pack = '';
  let total = 0;

  try {
    const urls = Array.isArray(req.body && req.body.urls) ? req.body.urls.map(String).slice(0, 200) : null;
    if (urls) {
      pack = chat.cleanPackName(req.body.pack, 'Custom');
      const ok = urls.filter((u) => chat.isSafePublicUrl(u));
      total = ok.length;
      items = ok.slice(offset, offset + BATCH).map((u) => ({ key: u, fetch: () => downloadUrl(u) }));
    } else {
      const link = chat.parseStickerLink(req.body && req.body.link);
      if (!link) return fail(res, 400, 'Link tidak dikenali. Pakai link pack Telegram (t.me/addstickers/NAMA), sticker.ly (sticker.ly/s/KODE), atau link gambar langsung.');
      if (link.type === 'telegram') {
        const set = await tgApi('getStickerSet', { name: link.name });
        pack = chat.cleanPackName(req.body.pack || set.title, link.name);
        const list = set.stickers || [];
        total = list.length;
        items = list.slice(offset, offset + BATCH).map((s) => {
          // .tgs (animasi Lottie) tidak bisa diputar di browser biasa: pakai gambar pratinjau statisnya
          const useThumb = s.is_animated || (s.is_video && s.file_size > chat.MAX_STICKER_BYTES);
          const fid = useThumb && s.thumbnail ? s.thumbnail.file_id : s.file_id;
          const unique = useThumb && s.thumbnail ? (s.thumbnail.file_unique_id || fid) : s.file_unique_id;
          return { key: 'tg:' + unique, skip: useThumb && !s.thumbnail, fetch: () => tgDownload(fid) };
        });
      } else if (link.type === 'stickerly') {
        const page = await axios.get(link.url, { timeout: 10000, maxContentLength: 3 * 1024 * 1024, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AMPremiumBot/2.0)', 'Accept-Language': 'en' } });
        const found = chat.extractStickerly(page.data, link.code);
        if (!found.urls.length) return fail(res, 400, 'Stiker tidak ditemukan di halaman itu. Buka pack-nya di browser, salin link gambar stikernya, lalu tempel di kolom "link gambar langsung".');
        pack = chat.cleanPackName(req.body.pack || found.name, 'Sticker.ly');
        total = found.urls.length;
        items = found.urls.slice(offset, offset + BATCH).map((u) => ({ key: u, fetch: () => downloadUrl(u) }));
      } else {
        pack = chat.cleanPackName(req.body.pack, 'Custom');
        total = 1;
        items = offset === 0 ? [{ key: link.url, fetch: () => downloadUrl(link.url) }] : [];
      }
    }
  } catch (err) {
    return fail(res, err.status || 502, err.message || 'Gagal membaca pack stiker');
  }

  const existing = (await db.ref('chat/stickers').once('value')).val() || {};
  const have = new Set(Object.values(existing).map((s) => s.src));
  let count = Object.keys(existing).length;
  let added = 0, skipped = 0;
  const why = { dup: 0, big: 0, fail: 0, full: 0 };   // alasan dilewati, supaya owner tahu kenapa impor tidak lengkap
  const updates = {};
  const srcHash = (k) => crypto.createHash('sha1').update(k).digest('hex').slice(0, 20);

  // Unduh semua file dalam satu batch SECARA PARALEL (sebelumnya berurutan: 8 stiker x ~1 detik bisa melewati batas waktu)
  const fetched = await Promise.all(items.map((it) => {
    if (it.skip || have.has(srcHash(it.key))) return Promise.resolve(null);
    return it.fetch().then((buf) => ({ buf }), (error) => ({ error }));
  }));

  for (let i = 0; i < items.length; i++) {
    const it = items[i], got = fetched[i];
    const h = srcHash(it.key);
    if (it.skip) { skipped++; why.fail++; continue; }
    if (have.has(h)) { skipped++; why.dup++; continue; }
    if (count >= chat.MAX_STICKERS) { skipped++; why.full++; continue; }
    try {
      if (!got || got.error) throw (got && got.error) || new Error('gagal');
      const buf = got.buf;
      const mime = chat.sniffMime(buf);
      if (!mime || buf.length > chat.MAX_STICKER_BYTES) { skipped++; why.big++; continue; }
      const id = newId();
      updates[`chatSticker/${id}`] = { d: buf.toString('base64'), m: mime };
      updates[`chat/stickers/${id}`] = { pack, m: mime, ts: Date.now(), src: h };
      have.add(h); count++; added++;
    } catch (e) { skipped++; why.fail++; }
  }
  if (added) await db.ref('/').update(updates);
  const next = offset + BATCH;
  return res.json({ success: true, data: { pack, added, skipped, why, max: chat.MAX_STICKERS, total, next: next < total ? next : null, done: next >= total } });
}

async function listStickers(req, res) {
  const v = (await getDb().ref('chat/stickers').once('value')).val() || {};
  return res.json({ success: true, data: v });
}

async function deleteSticker(req, res) {
  const id = req.params.id;
  if (!chat.validMediaId(id)) return fail(res, 400, 'ID stiker tidak valid');
  await getDb().ref('/').update({ [`chat/stickers/${id}`]: null, [`chatSticker/${id}`]: null });
  return res.json({ success: true });
}
async function deletePack(req, res) {
  const pack = String(req.params.pack || '');
  const db = getDb();
  const all = (await db.ref('chat/stickers').once('value')).val() || {};
  const updates = {};
  Object.keys(all).forEach((id) => { if (all[id].pack === pack) { updates[`chat/stickers/${id}`] = null; updates[`chatSticker/${id}`] = null; } });
  if (Object.keys(updates).length) await db.ref('/').update(updates);
  return res.json({ success: true, data: { removed: Object.keys(updates).length / 2 } });
}

// ─── Mengetik & dilihat lewat server (untuk mode polling; mode realtime menulis langsung ke Firebase) ───
const ctxOf = (t) => (t.dm ? t.pair : t.room);
async function postTyping(req, res) {
  const t = tgt(req);
  if (!t) return fail(res, 400, 'Tujuan chat tidak valid');
  const ident = await getIdentity(getDb(), req.user);
  const ref = getDb().ref(`chat/typing/${ctxOf(t)}/${req.user.uid}`);
  if (req.body && req.body.on === false) await ref.remove(); else await ref.set({ name: String(ident.name).substring(0, 40), ts: Date.now() });
  return res.json({ success: true });
}
async function postRead(req, res) {
  const t = tgt(req);
  const ts = Number(req.body && req.body.ts);
  if (!t || !Number.isFinite(ts) || ts <= 0 || ts > Date.now() + 60000) return fail(res, 400, 'Permintaan tidak valid');
  const ident = await getIdentity(getDb(), req.user);
  await getDb().ref(`chat/reads/${ctxOf(t)}/${req.user.uid}`).set({ name: String(ident.name).substring(0, 40), ts });
  return res.json({ success: true });
}

module.exports = { _resetRoomCache: () => { membersCache = { t: 0, v: [] }; roomCache = { t: 0, closed: {} }; chat.setCustomRooms({}); }, loadRoomsMw, createRoom, deleteRoom, getRooms, postTyping, postRead, createPoll, votePoll, uploadVoice, getDms, readDm, reactMessage, editMessage, getPreview, EDIT_WINDOW_MS, getMembers, getMentions, clearMentions, sendMessage, deleteMessage, setPin, clearPin, uploadImage, serveMedia, serveSticker, getAvatars, getState, importStickers, listStickers, deleteSticker, deletePack };
