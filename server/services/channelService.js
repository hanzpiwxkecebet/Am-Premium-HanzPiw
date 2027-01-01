/**
 * channelService — "Kode Saluran": kode harian yang hanya diposting di Saluran WhatsApp.
 * Memasukkan kode yang benar = bukti user membuka saluran (WhatsApp tidak punya cara mengecek pengikut).
 * Data:
 *   system/channelCode          { id, code, coins, xp, until, ts }   diatur owner / Tangan Kanan
 *   channelClaims/{id}/{uid}    ms klaim (satu kali per kode per akun)
 *   channelStats/{uid}          { last: 'YYYY-MM-DD' (WIB), streak, total }
 */
const crypto = require('crypto');
const gs = require('./gamesService');
const level = require('./levelService');

const CHANNEL_LINK = 'https://whatsapp.com/channel/0029VbALPbGBVJlB4ITQQL1A';
const WIB_MS = 7 * 3600 * 1000, DAY = 864e5;
const dayOf = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const dayNum = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
const fail = (status, message) => Object.assign(new Error(message), { status });
const norm = (v) => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STREAK_BONUS = 5, STREAK_MAX = 6;   // +5 Coins per hari beruntun, maksimal +30
const BADGE_DAYS = 7;                      // lencana aktif kalau klaim terakhir <= 7 hari lalu

function genCode() { let s = ''; const b = crypto.randomBytes(5); for (let i = 0; i < 5; i++) s += ALPHA[b[i] % ALPHA.length]; return 'AM-' + s; }

async function readCode(db) { return (await db.ref('system/channelCode').once('value')).val() || null; }
const isActive = (c, now) => !!(c && c.code && num(c.until) > now);

function statsView(raw, now) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const today = dayNum(dayOf(now)), last = s.last ? dayNum(s.last) : null;
  const gap = last == null ? null : today - last;
  return { streak: gap != null && gap <= 1 ? num(s.streak) : 0, total: num(s.total), badge: gap != null && gap <= BADGE_DAYS, today: s.last === dayOf(now) };
}

// Untuk user: tidak pernah membocorkan kodenya
async function status(db, uid, now = Date.now()) {
  const [c, raw] = await Promise.all([readCode(db), db.ref(`channelStats/${uid}`).once('value').then((x) => x.val())]);
  const st = statsView(raw, now);
  const active = isActive(c, now);
  let claimed = false;
  if (active) claimed = (await db.ref(`channelClaims/${c.id}/${uid}`).once('value')).val() != null;
  return { active, claimed, coins: active ? num(c.coins) : 0, xp: active ? num(c.xp) : 0, until: active ? num(c.until) : 0, streak: st.streak, total: st.total, badge: st.badge, link: CHANNEL_LINK };
}

async function claim(db, uid, role, input, now = Date.now()) {
  const c = await readCode(db);
  if (!isActive(c, now)) throw fail(400, 'Belum ada kode aktif');
  const a = Buffer.from(norm(input)), b = Buffer.from(norm(c.code));
  if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw fail(400, 'Kode salah');
  // satu kali per kode per akun (atomik)
  const mark = await db.ref(`channelClaims/${c.id}/${uid}`).transaction((cur) => (cur == null ? now : undefined));
  if (!mark.committed) throw fail(400, 'Kode sudah diklaim');
  // streak harian
  let streak = 1, firstToday = true;
  await db.ref(`channelStats/${uid}`).transaction((cur) => {
    const s = cur && typeof cur === 'object' ? cur : {};
    const today = dayOf(now);
    if (s.last === today) { streak = Math.max(1, num(s.streak, 1)); firstToday = false; return { last: today, streak, total: num(s.total) + 1 }; }
    const gap = s.last ? dayNum(today) - dayNum(s.last) : null;
    streak = gap === 1 ? num(s.streak) + 1 : 1; firstToday = true;
    return { last: today, streak, total: num(s.total) + 1 };
  });
  const coins = num(c.coins) + (firstToday ? Math.min(streak - 1, STREAK_MAX) * STREAK_BONUS : 0);
  if (coins > 0) await gs.addCoins(db, uid, coins, now);
  let xp = 0;
  if (num(c.xp) > 0) { const lv = await level.award(db, uid, 'bonus', { role, amount: num(c.xp), maxBonus: 100, now }); xp = lv.gained || 0; }
  return { coins, xp, streak, badge: true };
}

// ---- admin ----
async function adminGet(db, now = Date.now()) {
  const c = await readCode(db);
  if (!c) return { code: '', active: false, coins: 50, xp: 10, until: 0, claims: 0 };
  const claims = Object.keys((await db.ref(`channelClaims/${c.id}`).once('value')).val() || {}).length;
  return { code: c.code, active: isActive(c, now), coins: num(c.coins), xp: num(c.xp), until: num(c.until), claims };
}
async function adminPut(db, body, now = Date.now()) {
  body = body || {};
  if (body.clear === true) { await db.ref('system/channelCode').set(null); return adminGet(db, now); }
  const auto = body.generate === true || !norm(body.code);
  const shown = auto ? genCode() : String(body.code).toUpperCase().replace(/\s+/g, '').slice(0, 24);
  const code = norm(shown);
  if (code.length < 4 || code.length > 20) throw fail(400, 'Kode 4-20 huruf/angka');
  const coins = Math.floor(num(body.coins, 50)), xp = Math.floor(num(body.xp, 10)), hours = num(body.hours, 24);
  if (coins < 0 || coins > 500) throw fail(400, 'Coins 0-500');
  if (xp < 0 || xp > 100) throw fail(400, 'XP 0-100');
  if (!(hours >= 1 && hours <= 72)) throw fail(400, 'Durasi 1-72 jam');
  await db.ref('system/channelCode').set({ id: String(now), code: shown, coins, xp, until: now + Math.round(hours * 3600 * 1000), ts: now });
  return adminGet(db, now);
}

module.exports = { status, claim, adminGet, adminPut, CHANNEL_LINK, norm, genCode };
