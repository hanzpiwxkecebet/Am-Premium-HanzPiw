/**
 * botController — API khusus bot WhatsApp owner untuk mengatur akses menu staf.
 * Autentikasi: header x-api-key = env BOT_API_KEY (tanpa BOT_API_KEY, semua endpoint menolak).
 */
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { invalidateUser } = require('../middleware/auth');
const { logAction } = require('../services/auditService');
const access = require('../services/accessService');

const HITS = [];
function limited() {
  const now = Date.now();
  while (HITS.length && now - HITS[0] > 60000) HITS.shift();
  if (HITS.length >= 120) return true;
  HITS.push(now);
  return false;
}

function botAuth(req, res, next) {
  const want = String(process.env.BOT_API_KEY || '');
  if (!want) return res.status(503).json({ success: false, message: 'BOT_API_KEY belum diisi di server' });
  const given = req.headers['x-api-key'];
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  if (typeof given !== 'string' || !crypto.timingSafeEqual(h(given), h(want))) {
    return res.status(401).json({ success: false, message: 'Kunci salah' });
  }
  if (limited()) return res.status(429).json({ success: false, message: 'Terlalu sering' });
  next();
}

const fail = (res, code, message) => res.status(code).json({ success: false, message });

async function findUser(raw) {
  const username = String(raw || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) return { error: 'Username tidak valid' };
  const db = getDb();
  const s = (await db.ref(`usernames/${username}`).once('value')).val();
  const uid = s && (s.uid || (typeof s === 'string' ? s : null));
  if (!uid) return { error: `Username "${username}" tidak ditemukan` };
  const u = (await db.ref(`users/${uid}`).once('value')).val();
  if (!u) return { error: 'Akun tidak ditemukan' };
  return { uid, username, user: u };
}

const view = (uid, username, u) => ({
  uid, username, name: u.name || username, role: u.role || 'user',
  staff: access.isStaffRole(u.role),
  custom: !!(u.menuAccess && typeof u.menuAccess === 'object'),
  access: access.effective(u.role, u.menuAccess),
});

async function menus(req, res) {
  return res.json({ success: true, data: access.MENUS.map(({ id, label }) => ({ id, label })) });
}

async function getAccess(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  return res.json({ success: true, data: view(f.uid, f.username, f.user) });
}

// body: { toggle:[ids] } | { set:{id:bool} } | { all:true|false } | { reset:true } (kembali ikut role)
async function putAccess(req, res) {
  const f = await findUser(req.params.username);
  if (f.error) return fail(res, 404, f.error);
  const u = f.user;
  if (u.role === 'owner') return fail(res, 400, 'Owner selalu punya akses penuh');
  if (!access.isStaffRole(u.role)) return fail(res, 400, `@${f.username} bukan staf (role: ${u.role || 'user'}). Jadikan moderator/admin/manager dulu.`);

  const b = req.body || {};
  const db = getDb();
  if (b.reset === true) {
    await db.ref(`users/${f.uid}/menuAccess`).remove();
    u.menuAccess = null;
  } else {
    const cur = access.effective(u.role, u.menuAccess);
    if (Array.isArray(b.toggle)) {
      for (const id of b.toggle) if (access.MENU_IDS.includes(id)) cur[id] = !cur[id];
    }
    if (b.set && typeof b.set === 'object') {
      for (const id of access.MENU_IDS) if (typeof b.set[id] === 'boolean') cur[id] = b.set[id];
    }
    if (typeof b.all === 'boolean') for (const id of access.MENU_IDS) cur[id] = b.all;
    u.menuAccess = access.sanitize(cur);
    await db.ref(`users/${f.uid}/menuAccess`).set(u.menuAccess);
  }
  invalidateUser(f.uid);
  await logAction({ actorUID: 'bot', actorRole: 'owner', action: 'update_menu_access', targetUID: f.uid, targetUsername: f.username, summary: `Akses menu @${f.username}: ${access.MENU_IDS.filter((id) => access.effective(u.role, u.menuAccess)[id]).join(', ') || 'tidak ada'}` }).catch(() => {});
  return res.json({ success: true, data: view(f.uid, f.username, u) });
}

async function staff(req, res) {
  const db = getDb();
  const out = [];
  for (const role of access.STAFF) {
    const snap = await db.ref('users').orderByChild('role').equalTo(role).once('value');
    snap.forEach((c) => { const u = c.val(); if (u && u.username) out.push(view(c.key, u.username, u)); });
  }
  out.sort((a, b) => a.username.localeCompare(b.username));
  return res.json({ success: true, data: out.slice(0, 100) });
}

module.exports = { botAuth, menus, getAccess, putAccess, staff };
