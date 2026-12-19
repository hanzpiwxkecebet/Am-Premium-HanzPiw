const { getDb, getAuth } = require('../config/firebase');
const { logAction } = require('../services/auditService');

// Sesi login-sebagai berlaku maksimal 60 menit (dicek di verifyToken)
const MAX_MS = 60 * 60 * 1000;

// Owner -> masuk sebagai user lain (hanya melihat). Mengembalikan custom token.
async function start(req, res) {
  const actor = req.user;
  const { uid } = req.params;
  if (actor.role !== 'owner') return res.status(403).json({ success: false, message: 'Hanya owner' });
  if (!uid || uid === actor.uid) return res.status(400).json({ success: false, message: 'Pilih user lain' });

  const snap = await getDb().ref(`users/${uid}`).once('value');
  if (!snap.exists()) return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
  const t = snap.val();
  if (t.role === 'owner') return res.status(403).json({ success: false, message: 'Tidak bisa login sebagai sesama owner' });
  if (t.status === 'suspended') return res.status(400).json({ success: false, message: 'Akun user ini sedang disuspend' });

  const customToken = await getAuth().createCustomToken(uid, {
    impersonatedBy: actor.uid,
    impersonatedAt: Date.now(),
    impersonatedName: String(t.username || t.name || '').slice(0, 40),
  });
  await logAction({
    actorUID: actor.uid, actorRole: actor.role, action: 'impersonate_start',
    targetUID: uid, targetUsername: t.username || null,
    summary: `Owner login sebagai @${t.username || uid} (mode lihat, maks 60 menit)`,
  });
  return res.json({ success: true, data: { customToken, username: t.username || '' } });
}

// Kembali ke akun owner. Token sesi login-sebagai (valid, ditandatangani Firebase) menjadi bukti siapa owner-nya.
async function exit(req, res) {
  const h = String(req.headers.authorization || '');
  if (!h.startsWith('Bearer ')) return res.status(401).json({ success: false, message: 'Token tidak ditemukan' });
  let d;
  try { d = await getAuth().verifyIdToken(h.split(' ')[1]); } catch { return res.status(401).json({ success: false, message: 'Token tidak valid atau kedaluwarsa' }); }
  if (!d.impersonatedBy) return res.status(400).json({ success: false, message: 'Bukan sesi login sebagai user' });

  const ownerUid = String(d.impersonatedBy);
  const ownerSnap = await getDb().ref(`users/${ownerUid}`).once('value');
  const ownerRole = ownerSnap.exists() ? ownerSnap.val().role : null;
  if (ownerRole !== 'owner' && ownerUid !== process.env.OWNER_UID) {
    return res.status(403).json({ success: false, message: 'Akun owner tidak valid' });
  }
  const customToken = await getAuth().createCustomToken(ownerUid);
  await logAction({
    actorUID: ownerUid, actorRole: 'owner', action: 'impersonate_end',
    targetUID: d.uid, targetUsername: d.impersonatedName || null,
    summary: `Owner kembali dari akun @${d.impersonatedName || d.uid}`,
  });
  return res.json({ success: true, data: { customToken } });
}

module.exports = { start, exit, MAX_MS };
