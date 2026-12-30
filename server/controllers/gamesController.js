// Games Center: endpoint pemain + admin dasar.
const { getDb } = require('../config/firebase');
const gs = require('../services/gamesService');
const idle = require('../services/gamesIdle');

const wrap = (fn) => async (req, res) => {
  try { return res.json({ success: true, data: await fn(req, getDb()) }); }
  catch (e) {
    if (e && e.status) return res.status(e.status).json({ success: false, message: e.message, code: e.code });
    console.error('[games]', e && e.message);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan' });
  }
};
const b = (req) => req.body || {};

const overview = wrap((req, db) => gs.overview(db, req.user.uid, req.user.role));
const start = wrap((req, db) => gs.start(db, req.user.uid, String(b(req).game || '')));
const submit = wrap((req, db) => gs.submit(db, req.user.uid, req.user.role, req.user.name, b(req)));
const daily = wrap((req, db) => gs.claimLogin(db, req.user.uid, req.user.role));
const claim = wrap((req, db) => gs.claimMission(db, req.user.uid, req.user.role, String(b(req).id || '')));
const buy = wrap((req, db) => gs.buy(db, req.user.uid, String(b(req).item || '')));
const equip = wrap((req, db) => gs.equip(db, req.user.uid, String(b(req).item || '')));
const board = wrap((req, db) => gs.board(db, String(req.query.cat || 'xp'), req.user.uid));
const saveGet = wrap(async (req, db) => ({ save: await gs.loadProgress(db, req.user.uid, String(req.query.g || '')) }));
const savePut = wrap((req, db) => gs.saveProgress(db, req.user.uid, String(b(req).game || ''), b(req).data));
const saveDel = wrap((req, db) => gs.clearProgress(db, req.user.uid, String(req.query.g || '')).then(() => ({ ok: true })));
const myCosmetics = wrap(async (req, db) => { const s = await gs.getStats(db, req.user.uid); return { eq: Object.assign({ snake: 'snk_classic', bb: 'bb_classic' }, s.eq) }; });

const idleGet = wrap((req, db) => idle.get(db, req.user.uid, String(req.query.g || ''), Date.now(), req.user.name));
const idleUp = wrap((req, db) => idle.upgrade(db, req.user.uid, String(b(req).g || ''), b(req).k, b(req).n));
const idleCollect = wrap((req, db) => idle.collect(db, req.user.uid, String(b(req).g || ''), b(req).k));
const idleUnlock = wrap((req, db) => idle.unlock(db, req.user.uid, String(b(req).g || ''), b(req).k));
const idleHire = wrap((req, db) => idle.hire(db, req.user.uid, String(b(req).g || ''), b(req).k));
const idleBoost = wrap((req, db) => idle.boost(db, req.user.uid, String(b(req).g || '')));
const idleCash = wrap((req, db) => idle.cashout(db, req.user.uid, req.user.role, String(b(req).g || '')));

// ---- admin ----
const adminGet = wrap(async (req, db) => {
  const cfg = await gs.config(db);
  const counts = (await db.ref('gameCount').once('value')).val() || {};
  const users = (await db.ref('gameBoard/_xp').once('value')).val() || {};
  const out = {};
  for (const id of Object.keys(cfg)) {
    const rows = (await db.ref(`gameBoard/${id}`).once('value')).val() || {};
    out[id] = Object.assign({}, cfg[id], { plays: Number(counts[id]) || 0, players: Object.keys(rows).length });
  }
  return { games: Object.values(out), players: Object.keys(users).length };
});
const adminPut = wrap(async (req, db) => {
  const id = String(b(req).id || '');
  if (!gs.GAMES[id]) throw Object.assign(new Error('Game tidak ditemukan'), { status: 400 });
  const cur = (await db.ref(`system/games/${id}`).once('value')).val() || {};
  const next = Object.assign({}, cur);
  if (b(req).enabled !== undefined) next.enabled = !!b(req).enabled;
  if (b(req).xp !== undefined) next.xp = Math.max(0, Math.min(50, Math.floor(Number(b(req).xp) || 0)));
  if (b(req).coins !== undefined) next.coins = Math.max(0, Math.min(200, Math.floor(Number(b(req).coins) || 0)));
  await db.ref(`system/games/${id}`).set(next);
  return { ok: true };
});
const adminReset = wrap(async (req, db) => {
  const id = String(b(req).game || '');
  if (b(req).confirm !== 'RESET') throw Object.assign(new Error('Konfirmasi diperlukan'), { status: 400 });
  if (id !== 'all' && id !== '_xp' && !gs.GAMES[id]) throw Object.assign(new Error('Game tidak ditemukan'), { status: 400 });
  if (id === 'all') await db.ref('gameBoard').remove(); else await db.ref(`gameBoard/${id}`).remove();
  return { ok: true };
});

module.exports = { idleCollect, idleUnlock, idleHire, idleGet, idleUp, idleBoost, idleCash, overview, start, submit, daily, claim, buy, equip, board, saveGet, savePut, saveDel, myCosmetics, adminGet, adminPut, adminReset };
