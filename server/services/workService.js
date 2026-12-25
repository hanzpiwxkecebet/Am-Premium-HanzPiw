/**
 * workService — Papan Kerja Admin.
 * Kerja admin dihitung otomatis dari aksi nyata, per hari (WIB), di adminWork/{YYYY-MM-DD}/{uid} = { email, song, request }:
 *   email   = jumlah email sistem yang ditambahkan
 *   song    = jumlah lagu yang diupload
 *   request = jumlah permintaan user (request lagu / laporan email) yang diselesaikan
 * Target harian sama untuk semua staf (system/workTarget). 0 = jenis kerja itu tidak dihitung.
 * Antrean permintaan user ada di workQueue/{id}.
 * Owner tidak ikut dihitung (dia yang memberi target).
 */
const { getDb } = require('../config/firebase');

const WORKERS = ['moderator', 'admin', 'manager', 'righthand', 'owner'];
const KINDS = ['email', 'song', 'request'];
const DEFAULT_TARGET = { email: 20, song: 2, request: 3 };
const LEVEL = { moderator: 2, admin: 3, manager: 4, righthand: 5, owner: 6 };
const DONE_KEEP_MS = 7 * 86400000;
const dayKey = (ms = Date.now()) => new Date(ms + 7 * 3600 * 1000).toISOString().substring(0, 10);

async function getTarget(db = getDb()) {
  const v = (await db.ref('system/workTarget').once('value')).val() || {};
  const out = {};
  for (const k of KINDS) out[k] = Number.isInteger(v[k]) && v[k] >= 0 && v[k] <= 1000 ? v[k] : DEFAULT_TARGET[k];
  return out;
}

async function setTarget(input, db = getDb()) {
  const out = {};
  for (const k of KINDS) {
    const n = Number(input && input[k]);
    if (!Number.isInteger(n) || n < 0 || n > 1000) return { error: 'Target harus angka bulat 0-1000' };
    out[k] = n;
  }
  await db.ref('system/workTarget').set(out);
  return { target: out };
}

async function credit(uid, role, kind, n = 1) {
  if (!uid || !WORKERS.includes(role) || !KINDS.includes(kind) || !(n > 0)) return;
  try {
    await getDb().ref(`adminWork/${dayKey()}/${uid}/${kind}`).transaction((c) => (Number(c) || 0) + n);
  } catch (e) { /* penghitungan tidak boleh menggagalkan aksi utama */ }
}

// Persentase target hari itu: rata-rata min(1, jumlah/target) untuk jenis kerja yang punya target
function pctOf(counts, target) {
  const ks = KINDS.filter((k) => target[k] > 0);
  if (!ks.length) return 0;
  return Math.round((ks.reduce((a, k) => a + Math.min(1, (Number(counts && counts[k]) || 0) / target[k]), 0) / ks.length) * 100);
}
const zero = () => ({ email: 0, song: 0, request: 0 });

async function enqueue(item, db = getDb()) {
  const key = item.key ? String(item.key) : '';
  const snap = await db.ref('workQueue').once('value');
  let dup = null;
  snap.forEach((c) => { const v = c.val(); if (key && v.key === key && v.status !== 'done') dup = { id: c.key, ...v }; });
  if (dup) {
    await db.ref(`workQueue/${dup.id}`).update({ count: (Number(dup.count) || 1) + 1, lastAt: Date.now(), ...(item.priority ? { priority: true } : {}) });
    return { id: dup.id, merged: true };
  }
  const ref = db.ref('workQueue').push();
  await ref.set({
    type: item.type, title: String(item.title || '').slice(0, 120), detail: String(item.detail || '').slice(0, 200),
    uid: item.uid || '', username: String(item.username || '').slice(0, 30), key, emailId: item.emailId || null,
    count: 1, at: Date.now(), status: 'open', ...(item.priority ? { priority: true } : {}),
  });
  return { id: ref.key, merged: false };
}

async function readQueue(db = getDb()) {
  const raw = (await db.ref('workQueue').once('value')).val() || {};
  const now = Date.now(), stale = {};
  const list = [];
  for (const [id, v] of Object.entries(raw)) {
    if (v.status === 'done' && now - (v.doneAt || 0) > DONE_KEEP_MS) { stale[`workQueue/${id}`] = null; continue; }
    list.push({ id, ...v });
  }
  if (Object.keys(stale).length) db.ref('/').update(stale).catch(() => {});
  return list;
}

async function staffList(db = getDb()) {
  const out = [];
  for (const role of WORKERS) {
    const snap = await db.ref('users').orderByChild('role').equalTo(role).once('value');
    snap.forEach((c) => { const u = c.val() || {}; out.push({ uid: c.key, name: u.name || u.username || 'Admin', username: u.username || '', role, suspended: u.status === 'suspended' }); });
  }
  return out.filter((s) => !s.suspended);
}

async function board(uid, role, db = getDb()) {
  const target = await getTarget(db);
  const today = dayKey();
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(dayKey(Date.now() - i * 86400000));
  const raw = (await db.ref('adminWork').once('value')).val() || {};
  const staff = await staffList(db);
  const rows = staff.map((s) => {
    const week = zero();
    let score = 0, met = 0;
    for (const d of days) {
      const c = (raw[d] || {})[s.uid] || {};
      for (const k of KINDS) week[k] += Number(c[k]) || 0;
      const p = pctOf(c, target);
      score += p;
      if (p >= 100) met++;
    }
    const t = (raw[today] || {})[s.uid] || {};
    return { ...s, today: { email: Number(t.email) || 0, song: Number(t.song) || 0, request: Number(t.request) || 0 }, week, pct: pctOf(t, target), met, score };
  });
  rows.sort((a, b) => b.score - a.score || b.pct - a.pct);
  rows.forEach((r, i) => { r.rank = i + 1; });
  const mine = rows.find((r) => r.uid === uid) || null;
  const queue = await readQueue(db);
  queue.sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || (a.at || 0) - (b.at || 0));   // permintaan Premium di atas
  return {
    target, day: today,
    me: mine ? { today: mine.today, week: mine.week, pct: mine.pct, met: mine.met, rank: mine.rank } : { today: zero(), week: zero(), pct: 0, met: 0, rank: null },
    board: rows,
    queue: {
      open: queue.filter((q) => q.status === 'open'),
      taken: queue.filter((q) => q.status === 'taken'),
      done: queue.filter((q) => q.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 10),
    },
    canTarget: role === 'owner' || role === 'righthand',
  };
}

async function take(id, actor, db = getDb()) {
  const snap = await db.ref(`workQueue/${id}`).once('value');
  const q = snap.val();
  if (!q) return { code: 404, error: 'Permintaan tidak ditemukan' };
  if (q.status === 'done') return { code: 409, error: 'Permintaan sudah selesai' };
  if (q.status === 'taken' && q.takenBy !== actor.uid) return { code: 409, error: `Sudah diambil ${q.takenName || 'admin lain'}` };
  await db.ref(`workQueue/${id}`).update({ status: 'taken', takenBy: actor.uid, takenName: actor.name || 'Admin', takenAt: Date.now() });
  return { ok: true };
}

async function release(id, actor, db = getDb()) {
  const q = (await db.ref(`workQueue/${id}`).once('value')).val();
  if (!q) return { code: 404, error: 'Permintaan tidak ditemukan' };
  if (q.status !== 'taken') return { code: 409, error: 'Permintaan tidak sedang diambil' };
  if (q.takenBy !== actor.uid && (LEVEL[actor.role] || 0) < LEVEL.manager) return { code: 403, error: 'Hanya yang mengambil (atau manager ke atas) yang bisa melepas' };
  await db.ref(`workQueue/${id}`).update({ status: 'open', takenBy: null, takenName: null, takenAt: null });
  return { ok: true };
}

async function finish(id, actor, { disableEmail = false } = {}, db = getDb()) {
  const q = (await db.ref(`workQueue/${id}`).once('value')).val();
  if (!q) return { code: 404, error: 'Permintaan tidak ditemukan' };
  if (q.status === 'done') return { code: 409, error: 'Permintaan sudah selesai' };
  if (q.status === 'taken' && q.takenBy !== actor.uid && (LEVEL[actor.role] || 0) < LEVEL.manager) return { code: 403, error: `Sedang dikerjakan ${q.takenName || 'admin lain'}` };
  const up = { status: 'done', doneBy: actor.uid, doneName: actor.name || 'Admin', doneAt: Date.now() };
  let disabled = false;
  if (q.type === 'email' && disableEmail && q.emailId) {
    const es = (await db.ref(`emails/${q.emailId}`).once('value')).val();
    if (es) {
      await db.ref(`emails/${q.emailId}`).update({ status: 'disabled', lockedBy: null, lockedAt: null, usedBy: null, usedAt: null });
      disabled = true;
    }
  }
  up.result = disabled ? 'email dinonaktifkan' : '';
  await db.ref(`workQueue/${id}`).update(up);
  await credit(actor.uid, actor.role, 'request', 1);
  return { ok: true, disabled, type: q.type, title: q.title };
}

module.exports = { WORKERS, KINDS, DEFAULT_TARGET, dayKey, getTarget, setTarget, credit, pctOf, enqueue, readQueue, board, take, release, finish };
