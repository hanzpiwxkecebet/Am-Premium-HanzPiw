const express = require('express');
const router = express.Router();
const { verifyToken, requireMinRole } = require('../middleware/auth');
const { dbRateLimit } = require('../middleware/dbRateLimit');
const { chatReadLimiter } = require('../middleware/rateLimiter');
const ctrl = require('../controllers/chatController');
const aiCtrl = require('../controllers/aiController');

const uid = (req) => req.user.uid;
const sendLimit = dbRateLimit({ name: 'chat-send', windowMs: 20 * 1000, max: 8, key: uid, message: 'Pelan-pelan, kamu mengirim terlalu cepat.' });
const reactLimit = dbRateLimit({ name: 'chat-react', windowMs: 20 * 1000, max: 20, key: uid, message: 'Terlalu cepat memberi reaksi.' });
const uploadLimit = dbRateLimit({ name: 'chat-up', windowMs: 2 * 60 * 1000, max: 6, key: uid, message: 'Terlalu banyak unggah gambar. Coba lagi sebentar.' });
const staff = [verifyToken, requireMinRole('moderator')];
const owner = [verifyToken, requireMinRole('owner')];
const { requireMenu } = require('../services/accessService');
const stickerMenu = [verifyToken, requireMenu('stickers')];

// Media publik (id acak, tidak bisa ditebak) — dipakai <img>/<video> yang tidak bisa mengirim token
router.get('/media/:id', ctrl.serveMedia);
router.get('/sticker/:id', ctrl.serveSticker);

router.use(ctrl.loadRoomsMw);

router.get('/state', verifyToken, chatReadLimiter, ctrl.getState);
router.get('/avatars', verifyToken, chatReadLimiter, ctrl.getAvatars);
router.get('/members', verifyToken, chatReadLimiter, ctrl.getMembers);
router.get('/mentions', verifyToken, chatReadLimiter, ctrl.getMentions);
router.post('/mentions/clear', verifyToken, chatReadLimiter, ctrl.clearMentions);
router.post('/send', verifyToken, sendLimit, ctrl.sendMessage);
router.get('/ai', verifyToken, chatReadLimiter, aiCtrl.getAi);
router.post('/ai', verifyToken, dbRateLimit({ name: 'chat-ai', windowMs: 60 * 1000, max: 8, key: uid, message: 'Terlalu cepat.' }), aiCtrl.askAi);
router.post('/upload', verifyToken, uploadLimit, ctrl.uploadImage);
router.post('/voice', verifyToken, uploadLimit, ctrl.uploadVoice);
router.post('/poll', ...owner, ctrl.createPoll);
router.post('/vote', verifyToken, reactLimit, ctrl.votePoll);
const streakCtrl = require('../controllers/streakController');
router.get('/streak', verifyToken, chatReadLimiter, streakCtrl.overview);
router.post('/streak/recover', verifyToken, dbRateLimit({ name: 'chat-skr', windowMs: 60 * 1000, max: 6, key: uid, message: 'Terlalu cepat.' }), streakCtrl.recoverStreak);
router.get('/dms', verifyToken, chatReadLimiter, ctrl.getDms);
router.post('/dms/read', verifyToken, chatReadLimiter, ctrl.readDm);
router.post('/typing', verifyToken, dbRateLimit({ name: 'chat-typing', windowMs: 20 * 1000, max: 15, key: uid, message: 'Terlalu cepat.' }), ctrl.postTyping);
router.post('/read', verifyToken, dbRateLimit({ name: 'chat-read', windowMs: 20 * 1000, max: 10, key: uid, message: 'Terlalu cepat.' }), ctrl.postRead);
router.post('/react', verifyToken, reactLimit, ctrl.reactMessage);
const comm = require('../controllers/communityController');
router.get('/mine', verifyToken, comm.getMine);
router.post('/tick', verifyToken, comm.tick);
router.post('/giveaway', verifyToken, dbRateLimit({ name: 'chat-gv', windowMs: 60 * 1000, max: 5, key: uid, message: 'Terlalu sering membuat giveaway.' }), comm.createGiveaway);
router.post('/giveaway/join', verifyToken, dbRateLimit({ name: 'chat-gvj', windowMs: 60 * 1000, max: 20, key: uid, message: 'Terlalu cepat.' }), comm.joinGiveaway);
router.post('/giveaway/finish', verifyToken, dbRateLimit({ name: 'chat-gvf', windowMs: 60 * 1000, max: 20, key: uid, message: 'Terlalu cepat.' }), comm.finishGiveaway);
router.post('/quiz/answer', verifyToken, dbRateLimit({ name: 'chat-qz', windowMs: 60 * 1000, max: 15, key: uid, message: 'Terlalu cepat.' }), comm.answerQuiz);
router.get('/preview', verifyToken, dbRateLimit({ name: 'chat-preview', windowMs: 60 * 1000, max: 30, key: uid, message: 'Terlalu banyak pratinjau.' }), ctrl.getPreview);
router.post('/edit', verifyToken, dbRateLimit({ name: 'chat-edit', windowMs: 60 * 1000, max: 10, key: uid, message: 'Terlalu sering mengedit.' }), ctrl.editMessage);
router.delete('/message/:id', verifyToken, ctrl.deleteMessage);

router.get('/rooms', verifyToken, chatReadLimiter, ctrl.getRooms);
router.post('/rooms', ...owner, ctrl.createRoom);
router.delete('/rooms/:id', ...owner, ctrl.deleteRoom);

router.post('/pin', ...staff, ctrl.setPin);
router.delete('/pin', ...staff, ctrl.clearPin);

router.get('/stickers', ...stickerMenu, ctrl.listStickers);
router.post('/stickers/import', ...stickerMenu, ctrl.importStickers);
router.delete('/stickers/pack/:pack', ...stickerMenu, ctrl.deletePack);
router.delete('/stickers/:id', ...stickerMenu, ctrl.deleteSticker);

module.exports = router;
