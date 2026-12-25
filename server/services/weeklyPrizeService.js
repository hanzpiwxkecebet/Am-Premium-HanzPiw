// Hadiah mingguan papan peringkat: Juara 1-4 minggu lalu. Dibayar sekali per minggu (klaim atomik), dipicu saat papan dibuka / cron.
// Semua hadiah berupa fitur di dalam web (tanpa biaya uang).
const level = require('./levelService');
const { extendPremium, isPremiumExpired } = require('./premiumService');

const DAY = 86400000;
const TITLES = { 1: 'Raja Minggu Ini', 2: 'Pangeran', 3: 'Ksatria', 4: 'Pendekar' };
// Hadiah tetap per peringkat: days = Premium, limit = tambah limit harian permanen, unl = hari Limit Tak Terbatas, box = kotak misterius
const PRIZES = {
  1: { days: 14, limit: 30, unl: 3, box: 'big' },
  2: { days: 10, limit: 20, unl: 1, box: 'small' },
  3: { days: 7, limit: 10 },
  4: { days: 3, limit: 5 },
};
const BOXES = {
  big: [{ limit: 50 }, { days: 30 }, { unl: 7 }],
  small: [{ limit: 10 }, { days: 7 }, { unl: 2 }],
};
// Juara bertahan: rank 1 beruntun -> tambahan hari Premium
const streakBonus = (n) => (n >= 4 ? 21 : n === 3 ? 14 : n === 2 ? 7 : 0);
// Kemenangan juara 1 kumulatif -> gelar (Veteran 3, Master 5, Legenda 10 + Premium 1 tahun sekali)
const WIN_DAYS_AT_10 = 365;

// Jackpot Juara 1: peluang awal 5%, naik 5% tiap minggu tidak kena (maks 50%), kembali 5% setelah kena
const JP = { start: 5, step: 5, max: 50, prize: { days: 60, unl: 30 } };

const EXEMPT = new Set(['owner']);
const eligible = (u) => !!u && !EXEMPT.has(u.role) && u.status !== 'banned' && u.status !== 'suspended';

async function grant(db, uid, rw) {
  const got = {};
  const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
  const upd = {};
  if (rw.days && (u.role === 'user' || u.role === 'premium')) {
    const cur = u.role === 'premium' && !isPremiumExpired(u) ? u.premiumExpiresAt : 0;
    upd[`users/${uid}/role`] = 'premium';
    upd[`users/${uid}/premiumExpiresAt`] = extendPremium(cur, rw.days);
    got.days = rw.days;
  }
  if (rw.unl) {
    const cur = Number(u.unlimitedUntil) > Date.now() ? Number(u.unlimitedUntil) : Date.now();
    upd[`users/${uid}/unlimitedUntil`] = cur + rw.unl * DAY;
    got.unl = rw.unl;
  }
  if (Object.keys(upd).length) await db.ref('/').update(upd);
  if (rw.limit) {
    const { getDefaultLimit } = require('./limitService');
    const fb = await getDefaultLimit();
    await db.ref(`users/${uid}/dailyLimit`).transaction((v) => (typeof v === 'number' ? v : fb) + rw.limit);
    got.limit = rw.limit;
  }
  return got;
}
const merge = (a, b) => { for (const k of Object.keys(b)) a[k] = (a[k] || 0) + b[k]; return a; };

function pickBox(kind, rnd = Math.random) {
  const list = BOXES[kind];
  return list ? list[Math.min(list.length - 1, Math.floor(rnd() * list.length))] : null;
}

async function announce(db, ranks, streakN, jackpot) {
  const chatSvc = require('./chatService');
  const names = ranks.map((r) => `${['🥇', '🥈', '🥉', '4️⃣'][r.rank - 1]} @${r.username || r.name}`).join('  ');
  const king = ranks.find((r) => r.rank === 1);
  const text = `🏆 Juara mingguan: ${names}\n👑 @${king.username || king.name} jadi ${TITLES[1]}${streakN > 1 ? ` (${streakN} minggu beruntun!)` : ''}. Hadiah sudah masuk, selamat!${jackpot ? '\n🎰 JACKPOT! Raja minggu ini kena jackpot 60 hari Premium + 30 hari Limit Tak Terbatas!' : ''}`;
  await db.ref(chatSvc.messagesPath({ room: 'umum' })).push().set({
    uid: require('./aiService').AI_UID, name: 'Pengumuman', username: 'pengumuman', role: 'ai', badge: '🏆', ai: true, champ: 1, ts: Date.now(), text,
  });
}

/** Bayar hadiah minggu `key`. Mengembalikan null kalau sudah pernah dibayar. */
async function settle(db, key, now = Date.now(), rnd = Math.random) {
  const claim = await db.ref(`system/weeklyPaid/${key}`).transaction((c) => (c ? undefined : now));
  if (!claim.committed) return null;
  const rows = await level.rankedWeek(db, key);
  const picked = [];
  for (const r of rows) {
    if (picked.length >= 4) break;
    if (r.xp < 20) break;                       // butuh aktivitas minimal supaya tidak juara tanpa usaha
    const u = (await db.ref(`users/${r.uid}`).once('value')).val();
    if (!eligible(u)) continue;
    picked.push({ uid: r.uid, name: u.name || u.username || 'User', username: u.username || '', xp: r.xp, rank: picked.length + 1, role: u.role });
  }
  if (!picked.length) return [];
  const wk = level.weekInfo(now);
  // Streak juara bertahan (rank 1 beruntun)
  const prev = (await db.ref('system/champStreak').once('value')).val() || {};
  const king = picked[0];
  const streakN = prev.uid === king.uid && prev.week === new Date(Date.parse(key) - 7 * DAY).toISOString().slice(0, 10) ? (Number(prev.n) || 0) + 1 : 1;
  await db.ref('system/champions/current').set({
    week: key, until: wk.endsAt, ranks: picked.map((p) => ({ uid: p.uid, name: p.name, username: p.username, rank: p.rank })), streak: streakN,
    message: '', song: null, broadcast: false, at: now,
  });
  level.forgetChampions();
  const out = [];
  let jackpot = false;
  for (const p of picked) {
    const base = PRIZES[p.rank];
    const got = merge({}, await grant(db, p.uid, base));
    let box = null;
    if (base.box) { box = pickBox(base.box); if (box) merge(got, await grant(db, p.uid, box)); }
    if (p.rank === 1) {
      const sb = streakBonus(streakN);
      if (sb) merge(got, await grant(db, p.uid, { days: sb }));
      const ref = db.ref(`users/${p.uid}/cw`);
      const t = await ref.transaction((v) => (Number(v) || 0) + 1);
      const wins = Number(t.snapshot.val()) || 1;
      if (wins === 10) merge(got, await grant(db, p.uid, { days: WIN_DAYS_AT_10 }));
      const jp = (await db.ref('system/jackpot').once('value')).val() || {};
      const chance = Math.min(JP.max, Number(jp.chance) || JP.start);
      jackpot = rnd() * 100 < chance;
      if (jackpot) merge(got, await grant(db, p.uid, JP.prize));
      await db.ref('system/jackpot').set({ chance: jackpot ? JP.start : Math.min(JP.max, chance + JP.step), lastWin: jackpot ? { uid: p.uid, username: p.username, week: key } : (jp.lastWin || null) });
    }
    await db.ref(`users/${p.uid}/champPrize`).set({ week: key, rank: p.rank, title: TITLES[p.rank], got, box: box || null, at: now }).catch(() => {});
    await db.ref(`system/hallOfFame/${key}/${p.rank}`).set({ uid: p.uid, name: p.name, username: p.username, xp: p.xp }).catch(() => {});
    try { require('../middleware/auth').invalidateUser(p.uid); } catch (e) { /* abaikan */ }
    try {
      await require('./pushService').sendToUser(p.uid, { title: `${['🥇', '🥈', '🥉', '🏅'][p.rank - 1]} Kamu ${TITLES[p.rank]}!`, body: 'Hadiah mingguan sudah masuk ke akunmu.', url: '/leaderboard' });
    } catch (e) { /* abaikan */ }
    out.push({ uid: p.uid, rank: p.rank, got, box, ...(p.rank === 1 ? { jackpot } : {}) });
  }
  await db.ref('system/champStreak').set({ uid: king.uid, n: streakN, week: key }).catch(() => {});
  try { await announce(db, picked, streakN, jackpot); } catch (e) { /* abaikan */ }
  return out;
}

async function settleCurrent(db) {
  try { return await settle(db, level.weekInfo().prevKey); } catch (e) { return null; }
}

/** Data juara untuk halaman beranda / papan: juara minggu berjalan + Hall of Fame. */
async function overview(db) {
  await settleCurrent(db);
  const c = await level.champions(db);
  const hallRaw = (await db.ref('system/hallOfFame').once('value')).val() || {};
  const hall = Object.keys(hallRaw).sort().reverse().slice(0, 8).map((wk) => ({ week: wk, ranks: Object.keys(hallRaw[wk]).sort().map((r) => Object.assign({ rank: Number(r) }, hallRaw[wk][r])) }));
  const active = c && !c.expired ? c : null;
  const jp = (await db.ref('system/jackpot').once('value')).val() || {};
  return { jackpot: { chance: Math.min(JP.max, Number(jp.chance) || JP.start), lastWin: jp.lastWin || null }, current: active, hall, prizes: PRIZES, titles: TITLES, golden: level.goldenInfo() };
}

const KING_LIMIT = 100;
function oneSentence(s) { return String(s || '').replace(/\s+/g, ' ').trim().substring(0, KING_LIMIT); }

async function requireKing(db, uid) {
  if ((await level.championRank(db, uid)) !== 1) throw Object.assign(new Error('Hanya Raja minggu ini'), { status: 403 });
}
async function setKingMessage(db, uid, text) {
  await requireKing(db, uid);
  const t = oneSentence(text);
  await db.ref('system/champions/current/message').set(t);
  level.forgetChampions();
  return t;
}
async function setKingSong(db, uid, url) {
  await requireKing(db, uid);
  const { readPlaylist } = require('./playlistService');
  const list = readPlaylist((await db.ref('system/backsoundPlaylist').once('value')).val());
  const s = list.find((x) => x.url === String(url || ''));
  if (!s) throw Object.assign(new Error('Lagu tidak ada di playlist'), { status: 404 });
  const song = { url: s.url, title: String(s.title || 'Lagu').substring(0, 80) };
  await db.ref('system/champions/current/song').set(song);
  level.forgetChampions();
  return song;
}
/** Satu siaran global per minggu: pesan khusus di chat Umum + pin 24 jam. */
async function kingBroadcast(db, uid, text, now = Date.now()) {
  await requireKing(db, uid);
  const t = require('./chatService').cleanText(text).substring(0, 200);
  if (!t) throw Object.assign(new Error('Pesan kosong'), { status: 400 });
  const c = (await db.ref('system/champions/current').once('value')).val() || {};
  const claim = await db.ref('system/champions/current/broadcast').transaction((v) => (v ? undefined : now));
  if (!claim.committed) throw Object.assign(new Error('Siaran minggu ini sudah dipakai'), { status: 409 });
  const me = c.ranks.find((r) => r.uid === uid);
  const chatSvc = require('./chatService');
  await db.ref(chatSvc.messagesPath({ room: 'umum' })).push().set({
    uid, name: me.name, username: me.username, role: 'user', champ: 1, ts: now, text: t, ...(await level.chatStamp(db, uid, 'user')),
  });
  await db.ref('chat/pins/umum/champ').set({ name: me.name, role: 'user', text: `👑 ${t}`.substring(0, 200), ts: now, exp: now + DAY });
  level.forgetChampions();
  return { text: t };
}

module.exports = { JP, PRIZES, BOXES, TITLES, streakBonus, pickBox, settle, settleCurrent, overview, setKingMessage, setKingSong, kingBroadcast, grant };
