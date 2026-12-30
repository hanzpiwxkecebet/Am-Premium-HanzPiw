const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { logAction } = require('../services/auditService');
const S = require('../services/songService');
const { readPlaylist, MAX_SONGS } = require('../services/playlistService');
const r2 = require('../services/r2Service');
const dns = require('dns').promises;
const net = require('net');

// ─── Cek link lagu dari host luar (tanpa menyimpan file) ───────────────────────
function privateIp(ip) {
  if (net.isIPv6(ip)) return /^(::1?$|f[cd]|fe80|::ffff:(10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168)\.)/i.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}
async function safeUrl(u) {
  let x; try { x = new URL(u); } catch (e) { return null; }
  if (x.protocol !== 'https:' || x.username || x.password || net.isIP(x.hostname) || !x.hostname.includes('.')) return null;
  try { const a = await dns.lookup(x.hostname, { all: true }); if (!a.length || a.some((r) => privateIp(r.address))) return null; } catch (e) { return null; }
  return x;
}
async function peekAudio(url) {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const x = await safeUrl(cur);
    if (!x) return { ok: false, message: 'Link tidak valid atau tidak aman (harus https dan domain publik)' };
    let r;
    try { r = await fetch(x, { headers: { Range: 'bytes=0-63' }, redirect: 'manual', signal: AbortSignal.timeout(8000) }); }
    catch (e) { return { ok: false, message: 'Host tidak merespons (mati atau terlalu lambat)' }; }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { cur = new URL(r.headers.get('location'), x).toString(); continue; }
    if (r.status !== 200 && r.status !== 206) return { ok: false, message: `Host membalas ${r.status}` };
    const buf = Buffer.from(await r.arrayBuffer()).subarray(0, 64);
    const kind = S.sniffAudioType(buf);
    if (!kind) return { ok: false, message: 'Isi link bukan file audio (MP3, M4A/AAC, OGG, WAV, FLAC, WebM)' };
    const cr = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
    return { ok: true, type: kind.type, size: cr ? Number(cr[1]) : Number(r.headers.get('content-length')) || 0 };
  }
  return { ok: false, message: 'Terlalu banyak pengalihan link' };
}
async function checkLinks(req, res) {
  const urls = Array.isArray(req.body && req.body.urls) ? req.body.urls.slice(0, 40).map((u) => String(u || '').trim()) : [];
  const out = await Promise.all(urls.map((u) => (/^\/api\/public\/song\/[a-f0-9]{16}$/.test(u) ? { url: u, ok: true, type: 'internal' } : peekAudio(u).then((r) => ({ url: u, ...r })))));
  return res.json({ success: true, data: out });
}

// ─── Upload (owner) ──────────────────────────────────────────────────────────
// Alur dari browser: start -> chunk (berulang) -> finish. Lagu baru benar-benar dipakai
// setelah owner menekan "Simpan Semua Pengaturan" (url lagu masuk ke playlist).

async function startUpload(req, res) {
  const size = Number(req.body && req.body.size);
  const name = String((req.body && req.body.name) || '').substring(0, 120);
  if (!Number.isInteger(size) || size < 1024) {
    return res.status(400).json({ success: false, message: 'File audio tidak valid' });
  }
  if (size > S.MAX_SONG_BYTES) {
    return res.status(400).json({ success: false, message: `File terlalu besar (maks ${Math.round(S.MAX_SONG_BYTES / 1024 / 1024)}MB per lagu)` });
  }
  const id = crypto.randomBytes(8).toString('hex');
  await getDb().ref(`songMeta/${id}`).set({
    name, size, chunkSize: S.CHUNK_SIZE, chunks: S.chunkCount(size), complete: false, createdAt: Date.now(),
  });
  return res.json({ success: true, data: { id, chunkSize: S.CHUNK_SIZE, chunks: S.chunkCount(size) } });
}

async function uploadChunk(req, res) {
  const { id, data } = req.body || {};
  const index = Number(req.body && req.body.index);
  if (!S.ID_RE.test(String(id || ''))) return res.status(400).json({ success: false, message: 'ID upload tidak valid' });
  const db = getDb();
  const snap = await db.ref(`songMeta/${id}`).once('value');
  const meta = snap.val();
  if (!meta || meta.complete) return res.status(404).json({ success: false, message: 'Sesi upload tidak ditemukan atau sudah selesai' });
  if (!Number.isInteger(index) || index < 0 || index >= meta.chunks) {
    return res.status(400).json({ success: false, message: 'Nomor potongan tidak valid' });
  }
  if (typeof data !== 'string' || data.length > S.CHUNK_SIZE * 1.4 || !S.B64_RE.test(data)) {
    return res.status(400).json({ success: false, message: 'Data potongan tidak valid' });
  }
  const buf = Buffer.from(data, 'base64');
  if (buf.length !== S.expectedChunkBytes(meta.size, index)) {
    return res.status(400).json({ success: false, message: 'Ukuran potongan tidak sesuai' });
  }
  await db.ref('/').update({
    [`songData/${id}/${index}`]: data,
    [`songMeta/${id}/parts/${index}`]: buf.length,
  });
  return res.json({ success: true });
}

async function finishUpload(req, res) {
  const id = String((req.body && req.body.id) || '');
  if (!S.ID_RE.test(id)) return res.status(400).json({ success: false, message: 'ID upload tidak valid' });
  const db = getDb();
  const meta = (await db.ref(`songMeta/${id}`).once('value')).val();
  if (!meta || meta.complete) return res.status(404).json({ success: false, message: 'Sesi upload tidak ditemukan atau sudah selesai' });

  const parts = meta.parts || {};
  let total = 0;
  for (let i = 0; i < meta.chunks; i++) {
    if (!parts[i]) return res.status(400).json({ success: false, message: `Potongan ${i + 1} belum terkirim, ulangi upload` });
    total += parts[i];
  }
  if (total !== meta.size) return res.status(400).json({ success: false, message: 'Ukuran file tidak cocok, ulangi upload' });

  const first = (await db.ref(`songData/${id}/0`).once('value')).val();
  const kind = S.sniffAudioType(Buffer.from(String(first || ''), 'base64').subarray(0, 64));
  if (!kind) {
    await removeSong(db, id);
    return res.status(400).json({ success: false, message: 'Isi file bukan audio yang didukung (MP3, M4A/AAC, OGG, WAV, FLAC, WebM)' });
  }
  await db.ref('/').update({
    [`songMeta/${id}/complete`]: true,
    [`songMeta/${id}/type`]: kind.type,
    [`songMeta/${id}/parts`]: null,
  });
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'upload_song', summary: `Upload lagu "${meta.name}" (${Math.round(meta.size / 1024)} KB)` });
  return res.json({ success: true, data: { id, url: S.songPath(id), title: S.titleFromFilename(meta.name), type: kind.type } });
}

// ─── Upload langsung ke Cloudflare R2 (tidak lewat Vercel) ─────────────────────
async function r2Start(req, res) {
  if (!r2.configured()) return res.status(501).json({ success: false, code: 'r2_off', message: 'R2 belum diatur' });
  const size = Number(req.body && req.body.size);
  const name = String((req.body && req.body.name) || '').substring(0, 120);
  const t = r2.typeOfName(name);
  if (!t) return res.status(400).json({ success: false, message: 'Format harus MP3, M4A, AAC, OGG, WAV, FLAC, atau WebM' });
  if (!Number.isInteger(size) || size < 1024) return res.status(400).json({ success: false, message: 'File audio tidak valid' });
  if (size > S.MAX_SONG_BYTES) return res.status(400).json({ success: false, message: `File terlalu besar (maks ${Math.round(S.MAX_SONG_BYTES / 1024 / 1024)}MB per lagu)` });
  const key = r2.newKey(t.ext);
  return res.json({ success: true, data: { key, uploadUrl: r2.uploadUrl(key, t.type), contentType: t.type } });
}

async function r2Finish(req, res) {
  if (!r2.configured()) return res.status(501).json({ success: false, code: 'r2_off', message: 'R2 belum diatur' });
  const key = String((req.body && req.body.key) || '');
  const name = String((req.body && req.body.name) || '').substring(0, 120);
  if (!r2.KEY_RE.test(key)) return res.status(400).json({ success: false, message: 'Kunci file tidak valid' });
  let h;
  try { h = await r2.head(key); } catch (e) { return res.status(502).json({ success: false, message: 'Tidak bisa menghubungi R2' }); }
  if (!h || h.size < 1024) return res.status(400).json({ success: false, message: 'File belum sampai di R2, ulangi upload' });
  if (h.size > S.MAX_SONG_BYTES) { await r2.remove(key); return res.status(400).json({ success: false, message: 'File terlalu besar' }); }
  const first = await r2.firstBytes(key).catch(() => null);
  if (!first || !S.sniffAudioType(first)) {
    await r2.remove(key);
    return res.status(400).json({ success: false, message: 'Isi file bukan audio yang didukung (MP3, M4A/AAC, OGG, WAV, FLAC, WebM)' });
  }
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'upload_song', summary: `Upload lagu ke R2 "${name}" (${Math.round(h.size / 1024)} KB)` });
  return res.json({ success: true, data: { url: r2.publicUrl(key), title: S.titleFromFilename(name || key), size: h.size } });
}

async function removeSong(db, id) {
  await db.ref('/').update({ [`songMeta/${id}`]: null, [`songData/${id}`]: null });
}

/**
 * Hapus file lagu yang tidak lagi dipakai playlist (dan sisa upload gagal).
 * Upload baru diberi masa tenggang supaya tidak terhapus sebelum owner sempat menyimpan playlist.
 * Mengembalikan peta update (nilai null) untuk digabung ke update multi-path pemanggil.
 */
async function orphanCleanupUpdates(db, playlist, now = Date.now()) {
  const keep = new Set((playlist || []).map((s) => S.songIdFromUrl(s.url)).filter(Boolean));
  const metas = (await db.ref('songMeta').once('value')).val() || {};
  const updates = {};
  // Lagu di tempat sampah tetap disimpan sampai masa pemulihan habis; setelah itu dihapus permanen
  const trash = (await db.ref('audioTrash').once('value')).val() || {};
  for (const [key, t] of Object.entries(trash)) {
    if (now - ((t && t.deletedAt) || 0) > TRASH_TTL_MS) updates[`audioTrash/${key}`] = null;
    else { const id = S.songIdFromUrl(t && t.url); if (id) keep.add(id); }
  }
  for (const [id, m] of Object.entries(metas)) {
    if (keep.has(id)) continue;
    if (now - ((m && m.createdAt) || 0) < S.ORPHAN_GRACE_MS) continue;
    updates[`songMeta/${id}`] = null;
    updates[`songData/${id}`] = null;
  }
  return updates;
}

// ─── Tempat sampah lagu (bisa dipulihkan) ────────────────────────────────────
const TRASH_TTL_MS = 30 * 24 * 3600 * 1000;
const trashKey = (url) => S.songIdFromUrl(url) || crypto.createHash('sha1').update(String(url)).digest('hex').substring(0, 16);

// Lagu yang hilang dari playlist lama -> masuk sampah. Mengembalikan peta update.
function trashUpdates(oldList, newList, now = Date.now()) {
  const still = new Set((newList || []).map((x) => x.url));
  const out = {};
  (oldList || []).forEach((x) => {
    if (!x || !x.url || still.has(x.url)) return;
    out[`audioTrash/${trashKey(x.url)}`] = { title: String(x.title || '').substring(0, 60), cat: String(x.cat || '').substring(0, 20), url: x.url, deletedAt: now };
  });
  return out;
}

async function listTrash(req, res) {
  const raw = (await getDb().ref('audioTrash').once('value')).val() || {};
  const now = Date.now();
  const items = Object.entries(raw).filter(([, t]) => t && now - t.deletedAt <= TRASH_TTL_MS)
    .map(([key, t]) => ({ key, title: t.title, cat: t.cat, url: t.url, upload: !!S.songIdFromUrl(t.url), deletedAt: t.deletedAt, daysLeft: Math.max(0, Math.ceil((TRASH_TTL_MS - (now - t.deletedAt)) / 86400000)) }))
    .sort((a, b) => b.deletedAt - a.deletedAt);
  return res.json({ success: true, data: items });
}

async function restoreTrash(req, res) {
  const key = String(req.params.key || '');
  if (!/^[a-f0-9]{16,40}$/.test(key)) return res.status(400).json({ success: false, message: 'Lagu tidak valid' });
  const db = getDb();
  const t = (await db.ref(`audioTrash/${key}`).once('value')).val();
  if (!t) return res.status(404).json({ success: false, message: 'Lagu tidak ada di tempat sampah' });
  const list = readPlaylist((await db.ref('system/backsoundPlaylist').once('value')).val());
  if (list.some((x) => x.url === t.url)) { await db.ref(`audioTrash/${key}`).remove(); return res.json({ success: true, message: 'Lagu sudah ada di playlist' }); }
  if (list.length >= MAX_SONGS) return res.status(400).json({ success: false, message: `Playlist penuh (maks ${MAX_SONGS} lagu)` });
  list.push({ title: t.title, cat: t.cat, url: t.url });
  await db.ref('/').update({ 'system/backsoundPlaylist': list, [`audioTrash/${key}`]: null });
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'restore_song', summary: `Pulihkan lagu "${t.title}"` });
  return res.json({ success: true, message: 'Lagu dipulihkan ke playlist', data: list });
}

async function purgeTrash(req, res) {
  const key = String(req.params.key || '');
  if (!/^[a-f0-9]{16,40}$/.test(key)) return res.status(400).json({ success: false, message: 'Lagu tidak valid' });
  const db = getDb();
  const t = (await db.ref(`audioTrash/${key}`).once('value')).val();
  if (!t) return res.status(404).json({ success: false, message: 'Lagu tidak ada di tempat sampah' });
  const up = { [`audioTrash/${key}`]: null };
  const id = S.songIdFromUrl(t.url);
  if (id) { up[`songMeta/${id}`] = null; up[`songData/${id}`] = null; }
  const rk = r2.keyFromUrl(t.url);
  if (rk) await r2.remove(rk);
  await db.ref('/').update(up);
  await logAction({ actorUID: req.user.uid, actorRole: req.user.role, action: 'purge_song', summary: `Hapus permanen lagu "${t.title}"` });
  return res.json({ success: true, message: 'Dihapus permanen' });
}

// ─── Penyajian (publik) ──────────────────────────────────────────────────────

async function streamSong(req, res) {
  const id = String(req.params.id || '');
  if (!S.ID_RE.test(id)) return res.status(404).json({ success: false, message: 'Lagu tidak ditemukan' });
  const db = getDb();
  const meta = (await db.ref(`songMeta/${id}`).once('value')).val();
  if (!meta || meta.complete !== true || !meta.type) return res.status(404).json({ success: false, message: 'Lagu tidak ditemukan' });

  const range = S.parseRange(req.headers.range, meta.size);
  if (!range) {
    res.set({ 'Content-Range': `bytes */${meta.size}` });
    return res.status(416).end();
  }
  const { start, end, partial } = range;
  const cs = meta.chunkSize || S.CHUNK_SIZE;
  const firstIdx = Math.floor(start / cs);
  const lastIdx = Math.floor(end / cs);
  const pieces = await Promise.all(
    Array.from({ length: lastIdx - firstIdx + 1 }, (_, k) => db.ref(`songData/${id}/${firstIdx + k}`).once('value'))
  );
  const missing = pieces.some((p) => !p.exists());
  if (missing) return res.status(404).json({ success: false, message: 'Data lagu tidak lengkap' });
  const all = Buffer.concat(pieces.map((p) => Buffer.from(p.val(), 'base64')));
  const body = all.subarray(start - firstIdx * cs, start - firstIdx * cs + (end - start + 1));

  const headers = {
    'Content-Type': meta.type,
    'Content-Length': String(body.length),
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    // ID lagu unik & isinya tidak pernah berubah -> aman di-cache lama
    'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
  };
  if (partial) {
    headers['Content-Range'] = `bytes ${start}-${end}/${meta.size}`;
    res.status(206);
  }
  res.set(headers);
  return res.send(body);
}

module.exports = { checkLinks, peekAudio, r2Start, r2Finish, startUpload, uploadChunk, finishUpload, orphanCleanupUpdates, streamSong, trashUpdates, listTrash, restoreTrash, purgeTrash };
