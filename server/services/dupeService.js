// Akun kembar (1 HP 1 akun). Perangkat yang dipakai lebih dari `max` akun: SEMUA akun di perangkat itu
// (termasuk yang paling lama) langsung berstatus SUSPENDED, bukan hanya akun baru.
// Owner dan Tangan Kanan dikecualikan; akun yang diizinkan manual (multiAllowed), akun banned, dan akun yang
// sudah di-suspend manual oleh admin tidak ikut dihitung.
const EXEMPT_ROLES = ['owner', 'righthand'];
const DEFAULT_MAX = 1;

async function readMax(db) {
  const raw = (await db.ref('system/maxAccountsPerDevice').once('value')).val();
  return raw === null || raw === undefined ? DEFAULT_MAX : Number(raw) || 0;
}

const inv = (uid) => { try { require('../middleware/auth').invalidateUser(uid); } catch (e) { /* abaikan */ } };

/** Tandai akun sebagai suspend karena kembar (dengan penanda supaya bisa dibedakan dari suspend manual). */
async function suspendDupe(db, uid, now = Date.now()) {
  await db.ref('/').update({
    [`users/${uid}/status`]: 'suspended',
    [`users/${uid}/multiBlocked`]: true,
    [`users/${uid}/multiBlockedAt`]: now,
    [`users/${uid}/suspendedBy`]: 'dupe',
    [`users/${uid}/multiAllowed`]: null,
  });
  inv(uid);
}

/** Buka akun kembar: aktif lagi dan diizinkan (sinkron perangkat berikutnya tidak memblokirnya lagi). */
async function releaseDupe(db, uid) {
  const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
  const up = { [`users/${uid}/multiBlocked`]: null, [`users/${uid}/multiBlockedAt`]: null, [`users/${uid}/multiAllowed`]: true, [`users/${uid}/suspendedBy`]: null };
  if (u.suspendedBy === 'dupe' || u.multiBlocked) up[`users/${uid}/status`] = 'active';   // suspend manual lain tidak disentuh
  await db.ref('/').update(up);
  inv(uid);
}

/** Evaluasi satu perangkat. Mengembalikan daftar akun yang baru disuspend. */
async function evaluateDevice(db, did, max, now = Date.now()) {
  if (!(max > 0)) return [];
  const links = (await db.ref(`deviceLinks/${did}`).once('value')).val() || {};
  const ids = Object.keys(links);
  if (ids.length <= max) return [];
  const infos = await Promise.all(ids.map((id) => db.ref(`users/${id}`).once('value').then((x) => x.val()).catch(() => null)));
  const eligible = [];
  ids.forEach((id, i) => {
    const u = infos[i];
    if (!u || EXEMPT_ROLES.includes(u.role) || u.multiAllowed || u.status === 'banned') return;
    if (u.status === 'suspended' && !u.multiBlocked) return;            // suspend manual: bukan bagian dari hitungan
    eligible.push({ id, u });
  });
  if (eligible.length <= max) return [];
  const out = [];
  for (const { id, u } of eligible) {
    if (u.multiBlocked && u.status === 'suspended') continue;           // sudah ditangani
    await suspendDupe(db, id, now);
    out.push({ uid: id, name: u.name || id, username: u.username || '' });
  }
  return out;
}

/** Sapu semua perangkat (untuk akun kembar yang terdeteksi sebelum aturan ini). */
async function sweepAll(db, now = Date.now()) {
  const max = await readMax(db);
  if (!(max > 0)) return { max, devices: 0, suspended: [] };
  const all = (await db.ref('deviceLinks').once('value')).val() || {};
  const suspended = [];
  let devices = 0;
  for (const did of Object.keys(all)) {
    if (Object.keys(all[did] || {}).length <= max) continue;
    devices++;
    suspended.push(...(await evaluateDevice(db, did, max, now)));
  }
  // akun yang dulu hanya diberi penanda blokir (belum berstatus suspended) ikut dipindah
  const users = (await db.ref('users').once('value')).val() || {};
  for (const [uid, u] of Object.entries(users)) {
    if (u && u.multiBlocked && !u.multiAllowed && u.status !== 'suspended' && u.status !== 'banned' && !EXEMPT_ROLES.includes(u.role)) {
      await suspendDupe(db, uid, now);
      suspended.push({ uid, name: u.name || uid, username: u.username || '' });
    }
  }
  return { max, devices, suspended };
}

module.exports = { EXEMPT_ROLES, readMax, suspendDupe, releaseDupe, evaluateDevice, sweepAll };
