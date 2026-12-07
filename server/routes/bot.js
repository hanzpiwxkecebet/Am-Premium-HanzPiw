const express = require('express');
const router = express.Router();
const c = require('../controllers/botController');

router.use(express.json({ limit: '4kb' }));
router.use(c.botAuth);
router.get('/menus', c.menus);
router.get('/staff', c.staff);
router.get('/access/:username', c.getAccess);
router.put('/access/:username', c.putAccess);

module.exports = router;
