// Level & XP, frame/tema profil, papan peringkat mingguan.
// Data (hanya server yang menulis):
//   userXp/{uid}          { xp, lv, day, dc, dg, dv, ct, frame, theme }
//   weeklyXp/{senin}/{uid} jumlah XP minggu itu (minggu berganti Senin 00:00 WIB)
// Owner selalu Level MAX (100). Owner bisa mengatur level user lain (setLevel).
const { isPerk, isPremium, XP_MULT } = require('./perks');
const LEVEL_MAX = 100;
const WIB_MS = 7 * 3600 * 1000;
const XP = { chat: 2, gen: 15, visit: 10 };
const DAY_CAP = { chat: 100, gen: 150, visit: 10 };   // batas XP per hari per sumber (bonus event tidak dibatasi)
const CHAT_CD_MS = 30 * 1000;
const MAX_BONUS = 500;

const FRAMES = [
  { id: 'none', name: 'Tanpa frame', lv: 1 },
  { id: 'neon', name: 'Neon Biru', lv: 3 },
  { id: 'mint', name: 'Mint Segar', lv: 8 },
  { id: 'rose', name: 'Mawar', lv: 12 },
  { id: 'ice', name: 'Kristal Es', lv: 18 },
  { id: 'gold', name: 'Emas', lv: 25 },
  { id: 'rainbow', name: 'Pelangi', lv: 35 },
  { id: 'galaxy', name: 'Galaksi', lv: 50 },
  { id: 'fire', name: 'Api Abadi', lv: LEVEL_MAX },
  { id: 'vip', name: 'Premium Aurora', lv: 1, premium: true },
  { id: 'vipgold', name: 'Premium Mahkota', lv: 1, premium: true },
  { id: 'raja', name: 'Mahkota Raja', lv: 1, champ: 1 },       // khusus Juara 1 minggu berjalan
  { id: 'pangeran', name: 'Bingkai Pangeran', lv: 1, champ: 2 },
  { id: 'ksatria', name: 'Bingkai Ksatria', lv: 1, champ: 3 },
];
const THEMES = [
  { id: 'default', name: 'Standar', lv: 1 },
  { id: 'ocean', name: 'Samudra', lv: 5 },
  { id: 'sunset', name: 'Senja', lv: 10 },
  { id: 'forest', name: 'Hutan', lv: 15 },
  { id: 'sakura', name: 'Sakura', lv: 22 },
  { id: 'aurora', name: 'Aurora', lv: 35 },
  { id: 'midnight', name: 'Tengah Malam', lv: 50 },
  { id: 'inferno', name: 'Inferno', lv: LEVEL_MAX },
];
const frameById = (id) => FRAMES.find((f) => f.id === id);
const themeById = (id) => THEMES.find((t) => t.id === id);

const xpFor = (lv) => 25 * (lv - 1) * (lv - 1);                       // XP minimum untuk mencapai level lv
const levelOfXp = (xp) => Math.max(1, Math.min(LEVEL_MAX, Math.floor(Math.sqrt(Math.max(0, Number(xp) || 0) / 25)) + 1));

function progress(xp) {
  xp = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelOfXp(xp);
  if (level >= LEVEL_MAX) return { level, xp, cur: xp - xpFor(level), need: 0, pct: 100, max: true };
  const cur = xp - xpFor(level), need = xpFor(level + 1) - xpFor(level);
  return { level, xp, cur, need, pct: Math.min(100, Math.floor((cur / need) * 100)), max: false };
}

const wibDate = (now) => new Date(now + WIB_MS);
const dayKey = (now = Date.now()) => wibDate(now).toISOString().slice(0, 10);
function weekInfo(now = Date.now()) {
  const d = wibDate(now);
  const dow = (d.getUTCDay() + 6) % 7;                                  // Senin = 0
  const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow);
  return { key: new Date(mon).toISOString().slice(0, 10), endsAt: mon + 7 * 864e5 - WIB_MS, prevKey: new Date(mon - 7 * 864e5).toISOString().slice(0, 10) };
}

// Level efektif: owner selalu MAX
const effectiveLevel = (role, xp) => (role === 'owner' ? LEVEL_MAX : levelOfXp(xp));

// Pilihan frame/tema yang masih sah dengan level sekarang (level bisa diturunkan owner)
function validCosmetics(level, rec, perk, champ) {
  const f = frameById(rec && rec.frame), t = themeById(rec && rec.theme);
  return { frame: f && f.lv <= level && (!f.premium || perk) && (!f.champ || f.champ === champ) ? f.id : 'none', theme: t && t.lv <= level ? t.id : 'default' };
}


// ─── Juara mingguan (system/champions/current): peringkat 1-4 minggu berjalan ───
let champCache = { t: 0, v: null };
const CHAMP_TTL = 60 * 1000;
async function champions(db) {
  if (champCache.v !== undefined && Date.now() - champCache.t < CHAMP_TTL && champCache.t) return champCache.v;
  let v = null;
  try { v = (await db.ref('system/champions/current').once('value')).val(); } catch (e) { v = null; }
  if (v && Number(v.until) < Date.now()) v = Object.assign({}, v, { expired: true });
  champCache = { t: Date.now(), v };
  return v;
}
const forgetChampions = () => { champCache = { t: 0, v: null }; };
// 1..4 kalau uid termasuk juara minggu ini, selain itu 0
async function championRank(db, uid) {
  const c = await champions(db);
  if (!c || c.expired || !Array.isArray(c.ranks)) return 0;
  const r = c.ranks.find((x) => x && x.uid === uid);
  return r ? Number(r.rank) || 0 : 0;
}
const champFrame = (ch) => ({ 1: 'raja', 2: 'pangeran', 3: 'ksatria' }[ch] || null);
// Gelar permanen dari jumlah kemenangan juara 1: 3 Veteran, 5 Master, 10 Legenda
const WIN_TITLES = [[10, 'Legenda'], [5, 'Master'], [3, 'Veteran']];
const winTier = (n) => { n = Number(n) || 0; const t = WIN_TITLES.find((x) => n >= x[0]); return t ? t[0] : 0; };
// Jam Emas: Minggu 21.00-24.00 WIB, XP x1.5
const GOLDEN_BOOST = 1.5;
function goldenHour(now = Date.now()) {
  const d = wibDate(now);
  return d.getUTCDay() === 0 && d.getUTCHours() >= 21;
}
function goldenInfo(now = Date.now()) {
  const w = weekInfo(now);
  const active = goldenHour(now);
  const startsAt = w.endsAt - 3 * 3600 * 1000;
  return { active, startsAt, endsAt: w.endsAt, boost: GOLDEN_BOOST };
}

// ─── Cache kecil supaya pesan chat tidak menambah banyak pembacaan DB ───
const stampCache = new Map();
const STAMP_TTL = 30 * 1000;
const forget = (uid) => stampCache.delete(uid);

// {lv, fr} yang dicap ke setiap pesan chat
async function chatStamp(db, uid, role) {
  const hit = stampCache.get(uid);
  if (hit && Date.now() - hit.t < STAMP_TTL && hit.role === role) return hit.v;
  let rec = null;
  try { rec = (await db.ref(`userXp/${uid}`).once('value')).val(); } catch (e) { rec = null; }
  const lv = effectiveLevel(role, rec && rec.xp);
  const ch = await championRank(db, uid);
  const c = validCosmetics(lv, rec, isPerk(role), ch);
  const v = { lv, fr: c.frame };
  if (ch) v.ch = ch;
  const nowT = Date.now();
  if (rec && rec.titleText && Number(rec.titleUntil) > nowT) v.tt = String(rec.titleText).slice(0, 20);
  if (rec && Number(rec.glowUntil) > nowT) v.gw = 1;
  if (stampCache.size > 800) stampCache.clear();
  stampCache.set(uid, { t: Date.now(), role, v });
  return v;
}

// Tambah XP. kind: 'chat' | 'gen' | 'visit' | 'bonus' (amount). Mengembalikan { gained, xp, level, leveled }.
async function award(db, uid, kind, opts = {}) {
  const now = opts.now || Date.now(), day = dayKey(now);
  let gained = 0, before = 0, after = 0;
  const bonus = kind === 'bonus' ? Math.max(0, Math.min(opts.maxBonus || MAX_BONUS, Math.floor(Number(opts.amount) || 0))) : 0;
  if (kind === 'bonus' && !bonus) return { gained: 0 };
  if (kind !== 'bonus' && !XP[kind]) return { gained: 0 };
  const mult = isPremium(opts.role) ? XP_MULT : 1;   // Premium: XP x2 (batas harian ikut x2)
  const r = await db.ref(`userXp/${uid}`).transaction((cur) => {
    gained = 0;
    const s = cur && typeof cur === 'object' ? Object.assign({}, cur) : {};
    if (s.day !== day) { s.day = day; s.dc = 0; s.dg = 0; s.dv = 0; }
    before = Math.max(0, Number(s.xp) || 0);
    let add = 0;
    if (kind === 'chat') {
      if (now - (Number(s.ct) || 0) < CHAT_CD_MS) return undefined;
      add = Math.min(XP.chat * mult, DAY_CAP.chat * mult - (s.dc || 0));
      if (add <= 0) return undefined;
      s.dc = (s.dc || 0) + add; s.ct = now;
    } else if (kind === 'gen') {
      add = Math.min(XP.gen * mult, DAY_CAP.gen * mult - (s.dg || 0));
      if (add <= 0) return undefined;
      s.dg = (s.dg || 0) + add;
    } else if (kind === 'visit') {
      add = Math.min(XP.visit * mult, DAY_CAP.visit * mult - (s.dv || 0));
      if (add <= 0) return undefined;
      s.dv = (s.dv || 0) + add;
    } else add = bonus;
    if (kind !== 'bonus' && Number(s.boostUntil) > now) add *= 2;   // Booster XP dari kode redeem
    if (kind !== 'bonus' && goldenHour(now)) add = Math.round(add * GOLDEN_BOOST);   // Jam Emas
    s.xp = before + add; s.lv = levelOfXp(s.xp);
    gained = add; after = s.xp;
    return s;
  });
  if (!r.committed || gained <= 0) return { gained: 0 };
  forget(uid);
  // Owner hanya masuk peringkat mingguan kalau memilih ikut event (users/{uid}/joinEvent)
  const inBoard = opts.role !== 'owner' || (await db.ref(`users/${uid}/joinEvent`).once('value').then((x) => x.val() === true).catch(() => false));
  if (inBoard) {
    const wk = weekInfo(now).key;
    await db.ref(`weeklyXp/${wk}/${uid}`).transaction((n) => (Number(n) || 0) + gained).catch(() => {});
    if (isPremium(opts.role)) await db.ref(`weeklyXpP/${wk}/${uid}`).transaction((n) => (Number(n) || 0) + gained).catch(() => {});
    const wxp = await db.ref(`weeklyXp/${wk}/${uid}`).once('value').then((x) => Number(x.val()) || 0).catch(() => 0);
    notifyOvertaken(db, uid, wk, wxp, gained).catch(() => {});
  }
  return { gained, xp: after, level: levelOfXp(after), leveled: levelOfXp(after) > levelOfXp(before) };
}

// Owner menambah XP ke user mana pun (juga dihitung ke XP mingguan, kecuali owner yang tidak ikut event)
const OWNER_XP_MAX = 1000000;
async function addXp(db, uid, role, amount) {
  amount = Math.floor(Number(amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > OWNER_XP_MAX) throw Object.assign(new Error(`Jumlah XP harus 1–${OWNER_XP_MAX.toLocaleString('id-ID')}`), { status: 400 });
  return award(db, uid, 'bonus', { role, amount, maxBonus: OWNER_XP_MAX });
}

// Owner mengurangi XP user (total & mingguan, minimal 0). Level mengikuti XP.
async function subXp(db, uid, role, amount) {
  amount = Math.floor(Number(amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > OWNER_XP_MAX) throw Object.assign(new Error(`Jumlah XP harus 1–${OWNER_XP_MAX.toLocaleString('id-ID')}`), { status: 400 });
  let removed = 0, after = 0;
  const first = (await db.ref(`userXp/${uid}`).once('value')).val();
  const r = await db.ref(`userXp/${uid}`).transaction((cur) => {
    if (cur === null || cur === undefined) return first === null || first === undefined ? undefined : first;   // tebakan awal kosong
    const s = cur && typeof cur === 'object' ? Object.assign({}, cur) : null;
    if (!s || !(Number(s.xp) > 0)) { removed = 0; return undefined; }
    const before = Math.max(0, Number(s.xp) || 0);
    after = Math.max(0, before - amount); removed = before - after;
    s.xp = after; s.lv = levelOfXp(after);
    return s;
  });
  if (!r.committed || removed <= 0) return { removed: 0, xp: 0, level: 1 };
  forget(uid);
  const wk = weekInfo().key;
  const dec = (n) => { const v = (Number(n) || 0) - amount; return v > 0 ? v : null; };
  await db.ref(`weeklyXp/${wk}/${uid}`).transaction(dec).catch(() => {});
  if (isPremium(role)) await db.ref(`weeklyXpP/${wk}/${uid}`).transaction(dec).catch(() => {});
  lbCache = { t: 0, key: '', rows: [] };
  return { removed, xp: after, level: levelOfXp(after) };
}

// Owner menetapkan level user (XP diset ke batas bawah level itu)
async function setLevel(db, uid, level) {
  level = Math.floor(Number(level));
  if (!Number.isFinite(level) || level < 1 || level > LEVEL_MAX) throw Object.assign(new Error(`Level harus 1–${LEVEL_MAX}`), { status: 400 });
  const xp = xpFor(level);
  await db.ref(`userXp/${uid}`).transaction((cur) => {
    const s = cur && typeof cur === 'object' ? Object.assign({}, cur) : {};
    s.xp = xp; s.lv = level;
    return s;
  });
  forget(uid);
  return { xp, level };
}

async function getStats(db, uid, role) {
  const rec = (await db.ref(`userXp/${uid}`).once('value')).val() || {};
  const xp = Math.max(0, Number(rec.xp) || 0);
  const p = progress(xp);
  const level = effectiveLevel(role, xp);
  if (role === 'owner') { p.level = LEVEL_MAX; p.max = true; p.pct = 100; p.need = 0; p.cur = 0; }
  const champ = await championRank(db, uid);
  const c = validCosmetics(level, rec, isPerk(role), champ);
  return Object.assign(p, { champ, wins: Number((await db.ref(`users/${uid}/cw`).once('value')).val()) || 0, perk: isPerk(role), level, frame: c.frame, theme: c.theme, today: { chat: rec.day === dayKey() ? rec.dc || 0 : 0, gen: rec.day === dayKey() ? rec.dg || 0 : 0, visit: rec.day === dayKey() ? rec.dv || 0 : 0 }, caps: isPremium(role) ? { chat: DAY_CAP.chat * XP_MULT, gen: DAY_CAP.gen * XP_MULT, visit: DAY_CAP.visit * XP_MULT } : DAY_CAP, mult: isPremium(role) ? XP_MULT : 1 });
}

async function setCosmetics(db, uid, role, input) {
  const rec = (await db.ref(`userXp/${uid}`).once('value')).val() || {};
  const level = effectiveLevel(role, rec.xp);
  const upd = {};
  if (input && input.frame !== undefined) {
    const f = frameById(String(input.frame));
    if (!f) throw Object.assign(new Error('Frame tidak dikenal'), { status: 400 });
    if (f.champ && (await championRank(db, uid)) !== f.champ) throw Object.assign(new Error('Frame ini khusus juara minggu ini'), { status: 403 });
    if (f.premium && !isPerk(role)) throw Object.assign(new Error('Frame ini khusus Premium'), { status: 403 });
    if (f.lv > level) throw Object.assign(new Error(`Frame ini terbuka di Level ${f.lv}`), { status: 403 });
    upd.frame = f.id;
  }
  if (input && input.theme !== undefined) {
    const t = themeById(String(input.theme));
    if (!t) throw Object.assign(new Error('Tema tidak dikenal'), { status: 400 });
    if (t.lv > level) throw Object.assign(new Error(`Tema ini terbuka di Level ${t.lv}`), { status: 403 });
    upd.theme = t.id;
  }
  if (!Object.keys(upd).length) throw Object.assign(new Error('Tidak ada yang diubah'), { status: 400 });
  await db.ref(`userXp/${uid}`).transaction((cur) => Object.assign(cur && typeof cur === 'object' ? cur : {}, upd));
  forget(uid);
  return validCosmetics(level, Object.assign({}, rec, upd), isPerk(role), await championRank(db, uid));
}

// ─── Papan peringkat mingguan ───
let lbCache = { t: 0, key: '', rows: [] };
const LB_TTL = 30 * 1000;
const LB_MAX = 5000;

// Owner ikut / keluar event peringkat mingguan. Keluar = XP minggu ini dihapus dari papan.
async function setEventJoin(db, uid, join) {
  const wk = weekInfo().key;
  if (join) await db.ref(`users/${uid}/joinEvent`).set(true);
  else {
    await db.ref('/').update({ [`users/${uid}/joinEvent`]: null, [`weeklyXp/${wk}/${uid}`]: null, [`weeklyXpP/${wk}/${uid}`]: null });
  }
  lbCache = { t: 0, key: '', rows: [] };
  return !!join;
}
const isEventJoined = async (db, uid) => (await db.ref(`users/${uid}/joinEvent`).once('value')).val() === true;

async function rankedWeek(db, key) {
  const raw = (await db.ref(`weeklyXp/${key}`).once('value')).val() || {};
  return Object.keys(raw).map((uid) => ({ uid, xp: Number(raw[uid]) || 0 })).filter((r) => r.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1)).slice(0, LB_MAX);
}
// ─── Notifikasi "kamu disalip": hanya untuk peringkat 10 besar, dibatasi agar hemat baca DB ───
const overCache = { t: 0, wk: '', rows: [] };
const overCool = new Map();
async function notifyOvertaken(db, uid, wk, newXp, gained) {
  if (newXp < 50 || gained <= 0) return;
  const now = Date.now();
  if (overCache.wk !== wk || now - overCache.t > 60 * 1000) {
    overCache.rows = (await rankedWeek(db, wk)).slice(0, 10); overCache.t = now; overCache.wk = wk;
  }
  const before = newXp - gained;
  const passed = overCache.rows.filter((r) => r.uid !== uid && r.xp >= before && r.xp < newXp);
  if (!passed.length) return;
  const me = (await db.ref(`users/${uid}`).once('value')).val() || {};
  const push = require('./pushService');
  for (const t of passed) {
    if (now - (overCool.get(t.uid) || 0) < 30 * 60 * 1000) continue;
    overCool.set(t.uid, now);
    if (overCool.size > 2000) overCool.clear();
    await push.sendToUser(t.uid, { title: 'Kamu disalip!', body: `@${me.username || 'seseorang'} menyalipmu di papan peringkat. Kejar lagi!`, url: '/leaderboard' }).catch(() => {});
  }
}

async function decorate(db, rows) {
  return Promise.all(rows.map(async (r) => {
    const [u, x] = await Promise.all([db.ref(`users/${r.uid}`).once('value').then((s) => s.val() || {}), db.ref(`userXp/${r.uid}`).once('value').then((s) => s.val() || {})]);
    const lv = effectiveLevel(u.role, x.xp);
    const ch = await championRank(db, r.uid);
    const c = validCosmetics(lv, x, isPerk(u.role), ch);
    return { uid: r.uid, xp: r.xp, ch, wt: winTier(u.cw), name: String(u.name || 'User').substring(0, 40), username: String(u.username || '').substring(0, 30), role: u.role || 'user', level: lv, frame: champFrame(ch) || c.frame, theme: c.theme };
  }));
}

async function leaderboard(db, uid, limit = 20) {
  const wk = weekInfo();
  limit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 20)));
  if (!lbCache.rows.length || lbCache.key !== wk.key || Date.now() - lbCache.t > LB_TTL) {
    const rows = await rankedWeek(db, wk.key);
    lbCache = { t: Date.now(), key: wk.key, rows, top: await decorate(db, rows.slice(0, 50)), prev: null };
  }
  const idx = lbCache.rows.findIndex((r) => r.uid === uid);
  if (!lbCache.prev) {
    const prow = (await rankedWeek(db, wk.prevKey)).slice(0, 3);
    lbCache.prev = await decorate(db, prow);
  }
  return {
    week: wk.key, endsAt: wk.endsAt,
    top: lbCache.top.slice(0, limit).map((r, i) => Object.assign({ rank: i + 1 }, r)),
    me: idx >= 0 ? { rank: idx + 1, xp: lbCache.rows[idx].xp } : { rank: null, xp: 0 },
    total: lbCache.rows.length,
    lastWeek: lbCache.prev.map((r, i) => Object.assign({ rank: i + 1 }, r)),
    golden: goldenInfo(),
    gap: idx > 0 ? { xp: Math.max(1, lbCache.rows[idx - 1].xp - lbCache.rows[idx].xp + 1), name: (lbCache.top[idx - 1] || {}).username || null, rank: idx } : null,
  };
}

// ─── Papan peringkat khusus Premium (XP mingguan dari akun Premium) + hadiah juara ───
// Juara 1/2/3 minggu lalu mendapat +3/+2/+1 hari Premium. Dibayar sekali per minggu (klaim atomik), dipicu saat papan dibuka / cron.
const PREMIUM_PRIZE_DAYS = [3, 2, 1];
async function payPremiumWeek(db, key) {
  const claim = await db.ref(`system/premiumBoardPaid/${key}`).transaction((c) => (c ? undefined : Date.now()));
  if (!claim.committed) return null;
  const rows = (await rankedWeekOf(db, 'weeklyXpP', key)).slice(0, PREMIUM_PRIZE_DAYS.length);
  const { extendPremium, isPremiumExpired } = require('./premiumService');
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const uid = rows[i].uid, days = PREMIUM_PRIZE_DAYS[i];
    const u = (await db.ref(`users/${uid}`).once('value')).val();
    if (!u || u.role !== 'premium' || isPremiumExpired(u)) continue;   // hanya yang masih Premium
    await db.ref(`users/${uid}/premiumExpiresAt`).set(extendPremium(u.premiumExpiresAt, days));
    await db.ref(`users/${uid}/boardPrize`).set({ week: key, rank: i + 1, days, at: Date.now() }).catch(() => {});
    out.push({ uid, rank: i + 1, days });
  }
  return out;
}
async function rankedWeekOf(db, node, key) {
  const raw = (await db.ref(`${node}/${key}`).once('value')).val() || {};
  return Object.keys(raw).map((uid) => ({ uid, xp: Number(raw[uid]) || 0 })).filter((r) => r.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1)).slice(0, LB_MAX);
}
async function premiumLeaderboard(db, uid, limit = 20) {
  const wk = weekInfo();
  limit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 20)));
  try { await payPremiumWeek(db, wk.prevKey); } catch (e) { /* hadiah dicoba lagi di panggilan berikut */ }
  const rows = await rankedWeekOf(db, 'weeklyXpP', wk.key);
  const top = await decorate(db, rows.slice(0, limit));
  const idx = rows.findIndex((r) => r.uid === uid);
  return {
    week: wk.key, endsAt: wk.endsAt, prizes: PREMIUM_PRIZE_DAYS,
    top: top.map((r, i) => Object.assign({ rank: i + 1 }, r)),
    me: idx >= 0 ? { rank: idx + 1, xp: rows[idx].xp } : { rank: null, xp: 0 },
    total: rows.length,
  };
}
const _resetCache = () => { lbCache = { t: 0, key: '', rows: [] }; stampCache.clear(); };

module.exports = {
  LEVEL_MAX, XP, DAY_CAP, FRAMES, THEMES, frameById, themeById, xpFor, levelOfXp, progress, dayKey, weekInfo, effectiveLevel, validCosmetics,
  chatStamp, award, addXp, subXp, OWNER_XP_MAX, setLevel, champFrame, champions, championRank, forgetChampions, winTier, goldenHour, goldenInfo, rankedWeek, getStats, setCosmetics, setEventJoin, isEventJoined, leaderboard, premiumLeaderboard, payPremiumWeek, PREMIUM_PRIZE_DAYS, forget, _resetCache,
};
