// Level & XP, frame/tema profil, papan peringkat mingguan.
// Data (hanya server yang menulis):
//   userXp/{uid}          { xp, lv, day, dc, dg, dv, ct, frame, theme }
//   weeklyXp/{senin}/{uid} jumlah XP minggu itu (minggu berganti Senin 00:00 WIB)
// Owner selalu Level MAX (100). Owner bisa mengatur level user lain (setLevel).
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
function validCosmetics(level, rec) {
  const f = frameById(rec && rec.frame), t = themeById(rec && rec.theme);
  return { frame: f && f.lv <= level ? f.id : 'none', theme: t && t.lv <= level ? t.id : 'default' };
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
  const c = validCosmetics(lv, rec);
  const v = { lv, fr: c.frame };
  if (stampCache.size > 800) stampCache.clear();
  stampCache.set(uid, { t: Date.now(), role, v });
  return v;
}

// Tambah XP. kind: 'chat' | 'gen' | 'visit' | 'bonus' (amount). Mengembalikan { gained, xp, level, leveled }.
async function award(db, uid, kind, opts = {}) {
  const now = Date.now(), day = dayKey(now);
  let gained = 0, before = 0, after = 0;
  const bonus = kind === 'bonus' ? Math.max(0, Math.min(MAX_BONUS, Math.floor(Number(opts.amount) || 0))) : 0;
  if (kind === 'bonus' && !bonus) return { gained: 0 };
  if (kind !== 'bonus' && !XP[kind]) return { gained: 0 };
  const r = await db.ref(`userXp/${uid}`).transaction((cur) => {
    gained = 0;
    const s = cur && typeof cur === 'object' ? Object.assign({}, cur) : {};
    if (s.day !== day) { s.day = day; s.dc = 0; s.dg = 0; s.dv = 0; }
    before = Math.max(0, Number(s.xp) || 0);
    let add = 0;
    if (kind === 'chat') {
      if (now - (Number(s.ct) || 0) < CHAT_CD_MS) return undefined;
      add = Math.min(XP.chat, DAY_CAP.chat - (s.dc || 0));
      if (add <= 0) return undefined;
      s.dc = (s.dc || 0) + add; s.ct = now;
    } else if (kind === 'gen') {
      add = Math.min(XP.gen, DAY_CAP.gen - (s.dg || 0));
      if (add <= 0) return undefined;
      s.dg = (s.dg || 0) + add;
    } else if (kind === 'visit') {
      add = Math.min(XP.visit, DAY_CAP.visit - (s.dv || 0));
      if (add <= 0) return undefined;
      s.dv = (s.dv || 0) + add;
    } else add = bonus;
    s.xp = before + add; s.lv = levelOfXp(s.xp);
    gained = add; after = s.xp;
    return s;
  });
  if (!r.committed || gained <= 0) return { gained: 0 };
  forget(uid);
  if (opts.role !== 'owner') {
    const wk = weekInfo(now).key;
    await db.ref(`weeklyXp/${wk}/${uid}`).transaction((n) => (Number(n) || 0) + gained).catch(() => {});
  }
  return { gained, xp: after, level: levelOfXp(after), leveled: levelOfXp(after) > levelOfXp(before) };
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
  const c = validCosmetics(level, rec);
  return Object.assign(p, { level, frame: c.frame, theme: c.theme, today: { chat: rec.day === dayKey() ? rec.dc || 0 : 0, gen: rec.day === dayKey() ? rec.dg || 0 : 0, visit: rec.day === dayKey() ? rec.dv || 0 : 0 }, caps: DAY_CAP });
}

async function setCosmetics(db, uid, role, input) {
  const rec = (await db.ref(`userXp/${uid}`).once('value')).val() || {};
  const level = effectiveLevel(role, rec.xp);
  const upd = {};
  if (input && input.frame !== undefined) {
    const f = frameById(String(input.frame));
    if (!f) throw Object.assign(new Error('Frame tidak dikenal'), { status: 400 });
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
  return validCosmetics(level, Object.assign({}, rec, upd));
}

// ─── Papan peringkat mingguan ───
let lbCache = { t: 0, key: '', rows: [] };
const LB_TTL = 30 * 1000;
const LB_MAX = 5000;

async function rankedWeek(db, key) {
  const raw = (await db.ref(`weeklyXp/${key}`).once('value')).val() || {};
  return Object.keys(raw).map((uid) => ({ uid, xp: Number(raw[uid]) || 0 })).filter((r) => r.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1)).slice(0, LB_MAX);
}
async function decorate(db, rows) {
  return Promise.all(rows.map(async (r) => {
    const [u, x] = await Promise.all([db.ref(`users/${r.uid}`).once('value').then((s) => s.val() || {}), db.ref(`userXp/${r.uid}`).once('value').then((s) => s.val() || {})]);
    const lv = effectiveLevel(u.role, x.xp);
    const c = validCosmetics(lv, x);
    return { uid: r.uid, xp: r.xp, name: String(u.name || 'User').substring(0, 40), username: String(u.username || '').substring(0, 30), role: u.role || 'user', level: lv, frame: c.frame, theme: c.theme };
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
  };
}
const _resetCache = () => { lbCache = { t: 0, key: '', rows: [] }; stampCache.clear(); };

module.exports = {
  LEVEL_MAX, XP, DAY_CAP, FRAMES, THEMES, frameById, themeById, xpFor, levelOfXp, progress, dayKey, weekInfo, effectiveLevel, validCosmetics,
  chatStamp, award, setLevel, getStats, setCosmetics, leaderboard, forget, _resetCache,
};
