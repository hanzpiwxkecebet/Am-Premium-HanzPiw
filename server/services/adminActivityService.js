/**
 * adminActivityService — ranking admin paling rajin di website.
 * Hitungan harian per staf di adminActivity/{YYYY-MM-DD WIB}/{uid} = { act, chat, login }:
 *   act   = aksi di panel admin (setiap logAction)
 *   chat  = pesan di chat komunitas
 *   login = 1 kalau hari itu login (jadi hitungannya jumlah HARI login)
 * Skor = aksi x 3 + pesan x 1 + hari login x 5. Dihitung mulai fitur ini aktif.
 */
const { getDb } = require('../config/firebase');

const STAFF = ['moderator', 'admin', 'manager', 'righthand', 'owner'];
const PERIODS = { week: 7, month: 30, all: 0 };
const dayKey = (ms = Date.now()) => new Date(ms + 7 * 3600 * 1000).toISOString().substring(0, 10);

function bump(uid, role, kind) {
  if (!uid || uid === 'bot' || uid === 'system' || !STAFF.includes(role)) return Promise.resolve();
  const ref = getDb().ref(`adminActivity/${dayKey()}/${uid}/${kind}`);
  const p = kind === 'login' ? ref.set(1) : ref.transaction((n) => (Number(n) || 0) + 1);
  return Promise.resolve(p).catch(() => {});
}

// Staf yang sesi loginnya masih aktif tidak memanggil /login-method lagi. Tandai "hari login" dari aktivitas
// pertama mereka tiap hari (cukup 1 tulis per staf per hari per instance, in-memory).
const seenToday = new Map();
function seen(uid, role) {
  if (!uid || !STAFF.includes(role)) return Promise.resolve();
  const d = dayKey();
  if (seenToday.get(uid) === d) return Promise.resolve();
  if (seenToday.size > 500) seenToday.clear();
  seenToday.set(uid, d);
  return bump(uid, role, 'login');
}

const score = (r) => r.act * 3 + r.chat + r.loginDays * 5;

async function ranking(period = 'week', limit = 10) {
  const db = getDb();
  const days = PERIODS[period] === undefined ? 7 : PERIODS[period];
  const cutoff = days ? dayKey(Date.now() - (days - 1) * 86400000) : '';
  const raw = (await db.ref('adminActivity').once('value')).val() || {};
  const sum = {};
  for (const [day, byUid] of Object.entries(raw)) {
    if (cutoff && day < cutoff) continue;
    for (const [uid, v] of Object.entries(byUid || {})) {
      const r = (sum[uid] = sum[uid] || { act: 0, chat: 0, loginDays: 0 });
      r.act += Number(v.act) || 0;
      r.chat += Number(v.chat) || 0;
      if (v.login) r.loginDays += 1;
    }
  }
  const uids = Object.keys(sum);
  const users = await Promise.all(uids.map((uid) => db.ref(`users/${uid}`).once('value').then((s) => s.val()).catch(() => null)));
  const out = [];
  uids.forEach((uid, i) => {
    const u = users[i];
    if (!u || !STAFF.includes(u.role)) return; // sudah bukan staf
    const r = sum[uid];
    out.push({ uid, name: u.name || u.username || 'Admin', username: u.username || '', role: u.role, act: r.act, chat: r.chat, loginDays: r.loginDays, score: score(r) });
  });
  out.sort((a, b) => b.score - a.score || b.act - a.act);
  return out.filter((r) => r.score > 0).slice(0, limit).map((r, i) => ({ ...r, rank: i + 1 }));
}

module.exports = { bump, seen, ranking, STAFF, PERIODS, dayKey };
