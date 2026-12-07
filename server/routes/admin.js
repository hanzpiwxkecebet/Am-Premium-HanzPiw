const express = require('express');
const router = express.Router();
const { verifyToken, requireMinRole } = require('../middleware/auth');
const ctrl = require('../controllers/adminController');
const songs = require('../controllers/songController');
const extras = require('../controllers/songExtrasController');
const ops = require('../controllers/adminOpsController');

// Admin: stok email + pengumuman. Manager: + lihat statistik/log/user, suspend/aktifkan, atur limit, kode redeem (dibatasi).
// Ubah role, sistem, backup, AI, tim, dan sisanya khusus owner.
const isAdmin = [verifyToken, requireMinRole('admin')];
const isModerator = [verifyToken, requireMinRole('moderator')];
const isManager = [verifyToken, requireMinRole('manager')];
const isOwner = [verifyToken, requireMinRole('owner')];

// Frontend memakai PUT/POST, route lama hanya PATCH. Terima semuanya.
const update = (path, ...handlers) => {
  router.put(path, ...handlers);
  router.patch(path, ...handlers);
  router.post(path, ...handlers);
};

// Stats
router.get('/stats', ...isManager, ctrl.getAdminStats);
router.get('/logs', ...isManager, ctrl.getAdminLogs);

// User management
router.get('/users', ...isManager, ctrl.getUsers);
router.get('/users/:uid', ...isManager, ctrl.getUserDetail);
const community = require('../controllers/communityController');
router.get('/community', ...isOwner, community.getCommunity);
update('/community/quiz', ...isOwner, community.putQuiz);
router.post('/community/quiz/now', ...isOwner, community.quizNow);
router.get('/level', ...isOwner, community.lookupLevel);
update('/level', ...isOwner, community.setUserLevel);
update('/users/:uid/role', ...isOwner, ctrl.updateUserRole);
update('/users/:uid/limit', ...isManager, ctrl.updateUserLimit);
update('/users/:uid/suspend', ...isManager, ctrl.suspendUser);
update('/users/:uid/activate', ...isManager, ctrl.activateUser);

// Redeem management
router.get('/redeem', ...isManager, ctrl.getRedeemCodes);
router.post('/redeem', ...isManager, ctrl.createRedeemCode);
router.delete('/redeem/:id', ...isOwner, ctrl.deleteRedeemCode);
update('/redeem/:id', ...isOwner, ctrl.updateRedeemCode);

// Email management
router.get('/emails', ...isAdmin, ctrl.getEmails);
router.post('/emails', ...isAdmin, ctrl.addEmail);
router.delete('/emails/:id', ...isAdmin, ctrl.deleteEmail);
update('/emails/:id', ...isAdmin, ctrl.updateEmailStatus);

// Announcements
router.get('/announcements', ...isModerator, ctrl.getAnnouncements);
router.post('/announcements', ...isAdmin, ctrl.createAnnouncement);
update('/announcements/:id', ...isAdmin, ctrl.updateAnnouncement);
router.delete('/announcements/:id', ...isAdmin, ctrl.deleteAnnouncement);

// System settings
router.get('/system', ...isOwner, ctrl.getSystemSettings);
update('/system', ...isOwner, ctrl.updateSystemSettings);

// Danger zone (owner)
router.post('/background', ...isOwner, ctrl.uploadBackground);
// Upload lagu backsound (file audio langsung): start -> chunk (berulang) -> finish
router.put('/lyrics', ...isOwner, extras.putLyrics);
router.get('/stats/daily', ...isOwner, ops.getStats);
router.get('/ops', ...isOwner, ops.getOps);
router.put('/ops/alerts', ...isOwner, ops.putFlags);
router.post('/ops/telegram-test', ...isOwner, ops.testTelegram);
router.post('/ops/backup', ...isOwner, ops.backupNow);
router.get('/ops/backup/download', ...isOwner, ops.backupDownload);
router.post('/ops/restore', ...isOwner, ops.restoreBackup);
router.post('/ops/health', ...isOwner, ops.healthNow);
router.get('/ops/dupes', ...isOwner, ops.getDupes);
router.put('/ops/max-accounts', ...isOwner, ops.putMaxAccounts);
router.post('/ops/dupes/allow', ...isOwner, ops.allowDupe);
router.post('/ops/revenue', ...isOwner, ops.addRevenue);
router.get('/ops/revenue', ...isOwner, ops.revenueLog);
router.get('/lyrics/search', ...isOwner, extras.searchLyrics);
router.put('/ops/referral', ...isOwner, ops.putReferralBonus);
router.get('/team', ...isOwner, require('../controllers/teamController').adminGet);
router.put('/team', ...isOwner, require('../controllers/teamController').adminPut);
router.get('/wa-alert', ...isOwner, require('../controllers/waAlertController').adminGet);
router.put('/wa-alert', ...isOwner, require('../controllers/waAlertController').adminPut);
router.post('/wa-alert/test', ...isOwner, require('../controllers/waAlertController').adminTest);
router.get('/ai', ...isOwner, require('../controllers/aiController').adminGet);
router.put('/ai', ...isOwner, require('../controllers/aiController').adminPut);
router.post('/songs/start', ...isOwner, songs.startUpload);
router.post('/songs/chunk', ...isOwner, songs.uploadChunk);
router.post('/songs/finish', ...isOwner, songs.finishUpload);
router.delete('/background', ...isOwner, ctrl.deleteBackground);
router.post('/system/reset-stats', ...isOwner, ctrl.resetGlobalStats);
router.post('/system/reset-limits', ...isOwner, ctrl.resetAllLimits);
router.post('/system/apply-default-limit', ...isOwner, ctrl.applyDefaultLimit);

module.exports = router;
