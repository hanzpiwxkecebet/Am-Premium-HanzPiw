// Tambahan fitur lagu: lirik (owner mengisi, semua boleh baca) dan lagu favorit per akun.
const crypto = require('crypto');
const { getDb } = require('../config/firebase');
const { readPlaylist } = require('../services/playlistService');

const URL_RE = /^(https?:\/\/[^\s]+|\/api\/public\/song\/[a-f0-9]{16})$/i;
const MAX_LYRICS = 12000;
const MAX_FAVS = 60;

const lyricKey = (url) => crypto.createHash('sha1').update(String(url)).digest('hex').substring(0, 20);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validUrl = (u) => typeof u === 'string' && u.length <= 500 && URL_RE.test(u);

async function getLyrics(req, res) {
  const url = String(req.query.u || '');
  if (!validUrl(url)) return fail(res, 400, 'Lagu tidak valid');
  const v = (await getDb().ref(`songLyrics/${lyricKey(url)}`).once('value')).val();
  res.set('Cache-Control', 'public, max-age=60');
  return res.json({ success: true, data: { text: v && v.text ? String(v.text) : '' } });
}

async function putLyrics(req, res) {
  const url = String((req.body && req.body.url) || '');
  if (!validUrl(url)) return fail(res, 400, 'Lagu tidak valid');
  const text = String((req.body && req.body.text) || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (text.length > MAX_LYRICS) return fail(res, 400, `Lirik terlalu panjang (maks ${MAX_LYRICS} karakter)`);
  const db = getDb();
  const sys = (await db.ref('system/backsoundPlaylist').once('value')).val();
  if (!readPlaylist(sys).some((s) => s.url === url)) return fail(res, 404, 'Lagu belum ada di playlist (simpan playlist dulu)');
  const ref = db.ref(`songLyrics/${lyricKey(url)}`);
  if (!text) await ref.remove(); else await ref.set({ text, ts: Date.now() });
  return res.json({ success: true });
}

async function getFavSongs(req, res) {
  const v = (await getDb().ref(`userFavSongs/${req.user.uid}`).once('value')).val();
  const list = (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : [])).filter(validUrl).slice(0, MAX_FAVS);
  return res.json({ success: true, data: list });
}

async function putFavSongs(req, res) {
  const raw = req.body && req.body.urls;
  if (!Array.isArray(raw)) return fail(res, 400, 'Daftar tidak valid');
  const list = [...new Set(raw.filter(validUrl))].slice(0, MAX_FAVS);
  const ref = getDb().ref(`userFavSongs/${req.user.uid}`);
  if (!list.length) await ref.remove(); else await ref.set(list);
  return res.json({ success: true, data: list });
}

// Cari lirik otomatis di lrclib.net (gratis, tanpa kunci). Hasil dipilih owner lalu disimpan lewat putLyrics.
async function searchLyrics(req, res) {
  const q = String(req.query.q || '').trim().substring(0, 120);
  if (q.length < 2) return fail(res, 400, 'Tulis judul lagu (dan artis) untuk dicari');
  try {
    const r = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q), { headers: { 'User-Agent': 'AM-Premium-Generator/1.0' }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return fail(res, 502, 'Layanan lirik sedang bermasalah (' + r.status + ')');
    const arr = await r.json();
    const out = (Array.isArray(arr) ? arr : []).filter((x) => x && (x.syncedLyrics || x.plainLyrics)).slice(0, 6).map((x) => ({
      id: x.id, title: String(x.trackName || '').substring(0, 80), artist: String(x.artistName || '').substring(0, 60), duration: Math.round(x.duration || 0),
      synced: !!x.syncedLyrics, text: String(x.syncedLyrics || x.plainLyrics).substring(0, MAX_LYRICS),
    }));
    return res.json({ success: true, data: out });
  } catch (e) { return fail(res, 502, 'Gagal menghubungi layanan lirik: ' + e.message); }
}

module.exports = { searchLyrics, getLyrics, putLyrics, getFavSongs, putFavSongs, lyricKey };

// ── Request lagu: user mengirim judul (+ artis), diteruskan ke nomor WhatsApp peringatan owner ──
function cleanReq(v, max) {
  return String(v == null ? '' : v)
    .replace(/(https?:\/\/|www\.)\S+/gi, '')
    .replace(/[\u0000-\u001F\u007F*_~`]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
async function requestSong(req, res) {
  const title = cleanReq(req.body && req.body.title, 80);
  const artist = cleanReq(req.body && req.body.artist, 60);
  if (title.length < 2) return fail(res, 400, 'Judul lagu wajib diisi');
  const db = getDb();
  const u = (await db.ref(`users/${req.user.uid}`).once('value')).val() || {};
  const username = String(u.username || u.name || req.user.name || 'user').slice(0, 30);
  const priority = req.user.role === 'premium' || (await require('../services/levelService').championRank(db, req.user.uid)) === 1;
  await db.ref('songRequests').push().set({ uid: req.user.uid, username, title, artist, at: Date.now(), ...(priority ? { premium: true } : {}) });
  try { await require('../services/workService').enqueue({ type: 'song', title: artist ? `${title} — ${artist}` : title, detail: 'Request lagu', uid: req.user.uid, username, priority, key: 'song:' + (title + '|' + artist).toLowerCase() }); } catch (e) { /* antrean tidak boleh menggagalkan request */ }
  // Kabari owner: Telegram (kalau dikonfigurasi & flag nyala) dan push ke perangkat owner
  try {
    const line = `${title}${artist ? ' — ' + artist : ''}`;
    await require('../services/telegramService').notify('songRequest', `🎵${priority ? '⭐ PREMIUM' : ''} Request lagu\n${line}\nDari: @${username}`);
    const push = require('../services/pushService');
    if (push.configured()) {
      const owners = (await db.ref('users').orderByChild('role').equalTo('owner').once('value')).val() || {};
      await Promise.all(Object.keys(owners).map((ouid) => push.sendToUser(ouid, { title: 'Request lagu', body: `${line} (dari @${username})`, url: '/work', tag: 'song-request' })));
    }
  } catch (e) { /* request tetap tersimpan */ }
  const wa = require('../services/waAlertService');
  let sent = false;
  try {
    if (wa.configured()) {
      const s = await wa.readSettings(db);
      if (s.numbers.length) {
        const wib = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);
        const msg = `🎵 *Request Lagu*\nJudul: *${title}*\n${artist ? `Artis: ${artist}\n` : ''}Dari: ${username}\nWaktu: ${wib} WIB`;
        sent = (await wa.sendAll(s.numbers, msg)).sent > 0;
      }
    }
  } catch (e) { /* request tetap tersimpan */ }
  return res.json({ success: true, message: 'Request terkirim', data: { sent } });
}
module.exports.requestSong = requestSong;
module.exports.cleanReq = cleanReq;
