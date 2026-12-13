// Warna tint Liquid Glass untuk semua user. Hanya owner yang boleh mengubah. Disimpan di system/uiConfig = { glassColor: '#RRGGBB' }.
const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');

const HEX = /^#[0-9a-fA-F]{6}$/;

async function read(db) {
  const v = (await db.ref('system/uiConfig').once('value')).val() || {};
  return { glassColor: typeof v.glassColor === 'string' && HEX.test(v.glassColor) ? v.glassColor.toLowerCase() : null };
}

async function getPublic(req, res) {
  res.set('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
  return res.json({ success: true, data: await read(getDb()) });
}

// body: { glassColor: '#hex' | '' }  ('' = kembali ke abu-abu bawaan)
async function put(req, res) {
  if (!req.user || req.user.role !== 'owner') return res.status(403).json({ success: false, message: 'Owner only' });
  const g = (req.body || {}).glassColor;
  let val = null;
  if (g !== '' && g !== null && g !== undefined) {
    if (typeof g !== 'string' || !HEX.test(g)) return res.status(400).json({ success: false, message: 'Color must be in #RRGGBB format' });
    val = g.toLowerCase();
  } else if (g === undefined) return res.status(400).json({ success: false, message: 'glassColor is required' });
  const db = getDb();
  await db.ref('system/uiConfig').set(val ? { glassColor: val } : null);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'ui_config', summary: 'Warna Liquid Glass: ' + (val || 'bawaan') }).catch(() => {});
  return res.json({ success: true, data: { glassColor: val } });
}

module.exports = { getPublic, put, read, HEX };
