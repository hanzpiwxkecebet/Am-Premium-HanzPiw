const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const { dbRateLimit } = require('../middleware/dbRateLimit');
const c = require('../controllers/gamesController');

const uid = (req) => req.user.uid;
const startLimit = dbRateLimit({ name: 'game-start', windowMs: 60 * 1000, max: 20, key: uid, message: 'Terlalu cepat memulai permainan.' });
const submitLimit = dbRateLimit({ name: 'game-submit', windowMs: 60 * 1000, max: 20, key: uid, message: 'Terlalu cepat mengirim skor.' });
const saveLimit = dbRateLimit({ name: 'game-save', windowMs: 60 * 1000, max: 30, key: uid, message: 'Terlalu sering menyimpan.' });
const tapLimit = dbRateLimit({ name: 'game-tap', windowMs: 60 * 1000, max: 90, key: uid, message: 'Terlalu cepat.' });
const shopLimit = dbRateLimit({ name: 'game-shop', windowMs: 60 * 1000, max: 20, key: uid, message: 'Terlalu cepat.' });

router.get('/overview', verifyToken, c.overview);
router.get('/board', verifyToken, c.board);
router.get('/cosmetics', verifyToken, c.myCosmetics);
router.post('/start', verifyToken, startLimit, c.start);
router.post('/submit', verifyToken, submitLimit, c.submit);
router.post('/daily', verifyToken, shopLimit, c.daily);
router.post('/mission/claim', verifyToken, shopLimit, c.claim);
router.post('/shop/buy', verifyToken, shopLimit, c.buy);
router.post('/shop/equip', verifyToken, shopLimit, c.equip);
router.get('/idle', verifyToken, c.idleGet);
router.post('/idle/upgrade', verifyToken, shopLimit, c.idleUp);
router.post('/idle/collect', verifyToken, tapLimit, c.idleCollect);
router.post('/idle/unlock', verifyToken, shopLimit, c.idleUnlock);
router.post('/idle/hire', verifyToken, shopLimit, c.idleHire);
router.post('/idle/boost', verifyToken, shopLimit, c.idleBoost);
router.post('/idle/cashout', verifyToken, shopLimit, c.idleCash);
router.get('/save', verifyToken, c.saveGet);
router.put('/save', verifyToken, saveLimit, c.savePut);
router.delete('/save', verifyToken, saveLimit, c.saveDel);

module.exports = router;
