// Rating wajib setelah generate berhasil. Diposting bot ke saluran WhatsApp lewat WA_NOTIFY_URL.
// Env: RATING_CHANNEL_JID (default: link saluran; bot mengubahnya jadi ID otomatis. Boleh juga isi ID ...@newsletter). Gagal posting -> masuk antrean system/ratingOutbox, dicoba lagi di rating berikutnya.
const axios = require('axios');
const { getDb } = require('../config/firebase');

const CHANNEL = () => String(process.env.RATING_CHANNEL_JID || 'https://whatsapp.com/channel/0029Vb9cOSV11ulXw8v4Q522');
const MAX_TEXT = 200;
const MAX_OUTBOX = 50;

function cleanText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/(https?:\/\/|www\.)\S+/gi, '')
    .replace(/\b[a-z0-9-]+\.(com|net|org|id|me|co|io|xyz|link|ly|app)(\/\S*)?\b/gi, '')
    .replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

// Statistik ringkas (counter), supaya rata-rata tidak perlu membaca semua rating
async function bumpStats(db, stars) {
  await db.ref('system/ratingStats').transaction((cur) => {
    const c = cur && typeof cur === 'object' ? cur : {};
    const out = { sum: (Number(c.sum) || 0) + stars, count: (Number(c.count) || 0) + 1 };
    for (let i = 1; i <= 5; i++) out['d' + i] = (Number(c['d' + i]) || 0) + (i === stars ? 1 : 0);
    return out;
  });
}
function shape(c) {
  c = c && typeof c === 'object' ? c : {};
  const count = Number(c.count) || 0;
  const avg = count ? Math.round(((Number(c.sum) || 0) / count) * 10) / 10 : 0;
  return { avg, count, dist: [1, 2, 3, 4, 5].map((i) => Number(c['d' + i]) || 0) };
}
async function getStats(db) {
  try { return shape((await (db || getDb()).ref('system/ratingStats').once('value')).val()); } catch (e) { return shape(null); }
}

function buildMessage(r, st) {
  const s = Math.max(1, Math.min(5, r.stars | 0));
  const lines = ['*Ulasan AM Premium*', `${'⭐'.repeat(s)} (${s}/5)`];
  if (r.text) lines.push(`"${r.text}"`);
  lines.push(`— ${r.username}`);
  if (st && st.count) lines.push('', `Rata-rata: ⭐ ${st.avg.toFixed(1)} dari ${st.count} ulasan`);
  return lines.join('\n');
}

async function post(message) {
  if (!(process.env.WA_NOTIFY_URL && process.env.WA_NOTIFY_KEY)) return { ok: false, error: 'WA_NOTIFY belum diisi' };
  try {
    const r = await axios.post(process.env.WA_NOTIFY_URL, { to: CHANNEL(), message }, {
      headers: { 'x-api-key': process.env.WA_NOTIFY_KEY, 'Content-Type': 'application/json' }, timeout: 5000, validateStatus: () => true,
    });
    if (r.status >= 200 && r.status < 300 && !(r.data && r.data.ok === false)) return { ok: true };
    return { ok: false, error: `Bot HTTP ${r.status}${r.data && r.data.message ? ': ' + String(r.data.message).slice(0, 80) : ''}` };
  } catch (e) { return { ok: false, error: String(e.code || e.message).slice(0, 100) }; }
}

// Pesan yang tertunda diperbarui ke rata-rata terbaru, supaya angkanya tidak basi / terlihat mundur
function refreshAvg(message, st) {
  if (!st || !st.count) return message;
  const line = `Rata-rata: ⭐ ${st.avg.toFixed(1)} dari ${st.count} ulasan`;
  return /Rata-rata: .*ulasan/.test(message) ? message.replace(/Rata-rata: .*ulasan/, line) : message + '\n\n' + line;
}

async function flushOutbox(db, max) {
  const snap = await db.ref('system/ratingOutbox').once('value');
  const items = [];
  snap.forEach((c) => { items.push([c.key, c.val()]); });
  const st = items.length ? await getStats(db) : null;
  for (const [k, v] of items.slice(0, max)) {
    const r = await post(refreshAvg(v.message, st));
    if (!r.ok) break;
    await db.ref(`system/ratingOutbox/${k}`).remove();
  }
}

// GET /api/generator/rating/pending
async function pending(req, res) {
  const v = (await getDb().ref(`users/${req.user.uid}/ratingPending`).once('value')).val();
  return res.json({ success: true, data: { pending: !!v } });
}

// POST /api/generator/rating  {stars, text}
async function submit(req, res) {
  const { uid } = req.user;
  const db = getDb();
  const stars = Number(req.body && req.body.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return res.status(400).json({ success: false, message: 'Pilih bintang 1 sampai 5' });
  const pend = (await db.ref(`users/${uid}/ratingPending`).once('value')).val();
  if (!pend) return res.status(400).json({ success: false, message: 'Tidak ada rating yang perlu diisi' });

  const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
  const username = String(u.username || u.name || req.user.name || 'user').slice(0, 30);
  const text = cleanText(req.body && req.body.text);
  const rec = { uid, username, stars, text, requestId: String(pend), createdAt: Date.now(), posted: false };

  // Klaim atomik: satu generate = satu rating
  let had = false;
  await db.ref(`users/${uid}/ratingPending`).transaction((cur) => { had = !!cur; return cur ? null : cur; });
  if (!had) return res.status(409).json({ success: false, message: 'Rating sudah dikirim' });

  const ref = db.ref('ratings').push();
  try { await bumpStats(db, stars); } catch (e) { /* abaikan */ }
  const message = buildMessage(rec, await getStats(db));
  let posted = false;
  try {
    try { await flushOutbox(db, 20); } catch (e) { /* antrean gagal dibaca: lanjut */ }
    const r = await post(message);
    posted = r.ok;
    if (!r.ok) {
      const ob = await db.ref('system/ratingOutbox').once('value');
      if (ob.numChildren() < MAX_OUTBOX) await db.ref('system/ratingOutbox').push().set({ message, at: Date.now(), error: r.error });
    }
  } catch (e) { /* rating tetap tersimpan */ }
  rec.posted = posted;
  await ref.set(rec);
  return res.json({ success: true, message: 'Terima kasih atas ratingnya!' });
}

module.exports = { refreshAvg, pending, submit, cleanText, buildMessage, getStats, bumpStats };
