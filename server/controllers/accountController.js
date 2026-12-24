// Akun: sidik perangkat (anti akun kembar), referral, dan langganan push.
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { getDefaultLimit } = require('../services/limitService');
const push = require('../services/pushService');

const DID_RE = /^[a-f0-9]{16,40}$/;
const MAX_REFERRALS = 20;
const PREMIUM_REF_MULT = 2;      // Premium: bonus pemilik kode x2, batas teman x2, plus XP
const PREMIUM_REF_XP = 50;
const refCap = (role) => (role === 'premium' ? MAX_REFERRALS * PREMIUM_REF_MULT : MAX_REFERRALS);
const DEFAULT_MAX_ACCOUNTS = 1; // 1 HP 1 akun
const { invalidateUser } = require('../middleware/auth');
const NEW_ACCOUNT_DAYS = 3;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const ipHash = (req) => {
  const ip = String(((req.headers || {})['x-forwarded-for'] || req.ip || '')).split(',')[0].trim() || 'unknown';
  return crypto.createHash('sha256').update('am-ip|' + ip).digest('hex').substring(0, 16);
};

async function readBonus(db) {
  const raw = (await db.ref('system/referralBonus').once('value')).val();
  // Belum pernah diatur owner (null/kosong) = pakai bawaan 2. Angka 0 yang diatur owner = nonaktif.
  if (raw === null || raw === undefined || raw === '') return 2;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.max(0, Math.min(20, Math.floor(v))) : 2;
}

// ─── Sidik perangkat ─────────────────────────────────────────
// Klien mengirim id acak yang disimpan di perangkatnya. Hanya untuk mendeteksi satu perangkat dengan banyak akun.
async function postDevice(req, res) {
  const did = String((req.body && req.body.did) || '');
  if (!DID_RE.test(did)) return fail(res, 400, 'ID perangkat tidak valid');
  const db = getDb();
  const uid = req.user.uid, ip = ipHash(req), now = Date.now();
  // Waktu pertama akun terlihat di perangkat ini TIDAK ditimpa, supaya urutan "akun pertama" tetap benar
  const first = (await db.ref(`deviceLinks/${did}/${uid}`).once('value')).val();
  await db.ref('/').update({
    [`userMeta/${uid}`]: { did, ip, ts: now },
    [`deviceLinks/${did}/${uid}`]: first || now,
    [`ipLinks/${ip}/${uid}`]: now,
  });
  // 1 HP 1 akun (bawaan 1; owner bisa ubah di panel, 0 = tanpa batas). Owner dikecualikan.
  const raw = (await db.ref('system/maxAccountsPerDevice').once('value')).val();
  const max = raw === null || raw === undefined ? DEFAULT_MAX_ACCOUNTS : Number(raw) || 0;
  if (max > 0 && req.user.role !== 'owner') {
    const links = (await db.ref(`deviceLinks/${did}`).once('value')).val() || {};
    // akun owner tidak ikut dihitung; akun yang diizinkan manual juga tidak memakai jatah
    const ids = Object.keys(links);
    const infos = await Promise.all(ids.map((id) => db.ref(`users/${id}`).once('value').then((x) => x.val()).catch(() => null)));
    const ranked = ids.filter((id, i) => infos[i] && infos[i].role !== 'owner' && !infos[i].multiAllowed).sort((x, y) => links[x] - links[y]);
    const idx = ranked.indexOf(uid);
    if (idx >= max) {
      const u = infos[ids.indexOf(uid)] || {};
      if (!u.multiAllowed && !u.multiBlocked) {
        await db.ref('/').update({ [`users/${uid}/multiBlocked`]: true, [`users/${uid}/multiBlockedAt`]: now });
        invalidateUser(uid);
        await require('../services/telegramService').notify('newUser', `🚫 Akun kembar diblokir: ${u.name || uid} (@${u.username || '-'}) — perangkat sudah punya ${max} akun`, { key: 'multi-' + uid, cooldownMs: 24 * 3600 * 1000 });
      }
    }
  }
  return res.json({ success: true });
}

// ─── Referral ────────────────────────────────────────────────
async function getReferral(req, res) {
  const db = getDb();
  const uid = req.user.uid;
  const [me, list, bonus] = await Promise.all([db.ref(`users/${uid}`).once('value'), db.ref(`referrals/${uid}`).once('value'), readBonus(db)]);
  const u = me.val() || {};
  return res.json({ success: true, data: { code: u.username || '', count: list.numChildren(), max: refCap(u.role), bonus, ownerBonus: u.role === 'premium' ? bonus * PREMIUM_REF_MULT : bonus, premium: u.role === 'premium', referredBy: u.referredBy || null, canApply: !u.referredBy && Date.now() - (u.createdAt || 0) <= NEW_ACCOUNT_DAYS * 86400000 } });
}

async function addLimitBonus(db, uid, add, fallback) {
  await db.ref(`users/${uid}/dailyLimit`).transaction((v) => (typeof v === 'number' ? v : fallback) + add);
}

async function applyReferral(req, res) {
  const db = getDb();
  const uid = req.user.uid;
  const code = String((req.body && req.body.code) || '').toLowerCase().trim().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(code)) return fail(res, 400, 'Kode referral tidak valid');
  const bonus = await readBonus(db);
  if (!bonus) return fail(res, 400, 'Program referral sedang tidak aktif');

  const me = (await db.ref(`users/${uid}`).once('value')).val();
  if (!me) return fail(res, 404, 'Profil tidak ditemukan');
  if (me.referredBy) return fail(res, 409, 'Kamu sudah pernah memakai kode referral');
  if (Date.now() - (me.createdAt || 0) > NEW_ACCOUNT_DAYS * 86400000) return fail(res, 400, `Kode referral hanya bisa dipakai maksimal ${NEW_ACCOUNT_DAYS} hari setelah daftar`);

  const refUid = (await db.ref(`usernames/${code}/uid`).once('value')).val();
  if (!refUid) return fail(res, 404, 'Kode referral tidak ditemukan');
  if (refUid === uid) return fail(res, 400, 'Tidak bisa memakai kode sendiri');
  const refUser = (await db.ref(`users/${refUid}`).once('value')).val();
  if (!refUser || refUser.status === 'banned') return fail(res, 404, 'Kode referral tidak ditemukan');
  if ((await db.ref(`referrals/${refUid}`).once('value')).numChildren() >= refCap(refUser.role)) return fail(res, 400, 'Kode ini sudah mencapai batas referral');

  // Anti akun kembar: perangkat/IP yang sama dengan pemilik kode -> ditolak. Perangkat belum terdeteksi -> minta coba lagi.
  const [m1, m2] = await Promise.all([db.ref(`userMeta/${uid}`).once('value'), db.ref(`userMeta/${refUid}`).once('value')]);
  const a = m1.val(), b = m2.val();
  if (!a || !a.did) return fail(res, 409, 'Perangkat belum terverifikasi, muat ulang halaman lalu coba lagi');
  if (b && (b.did === a.did || b.ip === a.ip)) return fail(res, 409, 'Referral ditolak: akun terdeteksi dari perangkat/jaringan yang sama');

  // Klaim atomik: hanya satu kali per akun
  const claim = await db.ref(`users/${uid}/referredBy`).transaction((v) => (v ? undefined : refUid));
  if (!claim.committed) return fail(res, 409, 'Kamu sudah pernah memakai kode referral');
  const fallback = await getDefaultLimit();
  await addLimitBonus(db, uid, bonus, fallback);
  const refBonus = refUser.role === 'premium' ? bonus * PREMIUM_REF_MULT : bonus;
  await addLimitBonus(db, refUid, refBonus, fallback);
  if (refUser.role === 'premium') { try { await require('../services/levelService').award(db, refUid, 'bonus', { amount: PREMIUM_REF_XP }); } catch (e) { /* XP opsional */ } }
  await db.ref(`referrals/${refUid}/${uid}`).set(Date.now());
  return res.json({ success: true, message: `Berhasil! Kamu dan @${code} masing-masing dapat +${bonus} limit harian.`, data: { bonus } });
}

// ─── Langganan push ──────────────────────────────────────────
async function getPushKey(req, res) {
  return res.json({ success: true, data: { enabled: push.configured(), key: push.publicKey() } });
}
async function subscribePush(req, res) {
  const s = req.body && req.body.subscription;
  if (!push.configured()) return fail(res, 503, 'Push belum diaktifkan di server');
  if (!s || !push.validEndpoint(s.endpoint) || !s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string' || s.keys.p256dh.length > 120 || s.keys.auth.length > 40) return fail(res, 400, 'Langganan tidak valid');
  const db = getDb();
  const cur = await db.ref(`pushSubs/${req.user.uid}`).once('value');
  if (cur.numChildren() >= 8 && !cur.child(push.subKey(s.endpoint)).exists()) return fail(res, 400, 'Terlalu banyak perangkat terdaftar');
  await db.ref(`pushSubs/${req.user.uid}/${push.subKey(s.endpoint)}`).set({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, ts: Date.now() });
  return res.json({ success: true });
}
async function unsubscribePush(req, res) {
  const endpoint = String((req.body && req.body.endpoint) || '');
  if (endpoint) await getDb().ref(`pushSubs/${req.user.uid}/${push.subKey(endpoint)}`).remove();
  return res.json({ success: true });
}

module.exports = { postDevice, getReferral, applyReferral, getPushKey, subscribePush, unsubscribePush, readBonus };
