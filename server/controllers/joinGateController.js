const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');
const jg = require('../services/joinGateService');

const userOf = async (db, req) => {
  const u = (await db.ref(`users/${req.user.uid}`).once('value')).val() || {};
  u.role = req.user.role;
  return u;
};
const out = (res, r) => res.status(r.status).json(r.status === 200 ? { success: true, message: r.message, data: r.data } : { success: false, message: r.message });

// Status untuk halaman Generator (user)
async function status(req, res) {
  const db = getDb();
  const st = await jg.evaluate(db, req.user.uid, await userOf(db, req), { force: req.query.force === '1' });
  return res.json({ success: true, data: st });
}
async function check(req, res) {
  const db = getDb();
  const user = await userOf(db, req);
  if (!user.joinPhone && user.role !== 'owner') return res.status(400).json({ success: false, message: 'Verifikasi nomor WhatsApp dulu' });
  const st = await jg.evaluate(db, req.user.uid, user, { force: true });
  return res.json({ success: true, data: st });
}
async function claim(req, res) {
  const db = getDb();
  return out(res, await jg.startClaim(db, req.user.uid, await userOf(db, req)));
}

// Owner
async function adminGet(req, res) {
  return res.json({ success: true, data: { items: await jg.readItems(getDb()), max: jg.MAX_ITEMS, botConfigured: jg.configured(), botNumber: await jg.readBotNumber(getDb()), enabled: await jg.readEnabled(getDb()) } });
}
async function adminPut(req, res) {
  const db = getDb();
  let items;
  try { items = jg.cleanItems(req.body && req.body.items, await jg.readItems(db)); }
  catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message }); }
  let botNumber;
  try { if (req.body && req.body.botNumber !== undefined) botNumber = await jg.writeBotNumber(db, req.body.botNumber); } catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message }); }
  if (req.body && req.body.enabled !== undefined) await jg.writeEnabled(db, req.body.enabled);
  await jg.writeItems(db, items);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'join_gate', summary: `Wajib join ${await jg.readEnabled(db) ? 'aktif' : 'NONAKTIF'}: ${items.length} item (${items.filter((i) => i.required).length} wajib)` }).catch(() => {});
  return res.json({ success: true, data: { items, botNumber: botNumber === undefined ? await jg.readBotNumber(db) : botNumber, enabled: await jg.readEnabled(db) } });
}

module.exports = { status, check, claim, adminGet, adminPut };
