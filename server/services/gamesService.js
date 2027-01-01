// Games Center: sesi permainan, hadiah XP/Coins (dengan batas harian), misi harian, achievement, toko, papan skor.
// Data (hanya server yang menulis):
//   system/games                 { [gameId]: { enabled, xp, coins } }   pengaturan admin
//   gameStats/{uid}              { coins, played, wins, ts, byGame:{id:{p,best,w}}, ach:{id:ms}, own:{item:1}, eq:{snake,bb},
//                                  daily:{ day, xp, coins, plays:{id:n}, login, m:{play,score,games:{id:1}}, claimed:{id:1} } }
//   gameSess/{uid}               { id, g, t }  satu sesi aktif per user (dipakai sekali)
//   gameHistory/{uid}            [ {g, s, w, xp, c, t} ... ] maks 30 terakhir
//   gameBoard/{gameId}/{uid}     { s, n, t }  skor terbaik;  gameBoard/_xp/{uid} { s: total XP game, n, t }
//   gameCount/{gameId}           jumlah permainan
//   gameSave/{uid}/{gameId}      string JSON (progres tersimpan, maks 6000 karakter)
const crypto = require('crypto');
const level = require('./levelService');

const WIB_MS = 7 * 3600 * 1000;
const dayOf = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);

// orient: 'p' portrait, 'l' landscape. target: skor yang memberi hadiah penuh. rate: skor maksimal wajar per detik.
const GAMES = {
  '2048':      { name: '2048',       orient: 'p', xp: 12, coins: 20, target: 3000, rate: 600, slack: 400,  winScore: 0 },
  'snake':     { name: 'Snake',      orient: 'l', xp: 10, coins: 15, target: 25,   rate: 6,   slack: 3,    winScore: 20 },
  'watersort': { name: 'Water Sort', orient: 'p', xp: 12, coins: 20, target: 200,  rate: 100, slack: 100,  winScore: 0 },
  'blockblast':{ name: 'Block Blast',orient: 'p', xp: 12, coins: 20, target: 2000, rate: 300, slack: 300,  winScore: 1500 },
  'bubblepop': { name: 'Bubble Pop', orient: 'p', xp: 12, coins: 20, target: 1500, rate: 400, slack: 300,  winScore: 800 },
  'miner':     { name: 'Mining Tycoon', orient: 'p', xp: 5, coins: 150, idle: true },
  'factory':   { name: 'Idle Factory', orient: 'p', xp: 5, coins: 150, idle: true },
  'caring':    { name: 'Caring Animals', orient: 'p', xp: 10, coins: 15, target: 150, rate: 34, slack: 30, winScore: 120 },
};
const MIN_SECONDS = 10;          // di bawah ini tidak ada hadiah
const DAY_XP_CAP = 150;          // XP dari game per hari
const DAY_COIN_CAP = 400;        // Coins dari permainan per hari
const REWARDED_PLAYS = 10;       // permainan berhadiah per game per hari
const SESSION_TTL = 3 * 3600 * 1000;
const SAVE_MAX = 6000;
const HIST_MAX = 30;
const LOGIN_REWARD = { xp: 5, coins: 20 };

const ITEMS = {
  snk_neon:  { slot: 'snake', name: 'Neon',       price: 200 },
  snk_gold:  { slot: 'snake', name: 'Emas',       price: 400 },
  bb_jelly:  { slot: 'bb',    name: 'Jelly',      price: 300 },
  bb_fruit:  { slot: 'bb',    name: 'Buah',       price: 300 },
};
const DEFAULT_ITEM = { snake: 'snk_classic', bb: 'bb_classic' };

const MISSIONS = [
  { id: 'play3',  name: 'Main 3 permainan',          need: 3,   key: 'play',  xp: 15, coins: 30 },
  { id: 'diff2',  name: 'Coba 2 game berbeda',       need: 2,   key: 'games', xp: 15, coins: 30 },
  { id: 'score',  name: 'Kumpulkan 1.000 skor',      need: 1000, key: 'score', xp: 20, coins: 40 },
];

const ACH = [
  { id: 'first',   name: 'Langkah Pertama', desc: 'Selesaikan 1 permainan',        coins: 20,  ok: (s) => s.played >= 1 },
  { id: 'play10',  name: 'Pemain Setia',    desc: 'Selesaikan 10 permainan',       coins: 50,  ok: (s) => s.played >= 10 },
  { id: 'play50',  name: 'Gamer Sejati',    desc: 'Selesaikan 50 permainan',       coins: 150, ok: (s) => s.played >= 50 },
  { id: 'win5',    name: 'Pemenang',        desc: 'Menang 5 kali',                 coins: 80,  ok: (s) => s.wins >= 5 },
  { id: 'all4',    name: 'Serba Bisa',      desc: 'Mainkan semua game',            coins: 100, ok: (s) => Object.keys(GAMES).filter((g) => !GAMES[g].idle).every((g) => s.byGame[g] && s.byGame[g].p > 0) },
  { id: 'rich',    name: 'Kaya Coins',      desc: 'Kumpulkan 500 Coins',           coins: 0,   ok: (s) => s.coins >= 500 },
  { id: 'snake20', name: 'Ular Panjang',    desc: 'Snake skor 20',                 coins: 60,  ok: (s) => (s.byGame.snake || {}).best >= 20 },
  { id: 'bubble1000', name: 'Pemecah Gelembung', desc: 'Bubble Pop skor 1.000', coins: 80, ok: (s) => (s.byGame.bubblepop || {}).best >= 1000 },
  { id: 'care100', name: 'Pawang Hebat', desc: 'Caring Animals skor 100', coins: 80, ok: (s) => (s.byGame.caring || {}).best >= 100 },
  { id: 'bb2000',  name: 'Ahli Blast',      desc: 'Block Blast skor 2.000',        coins: 80,  ok: (s) => (s.byGame.blockblast || {}).best >= 2000 },
];

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

async function config(db) {
  const raw = (await db.ref('system/games').once('value')).val() || {};
  const out = {};
  for (const id of Object.keys(GAMES)) {
    const g = GAMES[id], c = raw[id] || {};
    out[id] = {
      id, name: g.name, orient: g.orient, idle: !!g.idle,
      enabled: c.enabled !== false,
      xp: Math.max(0, Math.min(50, Math.floor(num(c.xp, g.xp)))),
      coins: Math.max(0, Math.min(200, Math.floor(num(c.coins, g.coins)))),
    };
  }
  return out;
}

function freshDaily(day) { return { day, xp: 0, coins: 0, plays: {}, login: 0, m: { play: 0, score: 0, games: {} }, claimed: {} }; }
function normStats(raw, day) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = s.daily && s.daily.day === day ? s.daily : freshDaily(day);
  d.plays = d.plays || {}; d.claimed = d.claimed || {}; d.m = d.m || {}; d.m.games = d.m.games || {};
  d.m.play = num(d.m.play); d.m.score = num(d.m.score); d.xp = num(d.xp); d.coins = num(d.coins);
  return {
    coins: Math.max(0, num(s.coins)), played: num(s.played), wins: num(s.wins), totalScore: num(s.totalScore),
    byGame: s.byGame || {}, ach: s.ach || {}, own: s.own || {}, eq: s.eq || {}, daily: d,
  };
}
async function getStats(db, uid, now = Date.now()) {
  return normStats((await db.ref(`gameStats/${uid}`).once('value')).val(), dayOf(now));
}
async function mutateStats(db, uid, now, fn) {
  const day = dayOf(now);
  let out = null, aborted = false;
  const first = (await db.ref(`gameStats/${uid}`).once('value')).val();
  const r = await db.ref(`gameStats/${uid}`).transaction((cur) => {
    if (cur == null) cur = first;
    const s = normStats(cur, day);
    out = fn(s);
    if (out && out.abort) { aborted = true; return undefined; }
    return s;
  });
  if (aborted) return out;
  if (!r.committed) throw fail(409, 'Coba lagi sebentar');
  return out;
}

function missionList(s) {
  return MISSIONS.map((m) => {
    const p = m.key === 'games' ? Object.keys(s.daily.m.games).length : num(s.daily.m[m.key]);
    return { id: m.id, name: m.name, need: m.need, progress: Math.min(m.need, p), xp: m.xp, coins: m.coins, done: p >= m.need, claimed: !!s.daily.claimed[m.id] };
  });
}

// ---- sesi ----
async function start(db, uid, game, now = Date.now()) {
  const cfg = await config(db);
  if (!GAMES[game] || GAMES[game].idle) throw fail(400, 'Game tidak ditemukan');
  if (!cfg[game].enabled) throw fail(403, 'Game sedang dinonaktifkan', 'disabled');
  const id = crypto.randomBytes(9).toString('hex');
  await db.ref(`gameSess/${uid}`).set({ id, g: game, t: now });
  return { sid: id, game };
}

// Hitung hadiah dasar dari skor (sebelum batas harian)
function baseReward(game, cfg, score, won) {
  const g = GAMES[game];
  const f = Math.min(1, 0.25 + 0.75 * (score / g.target));
  const bonus = won ? 1.25 : 1;
  return { xp: Math.round(Math.min(cfg.xp, cfg.xp * f * bonus)), coins: Math.round(Math.min(cfg.coins, cfg.coins * f * bonus)) };
}

async function submit(db, uid, role, name, body, now = Date.now()) {
  const sid = String((body && body.sid) || '');
  let score = Math.floor(num(body && body.score, -1));
  const won = !!(body && body.won);
  if (!sid || score < 0 || score > 100000000) throw fail(400, 'Data tidak valid');
  // sesi dipakai sekali (transaksi menghapusnya)
  let sess = null;
  const first = (await db.ref(`gameSess/${uid}`).once('value')).val();
  await db.ref(`gameSess/${uid}`).transaction((cur) => {
    if (cur == null) cur = first;
    if (!cur || cur.id !== sid) { sess = null; return undefined; }
    sess = cur; return null;
  });
  if (!sess) throw fail(400, 'Sesi permainan tidak valid atau sudah dipakai', 'session');
  const game = sess.g, g = GAMES[game];
  if (!g) throw fail(400, 'Game tidak valid');
  const secs = Math.max(0, (now - sess.t) / 1000);
  if (now - sess.t > SESSION_TTL) throw fail(400, 'Sesi kedaluwarsa', 'session');
  const cfg = (await config(db))[game];
  const plausible = score <= g.rate * secs + g.slack;
  if (!plausible) score = Math.floor(g.rate * secs + g.slack);   // skor dipangkas ke batas wajar
  const isWin = (g.winScore ? score >= g.winScore : false) || (won && plausible && secs >= MIN_SECONDS);

  const reward = { xp: 0, coins: 0 };
  const newAch = [];
  const res = await mutateStats(db, uid, now, (s) => {
    const d = s.daily;
    const bg = s.byGame[game] = s.byGame[game] || { p: 0, best: 0, w: 0 };
    bg.p = num(bg.p) + 1; bg.w = num(bg.w) + (isWin ? 1 : 0);
    const isBest = score > num(bg.best);
    if (isBest) bg.best = score;
    s.played += 1; s.totalScore += score; if (isWin) s.wins += 1;
    d.m.play += 1; d.m.score += score; d.m.games[game] = 1;
    const eligible = secs >= MIN_SECONDS && score > 0 && cfg.enabled && num(d.plays[game]) < REWARDED_PLAYS;
    if (eligible) {
      d.plays[game] = num(d.plays[game]) + 1;
      const b = baseReward(game, cfg, score, isWin);
      reward.xp = Math.max(0, Math.min(b.xp, DAY_XP_CAP - d.xp));
      reward.coins = Math.max(0, Math.min(b.coins, DAY_COIN_CAP - d.coins));
      d.xp += reward.xp; d.coins += reward.coins; s.coins += reward.coins;
    }
    for (const a of ACH) {
      if (!s.ach[a.id] && a.ok(s)) { s.ach[a.id] = now; newAch.push({ id: a.id, name: a.name, coins: a.coins }); s.coins += a.coins; }
    }
    return { best: bg.best, isBest, coins: s.coins };
  });

  let lv = null;
  if (reward.xp > 0) {
    lv = await level.award(db, uid, 'bonus', { role, amount: reward.xp, maxBonus: 100, now });
  }
  // papan skor + hitungan + riwayat
  const nm = String(name || 'User').substring(0, 30);
  if (res.isBest) await db.ref(`gameBoard/${game}/${uid}`).set({ s: score, n: nm, t: now });
  if (reward.xp > 0) await db.ref(`gameBoard/_xp/${uid}`).transaction((c) => ({ s: num(c && c.s) + reward.xp, n: nm, t: now })).catch(() => {});
  await db.ref(`gameCount/${game}`).transaction((n) => num(n) + 1).catch(() => {});
  await pushHistory(db, uid, { g: game, s: score, w: isWin ? 1 : 0, xp: reward.xp, c: reward.coins, t: now });
  return {
    game, score, won: isWin, best: res.best, newBest: res.isBest, xp: reward.xp, coins: reward.coins, totalCoins: res.coins,
    level: lv && lv.level, leveled: !!(lv && lv.leveled), achievements: newAch, clipped: !plausible,
  };
}

async function addCoins(db, uid, n, now = Date.now()) {
  if (n > 0) await mutateStats(db, uid, now, (s) => { s.coins += n; return { ok: true }; });
}
async function pushHistory(db, uid, entry) {
  const first = (await db.ref(`gameHistory/${uid}`).once('value')).val();
  await db.ref(`gameHistory/${uid}`).transaction((cur) => {
    if (cur == null) cur = first;
    const arr = Array.isArray(cur) ? cur.slice() : Object.values(cur || {});
    arr.unshift(entry);
    return arr.slice(0, HIST_MAX);
  }).catch(() => {});
}

// ---- harian, misi, toko ----
async function claimLogin(db, uid, role, now = Date.now()) {
  const out = await mutateStats(db, uid, now, (s) => {
    if (s.daily.login) return { abort: true };
    s.daily.login = 1; s.coins += LOGIN_REWARD.coins;
    return { coins: s.coins };
  });
  if (out.abort) throw fail(400, 'Hadiah harian sudah diambil');
  const lv = await level.award(db, uid, 'bonus', { role, amount: LOGIN_REWARD.xp, maxBonus: 100, now });
  return { xp: lv.gained || 0, coins: LOGIN_REWARD.coins, totalCoins: out.coins };
}

async function claimMission(db, uid, role, id, now = Date.now()) {
  const m = MISSIONS.find((x) => x.id === id);
  if (!m) throw fail(400, 'Misi tidak ditemukan');
  const out = await mutateStats(db, uid, now, (s) => {
    const row = missionList(s).find((x) => x.id === id);
    if (!row.done) return { abort: true, why: 'Misi belum selesai' };
    if (row.claimed) return { abort: true, why: 'Hadiah misi sudah diambil' };
    s.daily.claimed[id] = 1; s.coins += m.coins;
    return { coins: s.coins };
  });
  if (out.abort) throw fail(400, out.why);
  const lv = await level.award(db, uid, 'bonus', { role, amount: m.xp, maxBonus: 100, now });
  return { xp: lv.gained || 0, coins: m.coins, totalCoins: out.coins };
}

async function buy(db, uid, item, now = Date.now()) {
  const it = ITEMS[item];
  if (!it) throw fail(400, 'Item tidak ditemukan');
  const out = await mutateStats(db, uid, now, (s) => {
    if (s.own[item]) return { abort: true, why: 'Item sudah dimiliki' };
    if (s.coins < it.price) return { abort: true, why: 'Coins tidak cukup' };
    s.coins -= it.price; s.own[item] = 1; s.eq[it.slot] = item;
    return { coins: s.coins };
  });
  if (out.abort) throw fail(400, out.why);
  return { coins: out.coins, equipped: item };
}

async function equip(db, uid, item, now = Date.now()) {
  const isDefault = Object.values(DEFAULT_ITEM).includes(item);
  const it = ITEMS[item] || (isDefault ? { slot: item.startsWith('snk') ? 'snake' : 'bb' } : null);
  if (!it) throw fail(400, 'Item tidak ditemukan');
  const out = await mutateStats(db, uid, now, (s) => {
    if (!isDefault && !s.own[item]) return { abort: true, why: 'Item belum dimiliki' };
    s.eq[it.slot] = item;
    return { ok: true };
  });
  if (out.abort) throw fail(400, out.why);
  return { equipped: item };
}

// ---- simpan progres ----
async function saveProgress(db, uid, game, data) {
  if (!GAMES[game]) throw fail(400, 'Game tidak valid');
  const str = typeof data === 'string' ? data : JSON.stringify(data);
  if (!str || str.length > SAVE_MAX) throw fail(400, 'Data simpanan terlalu besar');
  JSON.parse(str);
  await db.ref(`gameSave/${uid}/${game}`).set(str);
  return { ok: true };
}
async function loadProgress(db, uid, game) {
  if (!GAMES[game]) throw fail(400, 'Game tidak valid');
  const v = (await db.ref(`gameSave/${uid}/${game}`).once('value')).val();
  return typeof v === 'string' ? v : null;
}
async function clearProgress(db, uid, game) {
  if (!GAMES[game]) throw fail(400, 'Game tidak valid');
  await db.ref(`gameSave/${uid}/${game}`).remove();
}

// ---- papan ----
async function board(db, cat, uid) {
  const key = cat === 'xp' ? '_xp' : cat;
  if (key !== '_xp' && !GAMES[key]) throw fail(400, 'Kategori tidak valid');
  const all = (await db.ref(`gameBoard/${key}`).once('value')).val() || {};
  const rows = Object.keys(all).map((u) => ({ uid: u, name: String(all[u].n || 'User'), score: num(all[u].s), t: num(all[u].t) }))
    .filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.t - b.t);
  const top = rows.slice(0, 20).map((r, i) => ({ rank: i + 1, uid: r.uid, name: r.name, score: r.score, me: r.uid === uid }));
  const idx = rows.findIndex((r) => r.uid === uid);
  return { cat, rows: top, me: idx >= 0 ? { rank: idx + 1, score: rows[idx].score } : null, total: rows.length };
}

async function overview(db, uid, role, now = Date.now()) {
  const [cfg, s, hist, xp, counts] = await Promise.all([
    config(db), getStats(db, uid, now),
    db.ref(`gameHistory/${uid}`).once('value').then((x) => x.val()),
    level.getStats(db, uid, role).catch(() => null),
    db.ref('gameCount').once('value').then((x) => x.val() || {}),
  ]);
  const games = Object.values(cfg).map((c) => ({
    id: c.id, name: c.name, orient: c.orient, idle: c.idle, enabled: c.enabled, xp: c.xp, coins: c.coins,
    best: num((s.byGame[c.id] || {}).best), plays: num((s.byGame[c.id] || {}).p), count: num(counts[c.id]),
    left: Math.max(0, REWARDED_PLAYS - num(s.daily.plays[c.id])),
  }));
  const history = (Array.isArray(hist) ? hist : Object.values(hist || {})).slice(0, HIST_MAX);
  return {
    games, coins: s.coins, played: s.played, wins: s.wins, totalScore: s.totalScore,
    daily: { xp: s.daily.xp, xpCap: DAY_XP_CAP, coins: s.daily.coins, coinCap: DAY_COIN_CAP, login: !!s.daily.login, loginReward: LOGIN_REWARD },
    missions: missionList(s),
    achievements: ACH.map((a) => ({ id: a.id, name: a.name, desc: a.desc, coins: a.coins, done: !!s.ach[a.id] })),
    shop: Object.keys(ITEMS).map((k) => ({ id: k, name: ITEMS[k].name, slot: ITEMS[k].slot, price: ITEMS[k].price, owned: !!s.own[k] })),
    eq: Object.assign({}, DEFAULT_ITEM, s.eq),
    history, level: xp,
  };
}

module.exports = {
  GAMES, ITEMS, MISSIONS, ACH, MIN_SECONDS, DAY_XP_CAP, DAY_COIN_CAP, REWARDED_PLAYS, LOGIN_REWARD, dayOf,
  config, getStats, addCoins, start, submit, claimLogin, claimMission, buy, equip, saveProgress, loadProgress, clearProgress, board, overview,
};
