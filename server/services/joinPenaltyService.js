// Pengurangan limit karena keluar dari grup wajib join.
//  - Berlaku untuk user yang SUDAH pernah lolos verifikasi (joinVerifiedAt). Sebelum lolos pertama kali, tetap terkunci seperti biasa.
//  - Keluar dari N grup wajib = limit harian dikurangi 2 x N. Kembali join = pengurangan hilang (dihitung ulang dari keanggotaan saat ini).
//  - Terlalu sering keluar (LEAVE_LIMIT kali dalam LEAVE_WINDOW_MS) = pelanggaran VIOLATION_MS: limit jadi 1, join lagi tidak menambah limit
//    sampai waktunya habis atau dibuka owner.
const CUT_PER_GROUP = 2;
const LEAVE_LIMIT = 3;
const LEAVE_WINDOW_MS = 24 * 3600 * 1000;
const VIOLATION_MS = 14 * 24 * 3600 * 1000;

// Sudah pernah lolos? User lama (sebelum fitur ini) belum punya joinVerifiedAt: yang punya nomor terverifikasi dan pernah memakai generator dianggap sudah lolos.
const isVerified = (user) => !!(user && (user.joinVerifiedAt || (user.joinPhone && Number(user.totalUsage) > 0)));

const logJoin = (...a) => require('./joinGateService').logClaim(...a);

/**
 * Dipanggil setiap selesai cek keanggotaan (hasil nyata dari bot, bukan cache).
 * res: { [itemId]: true|false|null }. Mengembalikan ringkasan { cut, missing, violationUntil }.
 */
async function apply(db, uid, user, items, res, ok) {
  const now = Date.now();
  if (!isVerified(user)) {
    if (ok) await db.ref(`users/${uid}`).update({ joinVerifiedAt: now, joinPen: null });
    return { cut: 0, missing: 0, violationUntil: 0 };
  }
  if (!user.joinVerifiedAt) await db.ref(`users/${uid}`).update({ joinVerifiedAt: now });
  const groups = items.filter((i) => i.required && i.type === 'group');
  const left = groups.filter((i) => res[i.id] === false);
  const missingNow = left.length;
  const pen = user.joinPen || {};
  let leaves = (Array.isArray(pen.leaves) ? pen.leaves : []).filter((t) => now - t < LEAVE_WINDOW_MS);
  let vUntil = Number(pen.vUntil) || 0;
  let ended = false;
  if (vUntil && vUntil <= now) { vUntil = 0; leaves = []; ended = true; }
  const prev = Number(pen.missing) || 0;
  for (let k = prev; k < missingNow; k++) leaves.push(now);
  let started = false;
  if (!vUntil && leaves.length >= LEAVE_LIMIT) { vUntil = now + VIOLATION_MS; started = true; }
  const cut = missingNow * CUT_PER_GROUP;
  const next = { cut, missing: missingNow, leaves, vUntil: vUntil || null };
  const same = prev === missingNow && !started && !ended && JSON.stringify(pen.leaves || []) === JSON.stringify(leaves) && (Number(pen.vUntil) || 0) === vUntil;
  if (!same) {
    await db.ref(`users/${uid}/joinPen`).set(next);
    if (started) await logJoin(db, uid, 'err', 'Pelanggaran: terlalu sering keluar masuk grup. Limit kamu jadi 1 selama 14 hari (join lagi tidak menambah limit sampai waktunya habis).');
    else if (missingNow > prev) await logJoin(db, uid, 'warn', `Limit kamu dikurangi ${cut} karena keluar dari grup: ${left.map((i) => i.name).join(', ')}. Join lagi untuk mengembalikannya.`);
    else if (missingNow < prev) {
      if (vUntil) await logJoin(db, uid, 'warn', 'Kamu sudah join lagi, tapi limit belum kembali karena masih dalam masa pelanggaran.');
      else await logJoin(db, uid, 'ok', missingNow ? `Sebagian limit dikembalikan. Masih belum join: ${left.map((i) => i.name).join(', ')}.` : 'Limit kamu dikembalikan karena sudah join lagi.');
    } else if (ended) await logJoin(db, uid, 'ok', 'Masa pelanggaran selesai.');
  }
  return { cut, missing: missingNow, violationUntil: vUntil || 0 };
}

/** Owner membuka pelanggaran: limit kembali dihitung dari keanggotaan saja. */
async function clearViolation(db, uid) {
  await db.ref(`users/${uid}/joinPen`).update({ vUntil: null, leaves: null });
  await logJoin(db, uid, 'ok', 'Pelanggaran dibuka oleh owner.');
}

module.exports = { isVerified, CUT_PER_GROUP, LEAVE_LIMIT, LEAVE_WINDOW_MS, VIOLATION_MS, apply, clearViolation };
