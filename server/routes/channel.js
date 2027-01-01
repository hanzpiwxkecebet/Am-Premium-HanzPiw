const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const { dbRateLimit } = require('../middleware/dbRateLimit');
const c = require('../controllers/channelController');

// batasi tebak-tebakan kode: 10 percobaan per menit per akun
const claimLimit = dbRateLimit({ name: 'channel-claim', windowMs: 60 * 1000, max: 10, key: (req) => req.user.uid, message: 'Terlalu banyak percobaan. Coba lagi sebentar.' });
router.get('/today', verifyToken, c.today);
router.post('/claim', verifyToken, claimLimit, c.claim);
module.exports = router;
