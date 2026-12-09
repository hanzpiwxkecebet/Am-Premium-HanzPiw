// Warna badge role (di samping nama) yang bisa diatur owner. Disimpan di system/roleColors = { owner: '#RRGGBB', righthand: '#RRGGBB' }.
// Kosong = pakai warna bawaan. Dibaca publik (cache singkat) supaya semua halaman memakai warna yang sama.
const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');

const ROLES = ['owner', 'righthand'];
const HEX = /^#[0-9a-fA-F]{6}$/;

async function read(db) {
  const v = (await db.ref('system/roleColors').once('value')).val() || {};
  const out = {};
  ROLES.forEach((r) => { if (typeof v[r] === 'string' && HEX.test(v[r])) out[r] = v[r].toLowerCase(); });
  return out;
}

async function getPublic(req, res) {
  res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  return res.json({ success: true, data: await read(getDb()) });
}

// body: { owner?: '#hex' | '' , righthand?: '#hex' | '' }  ('' = kembali ke warna bawaan)
async function put(req, res) {
  if (req.user.role !== 'owner' && req.user.role !== 'righthand') return res.status(403).json({ success: false, message: 'Hanya owner / Tangan Kanan' });
  const db = getDb();
  const cur = await read(db);
  const b = req.body || {};
  for (const r of ROLES) {
    if (b[r] === undefined) continue;
    if (b[r] === '' || b[r] === null) delete cur[r];
    else if (typeof b[r] === 'string' && HEX.test(b[r])) cur[r] = b[r].toLowerCase();
    else return res.status(400).json({ success: false, message: 'Warna harus berformat #RRGGBB' });
  }
  await db.ref('system/roleColors').set(Object.keys(cur).length ? cur : null);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'role_colors', summary: 'Warna role diubah: ' + (Object.entries(cur).map(([k, v]) => k + '=' + v).join(', ') || 'bawaan') }).catch(() => {});
  return res.json({ success: true, data: cur });
}

module.exports = { getPublic, put, read, HEX };
