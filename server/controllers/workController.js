const { getDb } = require('../config/firebase');
const work = require('../services/workService');
const { logAction } = require('../services/auditService');

const actorOf = async (req) => {
  const u = (await getDb().ref(`users/${req.user.uid}`).once('value')).val() || {};
  return { uid: req.user.uid, role: req.user.role, name: u.name || u.username || 'Admin' };
};
const fail = (res, r) => res.status(r.code || 400).json({ success: false, message: r.error });

async function get(req, res) {
  return res.json({ success: true, data: await work.board(req.user.uid, req.user.role) });
}

async function putTarget(req, res) {
  const r = await work.setTarget(req.body || {});
  if (r.error) return res.status(400).json({ success: false, message: r.error });
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'work_target', summary: `Target kerja harian: email ${r.target.email}, lagu ${r.target.song}, permintaan ${r.target.request}` });
  return res.json({ success: true, message: 'Target disimpan', data: r.target });
}

async function take(req, res) {
  const r = await work.take(req.params.id, await actorOf(req));
  return r.error ? fail(res, r) : res.json({ success: true, message: 'Permintaan diambil' });
}

async function release(req, res) {
  const r = await work.release(req.params.id, await actorOf(req));
  return r.error ? fail(res, r) : res.json({ success: true, message: 'Permintaan dilepas' });
}

async function done(req, res) {
  const actor = await actorOf(req);
  const r = await work.finish(req.params.id, actor, { disableEmail: !!(req.body && req.body.disableEmail) });
  if (r.error) return fail(res, r);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'work_done', summary: `Selesai (${r.type}): ${r.title}${r.disabled ? ' — email dinonaktifkan' : ''}` });
  return res.json({ success: true, message: r.disabled ? 'Selesai, email dinonaktifkan' : 'Selesai' });
}

module.exports = { get, putTarget, take, release, done };
