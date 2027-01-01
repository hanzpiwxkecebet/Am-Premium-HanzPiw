const { getDb } = require('../config/firebase');
const svc = require('../services/channelService');
const { logAction } = require('../services/auditService');

const wrap = (fn) => async (req, res) => {
  try { return res.json({ success: true, data: await fn(req, getDb()) }); }
  catch (e) {
    if (e && e.status) return res.status(e.status).json({ success: false, message: e.message });
    console.error('[channel]', e && e.message);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan' });
  }
};
const today = wrap((req, db) => svc.status(db, req.user.uid));
const claim = wrap((req, db) => svc.claim(db, req.user.uid, req.user.role, (req.body || {}).code));
const adminGet = wrap((req, db) => svc.adminGet(db));
const adminPut = wrap(async (req, db) => {
  const r = await svc.adminPut(db, req.body);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'update_channel_code', summary: (req.body && req.body.clear) ? 'Kode saluran dinonaktifkan' : 'Kode saluran diperbarui' }).catch(() => {});
  return r;
});
module.exports = { today, claim, adminGet, adminPut };
