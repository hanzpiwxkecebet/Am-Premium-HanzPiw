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
router.put('/wa-admins', c.putWaAdmins);

module.exports = router;
