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
    if (!alive) { s.n = 0; }                       // putus: mulai dari awal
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

module.exports = { TIERS, REWARDS, dayOf, tierOf, reachedTiers, rewardFor, aliveCount, touch, pay, payAll };
