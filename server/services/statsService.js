// Statistik harian (WIB) untuk dashboard owner: statsDaily/{YYYY-MM-DD}/{ok, fail, newUsers, limitOut, active/{uid}}
const { getDb } = require('../config/firebase');
const { getTodayJakarta } = require('./limitService');

const seen = new Set();   // "hari:uid" yang sudah ditandai aktif di instance ini (hemat tulis)

async function bump(field, delta = 1) {
  try {
    await getDb().ref(`statsDaily/${getTodayJakarta()}/${field}`).transaction((v) => (v || 0) + delta);
  } catch (e) { console.warn('[stats] gagal bump', field, e.message); }
}

async function markActive(uid) {
  if (!uid) return;
  const day = getTodayJakarta();
  const k = `${day}:${uid}`;
  if (seen.has(k)) return;
  if (seen.size > 5000) seen.clear();
  seen.add(k);
  try { await getDb().ref(`statsDaily/${day}/active/${uid}`).set(true); } catch (e) { seen.delete(k); }
}

function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(Date.now() - i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }));
  return out;
}

async function readDaily(days = 14) {
  const n = Math.max(1, Math.min(60, Number(days) || 14));
  const keys = lastDays(n);
  const db = getDb();
  const snaps = await Promise.all(keys.map((d) => db.ref(`statsDaily/${d}`).once('value')));
  return keys.map((d, i) => {
    const v = snaps[i].val() || {};
    const ok = v.ok || 0, fail = v.fail || 0;
    return { day: d, ok, fail, total: ok + fail, successRate: ok + fail ? Math.round(ok * 100 / (ok + fail)) : null, revenue: v.revenue || 0, newUsers: v.newUsers || 0, limitOut: v.limitOut || 0, active: v.active ? Object.keys(v.active).length : 0, users: v.users || null };
  });
}

module.exports = { bump, markActive, readDaily, lastDays };
