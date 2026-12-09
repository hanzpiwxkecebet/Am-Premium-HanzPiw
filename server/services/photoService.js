// Foto profil disimpan TERPISAH dari users/{uid}:
//   userPhotos/{uid}  = foto 256px (data URL, hingga ~150KB)
//   userThumbs/{uid}  = thumbnail 64px (hingga ~15KB, dipakai di daftar admin)
// Alasannya: node users/{uid} dibaca di setiap request terautentikasi dan dikirim penuh pada setiap transaksi
// (limit, statistik, redeem). Dengan foto di dalamnya, tiap operasi membawa ratusan KB.
// Data lama (foto masih di users/{uid}) dipindah otomatis saat profil dibuka.

async function getPhoto(db, uid) {
  const snap = await db.ref(`userPhotos/${uid}`).once('value');
  return snap.exists() ? String(snap.val() || '') : '';
}

async function setPhoto(db, uid, photoURL, photoThumb, anim) {
  const updates = {};
  updates[`userPhotos/${uid}`] = photoURL || null;
  updates[`userThumbs/${uid}`] = photoThumb || null;
  // PP bergerak (GIF / MP4): potongan file di userAnimData/{uid}/{i}, metadata kecil di userAnimMeta.
  // Ganti/hapus foto = animasi ikut diganti/dihapus.
  const n = anim ? chunkCount(anim.buf.length) : 0;
  updates[`userAnimData/${uid}`] = null;
  for (let i = 0; i < n; i++) updates[`userAnimData/${uid}/${i}`] = anim.buf.subarray(i * CHUNK, (i + 1) * CHUNK).toString('base64');
  updates[`userAnimMeta/${uid}`] = anim ? { t: anim.type, v: Date.now(), s: anim.buf.length, n } : null;
  updates[`userAnimUp/${uid}`] = null;
  // pastikan sisa data lama di node users ikut bersih
  updates[`users/${uid}/photoURL`] = null;
  updates[`users/${uid}/photoThumb`] = null;
  await db.ref('/').update(updates);
}

/** Pindahkan foto lama dari users/{uid} ke node terpisah. Mengembalikan { photoURL, photoThumb } yang berlaku. */
async function migrateLegacyPhoto(db, uid, userData) {
  const legacyMain = userData && typeof userData.photoURL === 'string' ? userData.photoURL : '';
  const legacyThumb = userData && typeof userData.photoThumb === 'string' ? userData.photoThumb : '';
  if (!legacyMain && !legacyThumb) return null;
  const updates = {};
  if (legacyMain) updates[`userPhotos/${uid}`] = legacyMain;
  if (legacyThumb) updates[`userThumbs/${uid}`] = legacyThumb;
  updates[`users/${uid}/photoURL`] = null;
  updates[`users/${uid}/photoThumb`] = null;
  await db.ref('/').update(updates);
  return { photoURL: legacyMain, photoThumb: legacyThumb };
}

/** Semua thumbnail sekaligus (untuk daftar user admin): { uid: dataUrl } */
async function getAllThumbs(db) {
  const snap = await db.ref('userThumbs').once('value');
  return snap.val() || {};
}

// ─── PP bergerak ────────────────────────────────────────────────────────────
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const PHOTO_MAX_LEN = 150000;
const THUMB_MAX_LEN = 15000;
const ANIM_MAX_BYTES = 5 * 1024 * 1024; // GIF dan MP4, maks 5MB (diunggah per potongan)
const CHUNK = 512 * 1024;
const chunkCount = (size) => Math.ceil(size / CHUNK);
const ID_RE = /^[A-Za-z0-9_-]{6,128}$/;

const animUrl = (uid, meta) => (meta && meta.t ? `/api/public/avatar/${uid}.${meta.t}?v=${meta.v || 0}` : '');
async function getAnimMeta(db, uid) {
  const v = (await db.ref(`userAnimMeta/${uid}`).once('value')).val();
  return v && (v.t === 'gif' || v.t === 'mp4') ? v : null;
}

/**
 * Validasi perubahan foto dari body { photoURL, photoThumb, anim?: { type } }.
 * Mengembalikan null (tidak ada perubahan foto) atau { main, thumb, animType|null }. Melempar Error berpesan siap tampil.
 * Berkas animasinya sendiri diunggah lebih dulu per potongan (startAnimUpload / putAnimChunk), lalu diambil lewat takeUploadedAnim.
 * Animasi wajib disertai foto diam (frame pertama) supaya semua tampilan lama tetap jalan.
 */
function validatePhotoChange(body, { allowMp4 = false } = {}) {
  const { photoURL, photoThumb, anim } = body || {};
  if (photoURL === undefined && photoThumb === undefined) return null;
  if (photoURL === '' && (photoThumb === '' || photoThumb === undefined)) return { main: '', thumb: '', animType: null };
  const okMain = typeof photoURL === 'string' && photoURL.length <= PHOTO_MAX_LEN && PHOTO_RE.test(photoURL);
  const okThumb = typeof photoThumb === 'string' && photoThumb.length <= THUMB_MAX_LEN && PHOTO_RE.test(photoThumb);
  if (!okMain || !okThumb) throw new Error('Foto tidak valid. Gunakan gambar JPG, PNG, atau WebP.');
  let animType = null;
  if (anim) {
    if (anim.type !== 'gif' && anim.type !== 'mp4') throw new Error('Jenis animasi tidak valid (GIF atau MP4)');
    if (anim.type === 'mp4' && !allowMp4) throw new Error('MP4 khusus owner. Pakai GIF.');
    animType = anim.type;
  }
  return { main: photoURL, thumb: photoThumb, animType };
}

// ─── Unggah animasi per potongan (muat di batas request Vercel) ─────────────
async function startAnimUpload(db, uid, type, size, { allowMp4 = false } = {}) {
  if (type !== 'gif' && type !== 'mp4') throw new Error('Jenis animasi tidak valid (GIF atau MP4)');
  if (type === 'mp4' && !allowMp4) throw new Error('MP4 khusus owner. Pakai GIF.');
  if (!Number.isInteger(size) || size < 32) throw new Error('File tidak valid');
  if (size > ANIM_MAX_BYTES) throw new Error(`File terlalu besar (maks ${Math.round(ANIM_MAX_BYTES / 1024 / 1024)} MB)`);
  await db.ref(`userAnimUp/${uid}`).set({ type, size, n: chunkCount(size), at: Date.now() });
  return { chunkSize: CHUNK, chunks: chunkCount(size) };
}

async function putAnimChunk(db, uid, index, data) {
  const up = (await db.ref(`userAnimUp/${uid}`).once('value')).val();
  if (!up || !up.n) throw new Error('Sesi unggah tidak ditemukan, ulangi');
  if (!Number.isInteger(index) || index < 0 || index >= up.n) throw new Error('Nomor potongan tidak valid');
  if (typeof data !== 'string' || data.length > CHUNK * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Error('Data potongan tidak valid');
  const want = index < up.n - 1 ? CHUNK : up.size - CHUNK * (up.n - 1);
  if (Buffer.from(data, 'base64').length !== want) throw new Error('Ukuran potongan tidak sesuai');
  await db.ref(`userAnimUp/${uid}/c/${index}`).set(data);
}

/** Gabungkan potongan yang sudah diunggah, periksa isinya (GIF/MP4 asli). Mengembalikan { type, buf }. */
async function takeUploadedAnim(db, uid, type) {
  const up = (await db.ref(`userAnimUp/${uid}`).once('value')).val();
  if (!up || up.type !== type) throw new Error('Berkas animasi belum diunggah, ulangi');
  const parts = [];
  for (let i = 0; i < up.n; i++) {
    const c = up.c && up.c[i];
    if (!c) throw new Error(`Potongan ${i + 1} belum terkirim, ulangi`);
    parts.push(Buffer.from(c, 'base64'));
  }
  const buf = Buffer.concat(parts);
  if (buf.length !== up.size) throw new Error('Ukuran file tidak cocok, ulangi');
  if (type === 'gif') {
    const head = buf.subarray(0, 6).toString('latin1');
    if (head !== 'GIF87a' && head !== 'GIF89a') throw new Error('Isi file bukan GIF');
  } else if (buf.length < 32 || buf.subarray(4, 8).toString('latin1') !== 'ftyp') {
    throw new Error('Isi file bukan MP4');
  }
  return { type, buf };
}

module.exports = { CHUNK, ANIM_MAX_BYTES, chunkCount, startAnimUpload, putAnimChunk, takeUploadedAnim, getPhoto, setPhoto, migrateLegacyPhoto, getAllThumbs, validatePhotoChange, getAnimMeta, animUrl, ID_RE };
