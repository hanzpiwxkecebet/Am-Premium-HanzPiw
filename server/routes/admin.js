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
// Akses menu per staf (diatur owner lewat bot WhatsApp). Tanpa pengaturan = mengikuti role.
const { requireMenu, requireAnyMenu } = require('../services/accessService');
const menu = (id) => [verifyToken, requireMenu(id)];
const anyMenu = (...ids) => [verifyToken, requireAnyMenu(ids)];

// Frontend memakai PUT/POST, route lama hanya PATCH. Terima semuanya.
const update = (path, ...handlers) => {
  router.put(path, ...handlers);
  router.patch(path, ...handlers);
  router.post(path, ...handlers);
};

// Stats
router.get('/stats', ...menu('overview'), ctrl.getAdminStats);
router.get('/logs', ...menu('logs'), ctrl.getAdminLogs);

// User management
router.get('/users', ...anyMenu('users', 'staff'), ctrl.getUsers);
router.get('/users/:uid', ...anyMenu('users', 'staff'), ctrl.getUserDetail);
const community = require('../controllers/communityController');
const games = require('../controllers/gamesController');
router.get('/community', ...menu('community'), community.getCommunity);
router.get('/games', ...menu('community'), games.adminGet);
router.put('/games', ...menu('community'), games.adminPut);
router.post('/games/reset-board', ...menu('community'), games.adminReset);
update('/community/quiz', ...menu('community'), community.putQuiz);
router.post('/community/quiz/now', ...menu('community'), community.quizNow);
router.get('/level', ...menu('community'), community.lookupLevel);
update('/level', ...menu('community'), community.setUserLevel);
router.post('/level/xp', ...menu('community'), community.addUserXp);
router.post('/level/xp/sub', ...menu('community'), community.subUserXp);
router.put('/users/:uid/photo', ...menu('staff'), ctrl.setUserPhoto);
router.post('/users/:uid/anim/start', ...menu('staff'), ctrl.userAnimStart);
router.post('/users/:uid/anim/chunk', ...menu('staff'), ctrl.userAnimChunk);
update('/users/:uid/role', ...menu('staff'), ctrl.updateUserRole);
update('/users/:uid/limit', ...menu('users'), ctrl.updateUserLimit);
router.post('/users/:uid/join-violation/clear', ...menu('users'), require('../controllers/joinGateController').adminClearViolation);
update('/users/:uid/suspend', ...menu('users'), ctrl.suspendUser);
update('/users/:uid/activate', ...menu('users'), ctrl.activateUser);

// Redeem management
router.get('/redeem', ...menu('redeem'), ctrl.getRedeemCodes);
router.post('/redeem', ...menu('redeem'), ctrl.createRedeemCode);
router.delete('/redeem/:id', ...menu('redeem'), ctrl.deleteRedeemCode);
update('/redeem/:id', ...menu('redeem'), ctrl.updateRedeemCode);

// Email management
router.get('/work', ...menu('work'), require('../controllers/workController').get);
router.put('/work/target', ...menu('system'), require('../controllers/workController').putTarget);
router.post('/work/queue/:id/take', ...menu('work'), require('../controllers/workController').take);
router.post('/work/queue/:id/release', ...menu('work'), require('../controllers/workController').release);
router.post('/work/queue/:id/done', ...menu('work'), require('../controllers/workController').done);
router.get('/emails', ...menu('emails'), ctrl.getEmails);
router.post('/emails', ...menu('emails'), ctrl.addEmail);
router.post('/emails/bulk-delete', ...menu('emails'), ctrl.bulkDeleteEmails);
router.delete('/emails/:id', ...menu('emails'), ctrl.deleteEmail);
update('/emails/:id', ...menu('emails'), ctrl.updateEmailStatus);

// Announcements
router.get('/announcements', ...menu('announce'), ctrl.getAnnouncements);
router.post('/announcements', ...menu('announce'), ctrl.createAnnouncement);
update('/announcements/:id', ...menu('announce'), ctrl.updateAnnouncement);
router.delete('/announcements/:id', ...menu('announce'), ctrl.deleteAnnouncement);

// System settings
router.get('/channel-code', verifyToken, requireMinRole('righthand'), require('../controllers/channelController').adminGet);
update('/channel-code', verifyToken, requireMinRole('righthand'), require('../controllers/channelController').adminPut);
router.get('/birthdays', verifyToken, requireMinRole('righthand'), ctrl.getBirthdays);
update('/birthdays', verifyToken, requireMinRole('righthand'), ctrl.putBirthdays);
router.get('/system', ...anyMenu('system', 'danger', 'audio', 'ops'), ctrl.getSystemSettings);
update('/system', ...anyMenu('system', 'danger', 'audio'), ctrl.updateSystemSettings);

// Danger zone (owner)
router.post('/background', ...anyMenu('system', 'audio'), ctrl.uploadBackground);
// Upload lagu backsound (file audio langsung): start -> chunk (berulang) -> finish
router.put('/lyrics', ...menu('audio'), extras.putLyrics);
router.get('/stats/daily', ...menu('ops'), ops.getStats);
router.get('/ops', ...menu('ops'), ops.getOps);
router.put('/ops/alerts', ...menu('ops'), ops.putFlags);
router.post('/ops/telegram-test', ...menu('ops'), ops.testTelegram);
router.post('/ops/backup', ...menu('ops'), ops.backupNow);
router.get('/ops/backup/download', ...menu('ops'), ops.backupDownload);
router.post('/users/:uid/impersonate', ...menu('staff'), require('../controllers/impersonateController').start);
router.post('/ops/restore', ...menu('ops'), requireMinRole('owner'), ops.restoreBackup); // berbahaya: khusus owner
router.post('/ops/health', ...menu('ops'), ops.healthNow);
router.get('/ops/dupes', ...menu('ops'), ops.getDupes);
router.put('/ops/max-accounts', ...menu('ops'), ops.putMaxAccounts);
router.post('/ops/dupes/allow', ...menu('ops'), ops.allowDupe);
router.post('/ops/dupes/sweep', ...menu('ops'), ops.sweepDupes);
router.post('/ops/revenue', ...menu('ops'), ops.addRevenue);
router.get('/ops/revenue', ...menu('ops'), ops.revenueLog);
router.get('/lyrics/search', ...menu('audio'), extras.searchLyrics);
router.put('/ops/referral', ...menu('ops'), ops.putReferralBonus);
router.get('/team', ...menu('staff'), require('../controllers/teamController').adminGet);
router.put('/team', ...menu('staff'), require('../controllers/teamController').adminPut);
router.put('/role-colors', ...menu('system'), require('../controllers/roleColorController').put);
router.get('/join-gate', ...menu('system'), require('../controllers/joinGateController').adminGet);
router.put('/join-gate', ...menu('system'), require('../controllers/joinGateController').adminPut);
router.get('/join-gate/phones', ...menu('system'), require('../controllers/joinGateController').adminPhones);
router.post('/join-gate/reset', ...menu('system'), require('../controllers/joinGateController').adminResetPhone);
router.post('/join-gate/reset-all', ...menu('system'), require('../controllers/joinGateController').adminResetAll);
router.put('/ui-config', ...menu('system'), require('../controllers/uiConfigController').put);
router.get('/wa-alert', ...menu('system'), require('../controllers/waAlertController').adminGet);
router.put('/wa-alert', ...menu('system'), require('../controllers/waAlertController').adminPut);
router.post('/wa-alert/test', ...menu('system'), require('../controllers/waAlertController').adminTest);
router.get('/ai', ...menu('system'), require('../controllers/aiController').adminGet);
router.put('/ai', ...menu('system'), require('../controllers/aiController').adminPut);
router.get('/audio-trash', ...menu('audio'), songs.listTrash);
router.post('/audio-trash/:key/restore', ...menu('audio'), songs.restoreTrash);
router.delete('/audio-trash/:key', ...menu('audio'), songs.purgeTrash);
router.post('/songs/check-links', ...menu('audio'), songs.checkLinks);
router.post('/songs/r2/start', ...menu('audio'), songs.r2Start);
router.post('/songs/r2/finish', ...menu('audio'), songs.r2Finish);
router.post('/songs/start', ...menu('audio'), songs.startUpload);
router.post('/songs/chunk', ...menu('audio'), songs.uploadChunk);
router.post('/songs/finish', ...menu('audio'), songs.finishUpload);
router.delete('/background', ...anyMenu('system', 'audio'), ctrl.deleteBackground);
router.post('/system/reset-stats', ...menu('danger'), ctrl.resetGlobalStats);
router.post('/system/reset-limits', ...menu('danger'), ctrl.resetAllLimits);
router.post('/system/apply-default-limit', ...anyMenu('system', 'danger'), ctrl.applyDefaultLimit);

module.exports = router;
