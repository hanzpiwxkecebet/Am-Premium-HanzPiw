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

// Akun yang dihitung untuk batas perangkat (pure function: dipakai sync per-perangkat dan sapu massal)
function eligibleOf(ids, users) {
  const out = [];
  for (const id of ids) {
    const u = users[id];
    if (!u || EXEMPT_ROLES.includes(u.role) || u.multiAllowed || u.status === 'banned') continue;
    if (u.status === 'suspended' && !u.multiBlocked) continue;          // suspend manual: bukan bagian dari hitungan
    out.push({ id, u });
  }
  return out;
}
const suspendPaths = (uid, now) => ({
  [`users/${uid}/status`]: 'suspended', [`users/${uid}/multiBlocked`]: true, [`users/${uid}/multiBlockedAt`]: now,
  [`users/${uid}/suspendedBy`]: 'dupe', [`users/${uid}/multiAllowed`]: null,
});

/** Evaluasi satu perangkat. Mengembalikan daftar akun yang baru disuspend. */
async function evaluateDevice(db, did, max, now = Date.now()) {
  if (!(max > 0)) return [];
  const links = (await db.ref(`deviceLinks/${did}`).once('value')).val() || {};
  const ids = Object.keys(links);
  if (ids.length <= max) return [];
  const users = {};
  await Promise.all(ids.map((id) => db.ref(`users/${id}`).once('value').then((x) => { users[id] = x.val(); }).catch(() => {})));
  const eligible = eligibleOf(ids, users);
  if (eligible.length <= max) return [];
  const out = [];
  for (const { id, u } of eligible) {
    if (u.multiBlocked && u.status === 'suspended') continue;           // sudah ditangani
    await suspendDupe(db, id, now);
    out.push({ uid: id, name: u.name || id, username: u.username || '' });
  }
  return out;
}

/** Sapu semua perangkat (untuk akun kembar yang terdeteksi sebelum aturan ini). Dihitung di memori, ditulis per kelompok. */
async function sweepAll(db, now = Date.now()) {
  const max = await readMax(db);
  if (!(max > 0)) return { max, devices: 0, suspended: [] };
  const [linksSnap, usersSnap] = await Promise.all([db.ref('deviceLinks').once('value'), db.ref('users').once('value')]);
  const all = linksSnap.val() || {}, users = usersSnap.val() || {};
  const picked = new Map();
  let devices = 0;
  for (const did of Object.keys(all)) {
    const ids = Object.keys(all[did] || {});
    if (ids.length <= max) continue;
    const eligible = eligibleOf(ids, users);
    if (eligible.length <= max) continue;
    devices++;
    for (const { id, u } of eligible) if (!(u.multiBlocked && u.status === 'suspended')) picked.set(id, u);
  }
  // akun yang dulu hanya diberi penanda blokir (belum berstatus suspended) ikut dipindah
  for (const [uid, u] of Object.entries(users)) {
    if (u && u.multiBlocked && !u.multiAllowed && u.status !== 'suspended' && u.status !== 'banned' && !EXEMPT_ROLES.includes(u.role)) picked.set(uid, u);
  }
  const suspended = [];
  const entries = [...picked.entries()];
  for (let i = 0; i < entries.length; i += 60) {
    const up = {};
    for (const [uid, u] of entries.slice(i, i + 60)) { Object.assign(up, suspendPaths(uid, now)); suspended.push({ uid, name: u.name || uid, username: u.username || '' }); }
    await db.ref('/').update(up);
  }
  suspended.forEach((x) => inv(x.uid));
  return { max, devices, suspended };
}

module.exports = { EXEMPT_ROLES, readMax, suspendDupe, releaseDupe, evaluateDevice, sweepAll };
