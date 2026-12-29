// Streak DM: ringkasan (hadiah, jatah pemulihan, streak milikku, papan) + pemulihan.
const { getDb } = require('../config/firebase');
const chat = require('../services/chatService');
const sk = require('../services/streakService');

const NAMES = { 3: 'Api Oranye', 5: 'Api Merah', 10: 'Api Emas', 50: 'Api Biru', 100: 'Api Ungu', 300: 'Api Magenta', 500: 'Api Kristal', 1000: 'Api Pelangi' };
const fail = (res, status, message) => res.status(status).json({ success: false, message });

async function overview(req, res) {
  const db = getDb(), uid = req.user.uid, now = Date.now(), today = sk.dayOf(now);
  const dms = (await db.ref(`chatDm/${uid}`).once('value')).val() || {};
  const others = Object.keys(dms).sort((a, b) => (dms[b].ts || 0) - (dms[a].ts || 0)).slice(0, 40);
  const mine = [];
  for (const o of others) {
    if (!chat.UID_RE.test(o)) continue;
    const rec = (await db.ref(`dmStreak/${chat.dmPair(uid, o)}`).once('value')).val();
    if (!rec) continue;
    const n = sk.aliveCount(rec, today), lost = sk.lostOf(rec, today);
    if (!n && !lost) continue;
    mine.push({ uid: o, name: String(dms[o].name || 'User').substring(0, 30), username: String(dms[o].username || ''), n, tier: sk.tierOf(n), todayDone: rec.last === today, lost: lost ? lost.n : 0, canRecover: !!lost });
  }
  mine.sort((a, b) => (b.n || b.lost) - (a.n || a.lost));
  const rewards = sk.TIERS.map((t) => ({ tier: t, name: NAMES[t], ...sk.REWARDS[t] }));
  return res.json({ success: true, data: {
    rewards, quota: await sk.quotaOf(db, uid, now), window: sk.RECOVER_WINDOW, mine, board: await sk.board(db, now), me: uid,
  } });
}

async function recoverStreak(req, res) {
  const to = String((req.body && req.body.to) || '');
  if (!chat.UID_RE.test(to) || to === req.user.uid) return fail(res, 400, 'Pengguna tidak valid');
  const db = getDb();
  const r = await sk.recover(db, chat.dmPair(req.user.uid, to), req.user.uid);
  if (!r.ok) return fail(res, r.code === 'quota' ? 429 : 400, r.message);
  sk.resetBoardCache();
  return res.json({ success: true, data: r });
}

module.exports = { overview, recoverStreak };
