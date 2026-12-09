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
  // PP bergerak (GIF / MP4): file di userAnim, metadata kecil di userAnimMeta. Ganti/hapus foto = animasi ikut diganti/dihapus.
  const now = Date.now();
  updates[`userAnim/${uid}`] = anim ? { t: anim.type, d: anim.b64 } : null;
  updates[`userAnimMeta/${uid}`] = anim ? { t: anim.type, v: now, s: anim.bytes } : null;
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
const ANIM_RE = /^data:(image\/gif|video\/mp4);base64,([A-Za-z0-9+/]+=*)$/;
const GIF_MAX_BYTES = 900 * 1024;     // semua user
const MP4_MAX_BYTES = 2 * 1024 * 1024; // khusus owner
const ID_RE = /^[A-Za-z0-9_-]{6,128}$/;

const animUrl = (uid, meta) => (meta && meta.t ? `/api/public/avatar/${uid}.${meta.t}?v=${meta.v || 0}` : '');
async function getAnimMeta(db, uid) {
  const v = (await db.ref(`userAnimMeta/${uid}`).once('value')).val();
  return v && (v.t === 'gif' || v.t === 'mp4') ? v : null;
}

/**
 * Validasi perubahan foto dari body { photoURL, photoThumb, anim? }.
 * Mengembalikan null (tidak ada perubahan foto) atau { main, thumb, anim|null }. Melempar Error berpesan siap tampil.
 * allowMp4 = hanya owner. Animasi wajib disertai foto diam (frame pertama) supaya semua tampilan lama tetap jalan.
 */
function validatePhotoChange(body, { allowMp4 = false } = {}) {
  const { photoURL, photoThumb, anim } = body || {};
  if (photoURL === undefined && photoThumb === undefined) return null;
  if (photoURL === '' && (photoThumb === '' || photoThumb === undefined)) return { main: '', thumb: '', anim: null };
  const okMain = typeof photoURL === 'string' && photoURL.length <= PHOTO_MAX_LEN && PHOTO_RE.test(photoURL);
  const okThumb = typeof photoThumb === 'string' && photoThumb.length <= THUMB_MAX_LEN && PHOTO_RE.test(photoThumb);
  if (!okMain || !okThumb) throw new Error('Foto tidak valid. Gunakan gambar JPG, PNG, atau WebP.');
  let out = null;
  if (anim) {
    const m = typeof anim.data === 'string' ? ANIM_RE.exec(anim.data) : null;
    if (!m) throw new Error('File animasi tidak valid (GIF atau MP4)');
    const type = m[1] === 'image/gif' ? 'gif' : 'mp4';
    if (type === 'mp4' && !allowMp4) throw new Error('MP4 khusus owner. Pakai GIF.');
    const buf = Buffer.from(m[2], 'base64');
    if (type === 'gif') {
      if (buf.length > GIF_MAX_BYTES) throw new Error(`GIF terlalu besar (maks ${Math.round(GIF_MAX_BYTES / 1024)} KB)`);
      const head = buf.subarray(0, 6).toString('latin1');
      if (head !== 'GIF87a' && head !== 'GIF89a') throw new Error('Isi file bukan GIF');
    } else {
      if (buf.length > MP4_MAX_BYTES) throw new Error(`MP4 terlalu besar (maks ${Math.round(MP4_MAX_BYTES / 1024 / 1024)} MB)`);
      if (buf.length < 32 || buf.subarray(4, 8).toString('latin1') !== 'ftyp') throw new Error('Isi file bukan MP4');
    }
    out = { type, b64: m[2], bytes: buf.length };
  }
  return { main: photoURL, thumb: photoThumb, anim: out };
}

module.exports = { getPhoto, setPhoto, migrateLegacyPhoto, getAllThumbs, validatePhotoChange, getAnimMeta, animUrl, ID_RE };
