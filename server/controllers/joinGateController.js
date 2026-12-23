const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');
const jg = require('../services/joinGateService');

const userOf = async (db, req) => {
  const u = (await db.ref(`users/${req.user.uid}`).once('value')).val() || {};
  u.role = req.user.role;
  return u;
};
const out = (res, r) => res.status(r.status).json(r.status === 200 ? { success: true, message: r.message, data: r.data } : { success: false, message: r.message });

// Status untuk halaman Generator (user)
async function status(req, res) {
  const db = getDb();
  const st = await jg.evaluate(db, req.user.uid, await userOf(db, req), { force: req.query.force === '1' });
  return res.json({ success: true, data: { ...st, log: await jg.readLog(db, req.user.uid), donate: await jg.readDonate(db) } });
}
async function check(req, res) {
  const db = getDb();
  const user = await userOf(db, req);
  if (!user.joinPhone && user.role !== 'owner') return res.status(400).json({ success: false, message: 'Verifikasi nomor WhatsApp dulu' });
  const st = await jg.evaluate(db, req.user.uid, user, { force: true });
  if (!st.error && !st.exempt) {
    const miss = (st.items || []).filter((i) => i.required && i.member === false).map((i) => i.name);
    await jg.logClaim(db, req.user.uid, miss.length ? 'err' : 'ok', miss.length ? 'Pengecekan: kamu belum join ' + miss.join(', ') + '.' : 'Pengecekan: kamu sudah join semua grup wajib.');
  } else if (st.error) await jg.logClaim(db, req.user.uid, 'warn', 'Pengecekan gagal: ' + st.error);
  return res.json({ success: true, data: { ...st, log: await jg.readLog(db, req.user.uid) } });
}
async function claim(req, res) {
  const db = getDb();
  return out(res, await jg.startClaim(db, req.user.uid, await userOf(db, req)));
}

// Owner
async function adminGet(req, res) {
  return res.json({ success: true, data: { items: await jg.readItems(getDb()), max: jg.MAX_ITEMS, botConfigured: jg.configured(), botNumber: await jg.readBotNumber(getDb()), donateUrl: await jg.readDonate(getDb()), enabled: await jg.readEnabled(getDb()) } });
}
async function adminPut(req, res) {
  const db = getDb();
  let items;
  try { items = jg.cleanItems(req.body && req.body.items, await jg.readItems(db)); }
  catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message }); }
  let botNumber;
  try { if (req.body && req.body.botNumber !== undefined) botNumber = await jg.writeBotNumber(db, req.body.botNumber); } catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message }); }
  try { if (req.body && req.body.donateUrl !== undefined) await jg.writeDonate(db, req.body.donateUrl); } catch (e) { return res.status(e.status || 400).json({ success: false, message: e.message }); }
  if (req.body && req.body.enabled !== undefined) await jg.writeEnabled(db, req.body.enabled);
  await jg.writeItems(db, items);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'join_gate', summary: `Wajib join ${await jg.readEnabled(db) ? 'aktif' : 'NONAKTIF'}: ${items.length} item (${items.filter((i) => i.required).length} wajib)` }).catch(() => {});
  return res.json({ success: true, data: { items, botNumber: botNumber === undefined ? await jg.readBotNumber(db) : botNumber, donateUrl: await jg.readDonate(db), enabled: await jg.readEnabled(db) } });
}

// Owner: cari nomor yang sudah terverifikasi (nomor / nama / email / username)
async function adminPhones(req, res) {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase().substring(0, 60);
  const map = (await db.ref('joinPhones').once('value')).val() || {};
  let rows = Object.entries(map).map(([phone, uid]) => ({ phone, uid }));
  const total = rows.length;
  const digits = q.replace(/\D/g, '');
  const needUsers = q && !(digits && digits.length === q.replace(/[\s+-]/g, '').length);
  let users = null;
  if (needUsers) users = (await db.ref('users').once('value')).val() || {};
  if (q) {
    rows = needUsers
      ? rows.filter((r) => { const u = users[r.uid] || {}; return [u.username, u.email, u.name, r.uid].some((v) => String(v || '').toLowerCase().includes(q)); })
      : rows.filter((r) => r.phone.includes(digits));
  }
  const off = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const more = rows.length > off + Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const shown = rows.length;
  const lim = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 30));
  rows = rows.slice(off, off + lim);
  const list = await Promise.all(rows.map(async (r) => {
    const u = (users && users[r.uid]) || (await db.ref(`users/${r.uid}`).once('value')).val() || {};
    return { phone: r.phone, uid: r.uid, name: u.name || u.username || '', username: u.username || '', email: u.email || '', at: u.joinPhoneAt || null, cut: Number(u.joinPen && u.joinPen.cut) || 0, vUntil: Number(u.joinPen && u.joinPen.vUntil) || 0 };
  }));
  return res.json({ success: true, data: { total, shown, more, list } });
}

// Owner: hapus nomor terverifikasi (user bisa minta kode baru dan verifikasi nomor lain)
async function adminResetPhone(req, res) {
  const db = getDb();
  let uid = String((req.body && req.body.uid) || '').trim();
  let phone = String((req.body && req.body.phone) || '').replace(/\D/g, '');
  if (!uid && phone) uid = (await db.ref(`joinPhones/${phone}`).once('value')).val() || '';
  if (!uid) return res.status(404).json({ success: false, message: 'Nomor tidak ditemukan' });
  const user = (await db.ref(`users/${uid}`).once('value')).val() || {};
  phone = phone || user.joinPhone || '';
  if (phone) {
    const cur = (await db.ref(`joinPhones/${phone}`).once('value')).val();
    if (!cur || cur === uid) await db.ref(`joinPhones/${phone}`).remove();
  }
  await db.ref(`users/${uid}`).update({ joinPhone: null, joinPhoneAt: null, joinCheck: null });
  const code = (await db.ref(`joinClaimUid/${uid}`).once('value')).val();
  if (code) await jg.finishClaim(db, uid, code);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'join_gate', summary: `Reset nomor join user ${uid}` }).catch(() => {});
  return res.json({ success: true, message: 'Nomor direset' });
}

async function adminResetAll(req, res) {
  const r = await jg.resetAll(getDb());
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'join_gate', summary: `Reset semua nomor join (${r.phones} nomor)` }).catch(() => {});
  return res.json({ success: true, message: 'Semua nomor direset', data: r });
}

async function adminClearViolation(req, res) {
  const uid = String(req.params.uid || '');
  const u = (await getDb().ref(`users/${uid}`).once('value')).val();
  if (!u) return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
  await require('../services/joinPenaltyService').clearViolation(getDb(), uid);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'join_gate', targetUID: uid, targetUsername: u.username, summary: `Buka pelanggaran keluar-masuk grup: ${u.username}` }).catch(() => {});
  return res.json({ success: true, message: 'Pelanggaran dibuka' });
}

module.exports = { adminClearViolation, adminResetAll, status, check, claim, adminGet, adminPut, adminPhones, adminResetPhone };
