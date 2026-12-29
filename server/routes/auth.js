const express = require('express');
const router = express.Router();
const { verifyToken, verifyTokenOnly } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const { dbRateLimit } = require('../middleware/dbRateLimit');

const ipOf = (req) => req.ip || (req.headers['x-forwarded-for'] || '').split(',')[0] || 'unknown';
// Batas lintas instance: per IP+username (tebak password satu akun) dan per IP (menyisir banyak username)
const loginPerAccount = dbRateLimit({ name: 'login-acct', windowMs: 15 * 60 * 1000, max: 10, key: (req) => `${ipOf(req)}|${String((req.body && req.body.username) || '').toLowerCase()}`, message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' });
const loginPerIp = dbRateLimit({ name: 'login-ip', windowMs: 15 * 60 * 1000, max: 60, key: ipOf, message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' });
const {
  registerUser,
  checkUsernameAvailable,
  loginWithUsername,
  getProfile,
  updateProfile,
  updateUsername,
  recordLoginMethod,
  getRole,
  bannerStart, bannerChunk, bannerSave, animStart, animChunk, getTopAdmins,
} = require('../controllers/authController');

const extras = require('../controllers/songExtrasController');
router.get('/fav-songs', verifyToken, extras.getFavSongs);
router.put('/fav-songs', verifyToken, extras.putFavSongs);
const reqShort = dbRateLimit({ name: 'song-req', windowMs: 10 * 60 * 1000, max: 3, key: (req) => req.user.uid, message: 'Too many requests. Try again later.' });
const reqDay = dbRateLimit({ name: 'song-req-day', windowMs: 24 * 3600 * 1000, max: 10, key: (req) => req.user.uid, message: 'Daily request limit reached.' });
router.post('/song-request', verifyToken, reqShort, reqDay, extras.requestSong);
const acct = require('../controllers/accountController');
const acctLimit = dbRateLimit({ name: 'acct', windowMs: 60 * 1000, max: 12, key: (req) => req.user.uid, message: 'Terlalu cepat, coba lagi sebentar.' });
router.post('/device', verifyToken, acctLimit, acct.postDevice);
const comm = require('../controllers/communityController');
router.get('/level', verifyToken, comm.getLevel);
router.put('/cosmetics', verifyToken, comm.putCosmetics);
router.get('/leaderboard', verifyToken, comm.getLeaderboard);
router.post('/event-join', verifyToken, comm.setEventJoin);
router.get('/champions', verifyToken, comm.getChampions);
router.put('/champions', verifyToken, comm.putChampion);
router.get('/top-admins', verifyToken, getTopAdmins);
router.get('/team', verifyToken, require('../controllers/teamController').getTeam);
router.get('/referral', verifyToken, acct.getReferral);
router.post('/referral', verifyToken, dbRateLimit({ name: 'ref', windowMs: 10 * 60 * 1000, max: 6, key: (req) => req.user.uid, message: 'Terlalu banyak percobaan kode referral.' }), acct.applyReferral);
router.get('/push-key', verifyToken, acct.getPushKey);
router.post('/push', verifyToken, acctLimit, acct.subscribePush);
router.post('/push/remove', verifyToken, acctLimit, acct.unsubscribePush);

// Register profil (dipanggil setelah akun Firebase dibuat di client).
// Pakai verifyTokenOnly karena profil belum ada di database.
router.post('/impersonate/exit', authLimiter, require('../controllers/impersonateController').exit);
router.post('/register', authLimiter, verifyTokenOnly, registerUser);

// Cek ketersediaan username (form daftar). Tidak mengembalikan data akun.
router.get('/username-available', authLimiter, checkUsernameAvailable);

// Login via username: email tidak pernah keluar dari server; klien menerima custom token.
router.post('/login-username', authLimiter, loginPerIp, loginPerAccount, loginWithUsername);

// Ambil profil. Kalau belum ada (mis. user Google baru), otomatis dibuat.
router.get('/profile', verifyTokenOnly, getProfile);

// Update profil
router.put('/profile', verifyToken, updateProfile);
router.post('/anim/start', verifyToken, animStart);
router.post('/anim/chunk', verifyToken, animChunk);
router.post('/banner/start', verifyToken, bannerStart);
router.post('/banner/chunk', verifyToken, bannerChunk);
router.put('/banner', verifyToken, bannerSave);

// Ganti username (cooldown 7 hari)
router.put('/username', authLimiter, verifyToken, updateUsername);

// Catat metode login terakhir (google/email/username). Boleh dipanggil sebelum profil ada.
router.post('/login-method', verifyTokenOnly, recordLoginMethod);

// Cek role
router.get('/role', verifyToken, getRole);

module.exports = router;
