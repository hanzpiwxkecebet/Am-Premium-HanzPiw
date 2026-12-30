// Tycoon idle (Mining Tycoon, Idle Factory): stasiun produksi bertingkat, manajer otomatis, boost. Server yang menghitung.
//   gameTycoon/{uid}/{game} { res, total, t, st:{k:{l,m,s}}, boostUntil, boostAt, day, ic, ix }
//   Mining Tycoon: tambahan el/wa = { l, m } (elevator & gudang). Hasil = min(produksi tambang, kapasitas elevator, kapasitas gudang).
//   st[k] = { l: level (0 = terkunci), m: 1 bila ada manajer, s: produksi tersimpan (stasiun tanpa manajer) }
const gs = require('./gamesService');
const level = require('./levelService');

const OFFLINE_CAP = 8 * 3600 * 1000;
const MAX_LEVEL = 500, GROWTH = 1.15, STORE_SEC = 20;
const MILESTONES = [10, 25, 50, 100, 200, 300, 400];   // tiap tercapai: produksi stasiun x2
const PER_COIN = 200, MIN_CASH = 200, XP_CASHOUTS = 4;
const BOOST_MS = 60 * 1000, BOOST_CD = 3600 * 1000;

// base: produksi per level per detik, up: biaya naik level dasar, unlock: biaya buka, hire: biaya manajer
const SHAPE = [
  { base: 1,     up: 8,       unlock: 0,     hire: 60 },
  { base: 9,     up: 90,      unlock: 300,   hire: 800 },
  { base: 75,    up: 1100,    unlock: 4000,  hire: 10000 },
  { base: 600,   up: 14000,   unlock: 55000, hire: 130000 },
  { base: 5000,  up: 180000,  unlock: 7e5,   hire: 1.6e6 },
  { base: 42000, up: 2.4e6,   unlock: 9e6,   hire: 2e7 },
];
const IDLE = {
  miner: { name: 'Mining Tycoon', res: 'Bijih', names: ['Tambang Batu', 'Tambang Tembaga', 'Tambang Besi', 'Tambang Emas', 'Tambang Berlian', 'Tambang Kristal'] },
  factory: { name: 'Idle Factory', res: 'Produk', names: ['Bengkel Kayu', 'Pabrik Logam', 'Pabrik Kaca', 'Pabrik Mesin', 'Pabrik Elektronik', 'Pabrik Roket'] },
};
const unitOf = (d) => 6 * Math.pow(8, d - 1);
const deep = (s) => Math.max(1, Object.keys(s.st).filter((k) => s.st[k].l > 0).length);
const capOf = (s, key) => { const o = s[key]; return (o.m ? 2 : 1) * unitOf(deep(s)) * (key === 'el' ? 1 : 0.85) * o.l * mileMult(o.l); };
const tUp = (s, key) => Math.floor((key === 'el' ? 30 : 25) * Math.pow(8, deep(s) - 1) * Math.pow(GROWTH, s[key].l));
const tHire = (s, key) => Math.floor((key === 'el' ? 300 : 400) * Math.pow(8, deep(s) - 1));
const fail = (status, message) => Object.assign(new Error(message), { status });
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const mileMult = (l) => Math.pow(2, MILESTONES.filter((m) => l >= m).length);
const income = (k, l) => (l > 0 ? SHAPE[k].base * l * mileMult(l) : 0);
const upCost = (k, l) => Math.floor(SHAPE[k].up * Math.pow(GROWTH, l));
const nextMile = (l) => MILESTONES.find((m) => m > l) || null;

function norm(raw, now) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const st = {};
  for (let k = 0; k < SHAPE.length; k++) { const o = (s.st && s.st[k]) || {}; st[k] = { l: Math.min(MAX_LEVEL, Math.max(0, Math.floor(num(o.l)))), m: o.m ? 1 : 0, s: Math.max(0, num(o.s)) }; }
  if (s.st == null || !(s.st[0] && s.st[0].l)) st[0].l = Math.max(1, st[0].l);   // stasiun pertama gratis
  const tp = (o) => ({ l: Math.min(MAX_LEVEL, Math.max(1, Math.floor(num(o && o.l, 1)))), m: o && o.m ? 1 : 0 });
  return { el: tp(s.el), wa: tp(s.wa), res: Math.max(0, num(s.res)), total: Math.max(0, num(s.total)), t: num(s.t, now), st, boostUntil: num(s.boostUntil), boostAt: num(s.boostAt), day: s.day || '', ic: num(s.ic), ix: num(s.ix) };
}
const produce = (s) => { let r = 0; for (let k = 0; k < SHAPE.length; k++) if (s.st[k].m) r += income(k, s.st[k].l); return r; };
// Throughput (per detik): game miner dibatasi elevator & gudang; factory langsung.
const flow = (game, s, mul) => { const P = produce(s) * mul; return game === 'miner' ? Math.min(P, capOf(s, 'el'), capOf(s, 'wa')) : P; };
// Produksi sejak s.t (maks 8 jam); boost menggandakan selama aktif.
function accrue(game, s, now) {
  const dt = Math.max(0, Math.min(now - s.t, OFFLINE_CAP));
  const over = Math.max(0, Math.min(Math.min(now, s.boostUntil) - s.t, dt));
  const f = (dt + over) / 1000;
  const g = (flow(game, s, 1) * dt + (flow(game, s, 2) - flow(game, s, 1)) * over) / 1000;
  s.res += g; s.total += g;
  for (let k = 0; k < SHAPE.length; k++) {
    const o = s.st[k], inc = income(k, o.l); if (!inc || o.m) continue;
    o.s = Math.min(inc * STORE_SEC, o.s + inc * f);
  }
  s.t = now;
}
function view(game, s, now, conf) {
  const cfg = IDLE[game], boosting = s.boostUntil > now, day = gs.dayOf(now);
  const ic = s.day === day ? s.ic : 0, ix = s.day === day ? s.ix : 0;
  const stations = [];
  for (let k = 0; k < SHAPE.length; k++) {
    const o = s.st[k];
    if (o.l === 0 && !(k === 0 || s.st[k - 1].l > 0)) break;   // hanya tampilkan satu stasiun terkunci berikutnya
    stations.push({
      k, name: cfg.names[k], level: o.l, locked: o.l === 0, unlock: SHAPE[k].unlock,
      income: income(k, o.l), manager: !!o.m, hire: SHAPE[k].hire, stored: o.m ? 0 : o.s, cap: income(k, o.l) * STORE_SEC,
      up: o.l >= MAX_LEVEL ? null : upCost(k, o.l), next: nextMile(o.l), maxed: o.l >= MAX_LEVEL,
    });
  }
  return {
    name: cfg.name, resName: cfg.res, res: s.res, total: s.total, now,
    rate: flow(game, s, boosting ? 2 : 1), stations,
    mine: game === 'miner' ? mineView(s, boosting) : null,
    boost: { until: s.boostUntil, readyAt: s.boostAt + BOOST_CD, ms: BOOST_MS },
    cash: { per: PER_COIN, min: MIN_CASH, coinsLeft: Math.max(0, conf.coins - ic), xpLeft: Math.max(0, XP_CASHOUTS - ix) },
  };
}
function mineView(s, boosting) {
  const P = produce(s) * (boosting ? 2 : 1), E = capOf(s, 'el'), W = capOf(s, 'wa');
  const part = (key) => ({ level: s[key].l, cap: capOf(s, key), manager: !!s[key].m, up: s[key].l >= MAX_LEVEL ? null : tUp(s, key), hire: tHire(s, key), next: nextMile(s[key].l), maxed: s[key].l >= MAX_LEVEL });
  const t = Math.min(P, E, W);
  return { P, E, W, limit: P <= 0 ? null : t === E && E < P ? 'el' : t === W && W < P ? 'wa' : null, elev: part('el'), ware: part('wa') };
}
async function mutate(db, uid, game, now, fn) {
  if (!IDLE[game]) throw fail(400, 'Game tidak ditemukan');
  const conf = (await gs.config(db))[game];
  if (!conf.enabled) throw fail(403, 'Game sedang dinonaktifkan');
  let out = null, abort = false;
  const path = `gameTycoon/${uid}/${game}`;
  const first = (await db.ref(path).once('value')).val();
  const r = await db.ref(path).transaction((cur) => {
    if (cur == null) cur = first;
    const s = norm(cur, now);
    if (cur == null) s.t = now;
    accrue(game, s, now);
    out = fn(s, conf);
    if (out && out.abort) { abort = true; return undefined; }
    return s;
  });
  if (abort) throw fail(400, out.why);
  if (!r.committed) throw fail(409, 'Coba lagi sebentar');
  await db.ref(`gameBoard/${game}/${uid}/s`).set(Math.floor(out.total)).catch(() => {});
  return { st: out.state, conf };
}
const done = (game, s, now, conf, extra) => ({ state: view(game, s, now, conf), total: s.total, extra });
const stOf = (s, k) => { if (k === 'e') return s.el; if (k === 'w') return s.wa; k = Math.floor(num(k, -1)); return k >= 0 && k < SHAPE.length ? s.st[k] : null; };

async function get(db, uid, game, now = Date.now(), name = 'User') {
  const r = await mutate(db, uid, game, now, (s, conf) => done(game, s, now, conf));
  await db.ref(`gameBoard/${game}/${uid}/n`).set(String(name).substring(0, 30)).catch(() => {});
  return r.st;
}
async function collect(db, uid, game, k, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, conf) => {
    const o = stOf(s, k); if (!o || !o.l) return { abort: true, why: 'Stasiun tidak tersedia' };
    if (o.m) return { abort: true, why: 'Stasiun ini sudah otomatis' };
    s.res += o.s; s.total += o.s; o.s = 0;
    return done(game, s, now, conf);
  })).st;
}
async function unlock(db, uid, game, k, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, conf) => {
    const o = stOf(s, k); k = Math.floor(Number(k));
    if (!o || o.l > 0) return { abort: true, why: 'Tidak bisa dibuka' };
    if (k > 0 && !s.st[k - 1].l) return { abort: true, why: 'Buka stasiun sebelumnya dulu' };
    if (s.res < SHAPE[k].unlock) return { abort: true, why: 'Produksi belum cukup' };
    s.res -= SHAPE[k].unlock; o.l = 1;
    return done(game, s, now, conf);
  })).st;
}
async function hire(db, uid, game, k, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, conf) => {
    const o = stOf(s, k); const tr = k === 'e' ? 'el' : k === 'w' ? 'wa' : null; if (tr && game !== 'miner') return { abort: true, why: 'Tidak tersedia' };
    if (!tr) k = Math.floor(Number(k));
    if (!o || !o.l) return { abort: true, why: 'Stasiun belum dibuka' };
    if (o.m) return { abort: true, why: 'Manajer sudah ada' };
    const hc = tr ? tHire(s, tr) : SHAPE[k].hire;
    if (s.res < hc) return { abort: true, why: 'Produksi belum cukup' };
    s.res -= hc; o.m = 1; if (o.s) { s.res += o.s; s.total += o.s; o.s = 0; }
    return done(game, s, now, conf);
  })).st;
}
// n: jumlah level (1, 10, 100) atau 'max'
async function upgrade(db, uid, game, k, n, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, conf) => {
    const o = stOf(s, k); const tr = k === 'e' ? 'el' : k === 'w' ? 'wa' : null; if (tr && game !== 'miner') return { abort: true, why: 'Tidak tersedia' };
    if (!tr) k = Math.floor(Number(k));
    if (!o || !o.l) return { abort: true, why: 'Stasiun belum dibuka' };
    const want = n === 'max' ? MAX_LEVEL : Math.max(1, Math.min(100, Math.floor(num(n, 1))));
    let bought = 0;
    while (bought < want && o.l < MAX_LEVEL) { const c = tr ? tUp(s, tr) : upCost(k, o.l); if (s.res < c) break; s.res -= c; o.l++; bought++; }
    if (!bought) return { abort: true, why: o.l >= MAX_LEVEL ? 'Sudah level maksimal' : 'Produksi belum cukup' };
    return done(game, s, now, conf);
  })).st;
}
async function boost(db, uid, game, now = Date.now()) {
  return (await mutate(db, uid, game, now, (s, conf) => {
    if (now < s.boostAt + BOOST_CD) return { abort: true, why: 'Boost belum siap' };
    s.boostAt = now; s.boostUntil = now + BOOST_MS;
    return done(game, s, now, conf);
  })).st;
}
async function cashout(db, uid, role, game, now = Date.now()) {
  const day = gs.dayOf(now); let paid = 0, gotXp = false;
  const r = await mutate(db, uid, game, now, (s, conf) => {
    if (s.day !== day) { s.day = day; s.ic = 0; s.ix = 0; }
    const left = Math.max(0, conf.coins - s.ic);
    if (s.res < MIN_CASH) return { abort: true, why: 'Produksi belum cukup untuk ditukar' };
    if (!left) return { abort: true, why: 'Batas tukar Coins hari ini tercapai' };
    paid = Math.min(left, Math.floor(s.res / PER_COIN));
    s.res -= paid * PER_COIN; s.ic += paid;
    gotXp = conf.xp > 0 && s.ix < XP_CASHOUTS; if (gotXp) s.ix++;
    return done(game, s, now, conf);
  });
  await gs.addCoins(db, uid, paid, now);
  let xp = 0;
  if (gotXp) { const lv = await level.award(db, uid, 'bonus', { role, amount: r.conf.xp, maxBonus: 100, now }); xp = lv.gained || 0; }
  return Object.assign({}, r.st, { paid: { coins: paid, xp } });
}
module.exports = { IDLE, SHAPE, OFFLINE_CAP, PER_COIN, MIN_CASH, MAX_LEVEL, income, upCost, get, collect, unlock, hire, upgrade, boost, cashout };
