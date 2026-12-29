// Streak DM: dua user yang saling berkirim pesan (masing-masing minimal 1 pesan) di hari yang sama
// (WIB) menambah streak percakapan mereka +1. Lewat 1 hari tanpa itu -> streak mulai dari awal.
// Data: dmStreak/{pair} = { n: jumlah hari, last: 'YYYY-MM-DD' hari terakhir selesai, s: {uid: 'YYYY-MM-DD' pesan terakhir},
//                          best, claimed: {tier: true} }
// Hadiah tiap tier dibayar sekali per percakapan, untuk KEDUA user.
const WIB_MS = 7 * 3600 * 1000;
const TIERS = [3, 5, 10, 50, 100, 300, 500, 1000];
// xp: bonus XP, limit: tambah limit harian permanen (seperti redeem), days: hari Premium (tidak mengubah role staff)
const REWARDS = {
  3: { xp: 30 },
  5: { xp: 60, limit: 2 },
  10: { xp: 150, limit: 5 },
  50: { xp: 400, limit: 10, days: 1 },
  100: { xp: 500, limit: 20, days: 3 },
  300: { xp: 500, limit: 30, days: 7 },
  500: { xp: 500, limit: 50, days: 15 },
  1000: { xp: 500, limit: 100, days: 30 },
};
const RECOVER_PER_MONTH = 5;   // jatah pemulihan per user per bulan (WIB)
const RECOVER_WINDOW = 3;      // boleh dipulihkan sampai 3 hari setelah hari yang terlewat
const MIN_RECOVER = 3;         // hanya streak yang sudah menyala (>= 3 hari) yang bisa dipulihkan
const dayOf = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

// Tier yang sedang dipakai untuk tampilan (kelipatan 1000 ke atas tetap tier 1000)
function tierOf(n) { let t = 0; for (const x of TIERS) if (n >= x) t = x; return t; }
// Semua tier yang sudah dicapai pada hitungan n (termasuk kelipatan 1000: 2000, 3000, ...)
function reachedTiers(n) {
  const out = TIERS.filter((t) => t <= n);
  for (let k = 2000; k <= n; k += 1000) out.push(k);
  return out;
}
const rewardFor = (tier) => REWARDS[tier] || REWARDS[1000];
// Hitungan yang masih hidup (belum putus) pada hari `today`
function aliveCount(rec, today) {
  if (!rec || !rec.last) return 0;
  return daysBetween(rec.last, today) <= 1 ? Number(rec.n) || 0 : 0;
}

/** Catat pesan DM dari `from` ke `to`. Mengembalikan { count, tier, done, rewards[] } */
async function touch(db, pair, from, now = Date.now()) {
  const today = dayOf(now);
  let completedNow = false, newTiers = [], count = 0;
  const r = await db.ref(`dmStreak/${pair}`).transaction((cur) => {
    completedNow = false; newTiers = [];
    const s = cur && typeof cur === 'object' ? JSON.parse(JSON.stringify(cur)) : {};
    s.s = s.s || {};
    const alive = s.last && daysBetween(s.last, today) <= 1;
    if (!alive) {                                  // putus: mulai dari awal (hitungan lama disimpan agar bisa dipulihkan)
      if (s.last && (Number(s.n) || 0) >= MIN_RECOVER) s.lost = { n: Number(s.n), last: s.last };
      s.n = 0;
    }
    s.s[from] = today;
    const uids = Object.keys(s.s);
    const both = uids.length >= 2 && uids.every((u) => s.s[u] === today);
    if (both && s.last !== today) {
      s.n = (Number(s.n) || 0) + 1; s.last = today; s.best = Math.max(Number(s.best) || 0, s.n);
      completedNow = true;
      s.claimed = s.claimed || {};
      for (const t of reachedTiers(s.n)) if (!s.claimed[t]) { s.claimed[t] = true; newTiers.push(t); }
    }
    count = Number(s.n) || 0;
    return s;
  });
  if (!r.committed) return { count: 0, tier: 0, done: false, rewards: [] };
  return { count, tier: tierOf(count), done: completedNow, rewards: newTiers, last: (r.snapshot.val() || {}).last || null };
}

/** Bayar hadiah tier ke satu user. */
async function pay(db, uid, tier) {
  const rw = rewardFor(tier);
  const got = {};
  const lv = require('./levelService');
  const { extendPremium, isPremiumExpired } = require('./premiumService');
  const { getDefaultLimit } = require('./limitService');
  if (rw.xp) { try { const x = await lv.award(db, uid, 'bonus', { amount: rw.xp }); if (x.gained) got.xp = x.gained; } catch (e) { /* abaikan */ } }
  if (rw.limit) {
    try {
      const fb = await getDefaultLimit();
      await db.ref(`users/${uid}/dailyLimit`).transaction((v) => (typeof v === 'number' ? v : fb) + rw.limit);
      got.limit = rw.limit;
    } catch (e) { /* abaikan */ }
  }
  if (rw.days) {
    try {
      const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
      if (u.role === 'user' || u.role === 'premium') {
        const cur = u.role === 'premium' && !isPremiumExpired(u) ? u.premiumExpiresAt : 0;
        await db.ref('/').update({ [`users/${uid}/role`]: 'premium', [`users/${uid}/premiumExpiresAt`]: extendPremium(cur, rw.days) });
        got.days = rw.days;
      }
    } catch (e) { /* abaikan */ }
  }
  try { await db.ref(`users/${uid}/streakRewards/${tier}`).set({ at: Date.now(), ...got }); } catch (e) { /* abaikan */ }
  return got;
}

async function payAll(db, uids, tiers) {
  const out = [];
  for (const tier of tiers) {
    const per = {};
    for (const uid of uids) per[uid] = await pay(db, uid, tier);
    out.push({ tier, per });
  }
  try { for (const uid of uids) require('../middleware/auth').invalidateUser(uid); } catch (e) { /* abaikan */ }
  return out;
}

const monthOf = (ms) => dayOf(ms).slice(0, 7);

// Streak yang bisa dipulihkan pada hari `today`: { n, last } atau null
function lostOf(rec, today) {
  if (!rec) return null;
  let l = null;
  if (rec.lost && rec.lost.last) l = { n: Number(rec.lost.n) || 0, last: rec.lost.last };
  else if (rec.last && daysBetween(rec.last, today) > 1 && (Number(rec.n) || 0) >= MIN_RECOVER) l = { n: Number(rec.n), last: rec.last };
  if (!l || l.n < MIN_RECOVER) return null;
  const gap = daysBetween(l.last, today);
  if (gap <= 1 || gap > 1 + RECOVER_WINDOW) return null;
  return l;
}

async function quotaOf(db, uid, now = Date.now()) {
  const used = Number((await db.ref(`users/${uid}/streakRecover/${monthOf(now)}`).once('value')).val()) || 0;
  return { used, left: Math.max(0, RECOVER_PER_MONTH - used), max: RECOVER_PER_MONTH };
}

/** Pulihkan streak DM antara `uid` dan `other`. Memakai 1 jatah bulanan milik `uid`. */
async function recover(db, pair, uid, now = Date.now()) {
  const today = dayOf(now);
  const first = (await db.ref(`dmStreak/${pair}`).once('value')).val();
  const l0 = lostOf(first, today);
  if (!l0) return { ok: false, code: 'none', message: 'Tidak ada streak yang bisa dipulihkan (sudah lewat 3 hari atau belum pernah menyala).' };
  const qref = db.ref(`users/${uid}/streakRecover/${monthOf(now)}`);
  const q = await qref.transaction((v) => ((Number(v) || 0) >= RECOVER_PER_MONTH ? undefined : (Number(v) || 0) + 1));
  if (!q.committed) return { ok: false, code: 'quota', message: `Jatah pemulihan bulan ini habis (${RECOVER_PER_MONTH}x).` };
  let restored = 0, newTiers = [];
  const r = await db.ref(`dmStreak/${pair}`).transaction((cur) => {
    newTiers = []; restored = 0;
    if (cur === null || cur === undefined) return first;   // tebakan awal kosong: biar server membandingkan data asli
    const l = lostOf(cur, today);
    if (!l) return undefined;
    const s = JSON.parse(JSON.stringify(cur));
    const curN = s.lost ? (Number(s.n) || 0) : 0;
    s.n = l.n + curN;
    if (!curN) s.last = dayOf(now - 86400000);        // dianggap hidup; lanjut begitu kalian chat hari ini
    delete s.lost;
    s.best = Math.max(Number(s.best) || 0, s.n);
    s.claimed = s.claimed || {};
    for (const t of reachedTiers(s.n)) if (!s.claimed[t]) { s.claimed[t] = true; newTiers.push(t); }
    restored = s.n;
    return s;
  });
  if (!r.committed) {   // gagal -> kembalikan jatah
    await qref.transaction((v) => Math.max(0, (Number(v) || 0) - 1)).catch(() => {});
    return { ok: false, code: 'none', message: 'Streak tidak bisa dipulihkan.' };
  }
  const uids = Object.keys((r.snapshot.val() || {}).s || {});
  let paid = [];
  if (newTiers.length && uids.length) paid = await payAll(db, uids, newTiers);
  const qq = await quotaOf(db, uid, now);
  return { ok: true, count: restored, tier: tierOf(restored), rewards: paid.map((p) => p.tier), quota: qq };
}

// Papan streak: pasangan DM dengan streak hidup terpanjang
let boardCache = { at: 0, rows: null };
async function board(db, now = Date.now(), limit = 20) {
  if (boardCache.rows && now - boardCache.at < 120000) return boardCache.rows;
  const all = (await db.ref('dmStreak').once('value')).val() || {};
  const today = dayOf(now);
  const rows = Object.keys(all).map((k) => ({ pair: k, rec: all[k] }))
    .map((x) => ({ pair: x.pair, n: aliveCount(x.rec, today), best: Number(x.rec.best) || 0, uids: Object.keys(x.rec.s || {}), todayDone: x.rec.last === today }))
    .filter((x) => x.n >= 1 && x.uids.length === 2)
    .sort((a, b) => b.n - a.n || b.best - a.best).slice(0, limit);
  const names = {};
  for (const u of new Set(rows.flatMap((x) => x.uids))) {
    const v = (await db.ref(`users/${u}`).once('value')).val() || {};
    names[u] = { uid: u, name: String(v.name || v.username || 'User').substring(0, 30), username: String(v.username || '').substring(0, 30) };
  }
  const out = rows.map((x) => ({ n: x.n, best: x.best, tier: tierOf(x.n), todayDone: x.todayDone, users: x.uids.map((u) => names[u]) }));
  boardCache = { at: now, rows: out };
  return out;
}
const resetBoardCache = () => { boardCache = { at: 0, rows: null }; };

module.exports = { RECOVER_PER_MONTH, RECOVER_WINDOW, MIN_RECOVER, lostOf, quotaOf, recover, board, resetBoardCache, monthOf, TIERS, REWARDS, dayOf, tierOf, reachedTiers, rewardFor, aliveCount, touch, pay, payAll };
