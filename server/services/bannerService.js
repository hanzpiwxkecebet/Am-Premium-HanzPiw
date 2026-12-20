// Banner profil (video/gambar di kartu profil). Tiap user bebas mengubahnya:
//   - unggah MP4 (maks 4 MB, per potongan seperti PP bergerak): userBannerData/{uid}/{i}, userBannerMeta/{uid}
//   - atau link https (mp4/webm/gif/jpg/png/webp)
// Pilihan disimpan kecil di users/{uid}/banner = { k:'up', v } | { k:'link', url }. Kosong = banner bawaan.
const DEFAULT_URL = process.env.DEFAULT_BANNER_URL || 'https://pomf2.lain.la/f/ff5aa6oc.mp4';
const MAX_BYTES = 4 * 1024 * 1024;
const CHUNK = 512 * 1024;
const chunkCount = (size) => Math.ceil(size / CHUNK);
const VIDEO_EXT = /\.(mp4|webm)(\?.*)?$/i;
const IMAGE_EXT = /\.(gif|jpe?g|png|webp)(\?.*)?$/i;

const kindOf = (url) => (VIDEO_EXT.test(url) ? 'video' : 'image');

/** Banner yang berlaku untuk user: { url, kind:'video'|'image', source:'default'|'link'|'upload' } */
function bannerOf(uid, userData) {
  const b = userData && userData.banner;
  if (b && b.k === 'up') return { url: `/api/public/banner/${uid}.mp4?v=${Number(b.v) || 0}`, kind: 'video', source: 'upload' };
  if (b && b.k === 'link' && typeof b.url === 'string' && /^https:\/\//.test(b.url)) return { url: b.url, kind: kindOf(b.url), source: 'link' };
  return { url: DEFAULT_URL, kind: kindOf(DEFAULT_URL), source: 'default' };
}

function cleanLink(raw) {
  const s = String(raw || '').trim();
  if (s.length > 300) throw new Error('Link terlalu panjang');
  let u;
  try { u = new URL(s); } catch (e) { throw new Error('Link tidak valid'); }
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Link harus https://');
  if (!VIDEO_EXT.test(u.pathname + u.search) && !IMAGE_EXT.test(u.pathname + u.search)) throw new Error('Link harus berakhiran .mp4, .webm, .gif, .jpg, .png, atau .webp');
  return u.toString();
}

async function start(db, uid, size) {
  if (!Number.isInteger(size) || size < 32) throw new Error('File tidak valid');
  if (size > MAX_BYTES) throw new Error(`File terlalu besar (maks ${Math.round(MAX_BYTES / 1024 / 1024)} MB)`);
  await db.ref(`userBannerUp/${uid}`).set({ size, n: chunkCount(size), at: Date.now() });
  return { chunkSize: CHUNK, chunks: chunkCount(size) };
}

async function putChunk(db, uid, index, data) {
  const up = (await db.ref(`userBannerUp/${uid}`).once('value')).val();
  if (!up || !up.n) throw new Error('Sesi unggah tidak ditemukan, ulangi');
  if (!Number.isInteger(index) || index < 0 || index >= up.n) throw new Error('Nomor potongan tidak valid');
  if (typeof data !== 'string' || data.length > CHUNK * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new Error('Data potongan tidak valid');
  const want = index < up.n - 1 ? CHUNK : up.size - CHUNK * (up.n - 1);
  if (Buffer.from(data, 'base64').length !== want) throw new Error('Ukuran potongan tidak sesuai');
  await db.ref(`userBannerUp/${uid}/c/${index}`).set(data);
}

/** Gabungkan potongan, pastikan MP4 asli, simpan sebagai banner user. */
async function commitUpload(db, uid) {
  const up = (await db.ref(`userBannerUp/${uid}`).once('value')).val();
  if (!up || !up.n) throw new Error('Berkas belum diunggah, ulangi');
  const parts = [];
  for (let i = 0; i < up.n; i++) {
    const c = up.c && up.c[i];
    if (!c) throw new Error(`Potongan ${i + 1} belum terkirim, ulangi`);
    parts.push(Buffer.from(c, 'base64'));
  }
  const buf = Buffer.concat(parts);
  if (buf.length !== up.size) throw new Error('Ukuran file tidak cocok, ulangi');
  if (buf.length < 32 || buf.subarray(4, 8).toString('latin1') !== 'ftyp') throw new Error('Isi file bukan MP4');
  const v = Date.now();
  const upd = {};
  upd[`userBannerData/${uid}`] = null;
  for (let i = 0; i < up.n; i++) upd[`userBannerData/${uid}/${i}`] = buf.subarray(i * CHUNK, (i + 1) * CHUNK).toString('base64');
  upd[`userBannerMeta/${uid}`] = { v, s: buf.length, n: up.n };
  upd[`userBannerUp/${uid}`] = null;
  upd[`users/${uid}/banner`] = { k: 'up', v };
  await db.ref('/').update(upd);
  return bannerOf(uid, { banner: { k: 'up', v } });
}

async function setLink(db, uid, rawUrl) {
  const url = cleanLink(rawUrl);
  const upd = { [`userBannerData/${uid}`]: null, [`userBannerMeta/${uid}`]: null, [`userBannerUp/${uid}`]: null, [`users/${uid}/banner`]: { k: 'link', url } };
  await db.ref('/').update(upd);
  return bannerOf(uid, { banner: { k: 'link', url } });
}

async function reset(db, uid) {
  const upd = { [`userBannerData/${uid}`]: null, [`userBannerMeta/${uid}`]: null, [`userBannerUp/${uid}`]: null, [`users/${uid}/banner`]: null };
  await db.ref('/').update(upd);
  return bannerOf(uid, {});
}

module.exports = { DEFAULT_URL, MAX_BYTES, CHUNK, bannerOf, cleanLink, start, putChunk, commitUpload, setLink, reset };
