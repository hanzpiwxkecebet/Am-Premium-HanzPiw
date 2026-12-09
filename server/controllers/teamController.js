// Daftar "Tim AM Premium" yang tampil di Profile: owner memilih akun (admin/helper/dll) dan menulis tugasnya.
// Nama, role, dan foto selalu diambil dari akun aslinya, jadi ikut berubah kalau akunnya berubah.
const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');

const MAX_MEMBERS = 20;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const cleanTask = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/g, '').trim().substring(0, 40);
const ROLE_ORDER = { owner: 0, righthand: 1, manager: 2, admin: 3, moderator: 4 };

function cleanMembers(input) {
  const seen = new Set(); const out = [];
  (Array.isArray(input) ? input : []).forEach((m) => {
    const uid = String((m && m.uid) || '');
    if (!/^[A-Za-z0-9_-]{2,128}$/.test(uid) || seen.has(uid)) return;
    seen.add(uid); out.push({ uid, task: cleanTask(m.task) });
  });
  return out.slice(0, MAX_MEMBERS);
}

// Untuk semua user yang login
async function getTeam(req, res) {
  const db = getDb();
  const list = cleanMembers((await db.ref('system/team').once('value')).val());
  const rows = await Promise.all(list.map(async (m) => {
    const [u, th] = await Promise.all([db.ref(`users/${m.uid}`).once('value'), db.ref(`userThumbs/${m.uid}`).once('value')]);
    const x = u.val(); if (!x || x.status === 'suspended') return null;
    const thumb = th.val();
    return { name: x.name || x.username || 'User', username: x.username || '', role: x.role || 'user', task: m.task, photo: typeof thumb === 'string' && /^data:image\//.test(thumb) ? thumb : '' };
  }));
  return res.json({ success: true, data: rows.filter(Boolean) });
}

// Owner
async function adminGet(req, res) {
  const db = getDb();
  const list = cleanMembers((await db.ref('system/team').once('value')).val());
  return res.json({ success: true, data: { members: list } });
}
async function adminPut(req, res) {
  const db = getDb();
  const list = cleanMembers(req.body && req.body.members);
  for (const m of list) {
    if (!(await db.ref(`users/${m.uid}`).once('value')).exists()) return fail(res, 400, 'Salah satu akun tidak ditemukan');
  }
  await db.ref('system/team').set(list.length ? list : null);
  logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'team_list', summary: `Daftar tim diperbarui (${list.length} orang)` }).catch(() => {});
  return res.json({ success: true, data: { members: list } });
}

module.exports = { getTeam, adminGet, adminPut, cleanMembers, ROLE_ORDER, MAX_MEMBERS };
