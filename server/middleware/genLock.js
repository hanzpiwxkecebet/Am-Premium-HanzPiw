const { getDb } = require('../config/firebase');

// Lock create: owner mengunci semua fitur generate. Owner sendiri tetap bisa memakainya (untuk uji).
let lockCache = { v: false, m: '', t: 0 };
const DEFAULT_LOCK_MSG = 'Fitur Generate sedang dikunci oleh owner. Silakan coba lagi nanti.';
async function checkLock(req, res, next) {
  try {
    if (Date.now() - lockCache.t > 5000) {
      const snap = await getDb().ref('system').once('value');
      const sys = snap.val() || {};
      lockCache = { v: sys.genLock === true, m: String(sys.genLockMessage || '').trim(), t: Date.now() };
    }
  } catch (e) { /* gagal baca: jangan blokir user karena gangguan DB */ }
  if (lockCache.v === true && !(req.user && req.user.role === 'owner')) {
    return res.status(423).json({ success: false, locked: true, message: lockCache.m || DEFAULT_LOCK_MSG });
  }
  next();
}

module.exports = { checkLock };
