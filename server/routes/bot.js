const express = require('express');
const router = express.Router();
const c = require('../controllers/botController');

router.use(express.json({ limit: '16kb' }));
router.use(c.botAuth);
router.get('/menus', c.menus);
router.get('/staff', c.staff);
router.get('/access/:username', c.getAccess);
router.put('/access/:username', c.putAccess);
router.post('/ai', c.askWa);
router.get('/top-admins', c.topAdmins);
router.get('/rating', c.rating);
router.get('/stok', c.stok);
router.post('/join-claim', c.joinClaim);
router.get('/join-watch', c.joinWatch);
router.post('/join-recheck', c.joinRecheck);
router.put('/wa-admins', c.putWaAdmins);
router.get('/user/:username', c.userInfo);
router.get('/audio/playlists', c.audioPlaylists);
router.get('/audio/list', c.audioList);
router.post('/audio/delete', c.audioDelete);
router.post('/audio/start', c.audioStart);
router.post('/audio/chunk', c.audioChunk);
router.post('/audio/finish', c.audioFinish);
router.get('/twins/:username', c.twinsList);
router.put('/twins/:username', c.twinsSet);

module.exports = router;
