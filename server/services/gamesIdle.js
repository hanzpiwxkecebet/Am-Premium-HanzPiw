// Game idle (Mining Tycoon, Idle Factory): server yang menghitung produksi, pemain hanya membeli/menukar.
//   gameIdle/{uid}/{game} { res, total, t, items:{id:n}, mult, boostUntil, boostAt, day, ic, ix }
const gs = require('./gamesService');
const level = require('./levelService');

const OFFLINE_CAP = 8 * 3600 * 1000;
const GROWTH = 1.15, MAX_COUNT = 500;
const PER_COIN = 200;           // 200 produksi = 1 Coin
const MIN_CASH = 200;
const XP_CASHOUTS = 4;          // cashout berhadiah XP per hari
const BOOST_MS = 60 * 1000, BOOST_CD = 3600 * 1000;
const TAP_MAX = 30, TAP_RATE = 8;   // ketukan manual: maks 8/detik (tabungan 30)
const tapGain = (cfg, s) => 1 + baseRate(cfg, s) * 0.05;
const EFF_MAX = 10, EFF_BASE = 500, EFF_GROW = 3, EFF_MULT = 1.25;

const IDLE = {
  miner: { name: 'Mining Tycoon', res: 'Bijih', special: 'boost', items: [
    { id: 'm1', name: 'Penambang', base: 15, rate: 0.5 }, { id: 'm2', name: 'Bor Listrik', base: 150, rate: 4 },
    { id: 'm3', name: 'Ekskavator', base: 1500, rate: 30 }, { id: 'm4', name: 'Laser Tambang', base: 15000, rate: 250 } ] },
  factory: { name: 'Idle Factory', res: 'Produk', special: 'eff', items: [
    { id: 'f1', name: 'Ban Berjalan', base: 12, rate: 0.4 }, { id: 'f2', name: 'Perakit', base: 120, rate: 3.5 },
    { id: 'f3', name: 'Robot Pabrik', base: 1300, rate: 28 }, { id: 'f4', name: 'Reaktor Produksi', base: 14000, rate: 230 } ] },
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const cost = (it, n) => Math.floor(it.base * Math.pow(GROWTH, n));
const effCost = (lv) => EFF_BASE * Math.pow(EFF_GROW, lv);

function norm(raw, now) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return { res: Math.max(0, num(s.res)), total: Math.max(0, num(s.total)), t: num(s.t, now), items: s.items || {}, mult: num(s.mult), boostUntil: num(s.boostUntil), boostAt: num(s.boostAt), day: s.day || '', ic: num(s.ic), ix: num(s.ix), tapBank: s.tapBank == null ? TAP_MAX : num(s.tapBank), tapAt: num(s.tapAt, now) };
}
function baseRate(cfg, s) {
  let r = 0; cfg.items.forEach((it) => { r += num(s.items[it.id]) * it.rate; });
  return r * Math.pow(EFF_MULT, s.mult);
}
// Hitung produksi sejak s.t (maks 8 jam). Boost menggandakan selama masih aktif.
function accrue(cfg, s, now) {
  const dt = Math.max(0, Math.min(now - s.t, OFFLINE_CAP));
  const over = Math.max(0, Math.min(Math.min(now, s.boostUntil) - s.t, dt));
  const gain = baseRate(cfg, s) * (dt + over) / 1000;
  s.res += gain; s.total += gain; s.t = now;
}
function view(cfg, s, now, ccfg) {
  const boosting = s.boostUntil > now;
  const day = gs.dayOf(now);
  const ic = s.day === day ? s.ic : 0, ix = s.day === day ? s.ix : 0;
  return {
    name: cfg.name, resName: cfg.res, res: s.res, total: s.total, now,
    rate: baseRate(cfg, s) * (boosting ? 2 : 1),
    items: cfg.items.map((it) => ({ id: it.id, name: it.name, rate: it.rate, count: num(s.items[it.id]), cost: cost(it, num(s.items[it.id])) })),
    eff: cfg.special === 'eff' ? { lv: s.mult, max: EFF_MAX, cost: s.mult >= EFF_MAX ? null : effCost(s.mult), mult: Math.pow(EFF_MULT, s.mult) } : null,
    boost: cfg.special === 'boost' ? { until: s.boostUntil, readyAt: s.boostAt + BOOST_CD, ready: now >= s.boostAt + BOOST_CD, ms: BOOST_MS } : null,
    tap: { gain: tapGain(cfg, s), max: TAP_MAX },
    cash: { per: PER_COIN, min: MIN_CASH, coinsLeft: Math.max(0, ccfg.coins - ic), xpLeft: Math.max(0, XP_CASHOUTS - ix) },
  };
}
async function mutate(db, uid, game, now, fn) {
  const cfg = IDLE[game];
  if (!cfg) throw fail(400, 'Game tidak ditemukan');
  const conf = (await gs.config(db))[game];
  if (!conf.enabled) throw fail(403, 'Game sedang dinonaktifkan');
  let out = null, abort = false;
  const path = `gameIdle/${uid}/${game}`;
  const first = (await db.ref(path).once('value')).val();
  const r = await db.ref(path).transaction((cur) => {
    if (cur == null) cur = first;
    const s = norm(cur, now);
    if (cur == null) s.t = now;
    accrue(cfg, s, now);
    out = fn(s, cfg, conf);
    if (out && out.abort) { abort = true; return undefined; }
    return s;
  });
  if (abort) throw fail(400, out.why);
  if (!r.committed) throw fail(409, 'Coba lagi sebentar');
  const st = out.state;
  await db.ref(`gameBoard/${game}/${uid}/s`).set(Math.floor(st.total)).catch(() => {});
  return { st, conf, extra: out.extra };
}
const finish = (cfg, s, now, conf, extra) => ({ state: view(cfg, s, now, conf), extra });

async function get(db, uid, game, now = Date.now(), name = 'User') {
  const r = await mutate(db, uid, game, now, (s, cfg, conf) => finish(cfg, s, now, conf));
  await db.ref(`gameBoard/${game}/${uid}/n`).set(String(name).substring(0, 30)).catch(() => {});
  return r.st;
}
async function upgrade(db, uid, game, item, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, cfg, conf) => {
    if (item === 'eff') {
      if (cfg.special !== 'eff' || s.mult >= EFF_MAX) return { abort: true, why: 'Tidak bisa ditingkatkan' };
      const c = effCost(s.mult); if (s.res < c) return { abort: true, why: 'Produksi belum cukup' };
      s.res -= c; s.mult++;
    } else {
      const it = cfg.items.find((x) => x.id === item); if (!it) return { abort: true, why: 'Item tidak ditemukan' };
      const n = num(s.items[it.id]); if (n >= MAX_COUNT) return { abort: true, why: 'Sudah maksimal' };
      const c = cost(it, n); if (s.res < c) return { abort: true, why: 'Produksi belum cukup' };
      s.res -= c; s.items[it.id] = n + 1;
    }
    return finish(cfg, s, now, conf);
  })).st;
}
async function tap(db, uid, game, n, now = Date.now()) {
  n = Math.max(0, Math.min(TAP_MAX, Math.floor(num(n))));
  if (!n) throw fail(400, 'Data tidak valid');
  return (await mutate(db, uid, game, now, (s, cfg, conf) => {
    const bank = Math.min(TAP_MAX, s.tapBank + Math.max(0, now - s.tapAt) / 1000 * TAP_RATE);
    const used = Math.min(n, Math.floor(bank));
    s.tapBank = bank - used; s.tapAt = now;
    const g = used * tapGain(cfg, s); s.res += g; s.total += g;
    return finish(cfg, s, now, conf);
  })).st;
}
async function boost(db, uid, game, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, cfg, conf) => {
    if (cfg.special !== 'boost') return { abort: true, why: 'Tidak tersedia' };
    if (now < s.boostAt + BOOST_CD) return { abort: true, why: 'Boost belum siap' };
    s.boostAt = now; s.boostUntil = now + BOOST_MS;
    return finish(cfg, s, now, conf);
  })).st;
}
async function cashout(db, uid, role, game, now = Date.now()) {
  const day = gs.dayOf(now); let paid = 0, gotXp = false;
  const r = await mutate(db, uid, game, now, (s, cfg, conf) => {
    if (s.day !== day) { s.day = day; s.ic = 0; s.ix = 0; }
    const left = Math.max(0, conf.coins - s.ic);
    if (s.res < MIN_CASH) return { abort: true, why: 'Produksi belum cukup untuk ditukar' };
    if (!left) return { abort: true, why: 'Batas tukar Coins hari ini tercapai' };
    paid = Math.min(left, Math.floor(s.res / PER_COIN));
    s.res -= paid * PER_COIN; s.ic += paid;
    gotXp = conf.xp > 0 && s.ix < XP_CASHOUTS; if (gotXp) s.ix++;
    return finish(cfg, s, now, conf, { coins: paid });
  });
  await gs.addCoins(db, uid, paid, now);
  let xp = 0;
  if (gotXp) { const lv = await level.award(db, uid, 'bonus', { role, amount: r.conf.xp, maxBonus: 100, now }); xp = lv.gained || 0; }
  return Object.assign({}, r.st, { paid: { coins: paid, xp } });
}
module.exports = { tap, IDLE, OFFLINE_CAP, PER_COIN, MIN_CASH, get, upgrade, boost, cashout, accrue, baseRate, cost };
