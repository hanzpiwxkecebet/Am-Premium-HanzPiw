// Rating wajib setelah generate berhasil. Diposting bot ke saluran WhatsApp lewat WA_NOTIFY_URL.
// Env: RATING_CHANNEL_JID (default saluran AM Premium). Gagal posting -> masuk antrean system/ratingOutbox, dicoba lagi di rating berikutnya.
const axios = require('axios');
const { getDb } = require('../config/firebase');

const CHANNEL = () => String(process.env.RATING_CHANNEL_JID || '120363432707241417@newsletter');
const MAX_TEXT = 200;
const MAX_OUTBOX = 50;

function cleanText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/(https?:\/\/|www\.)\S+/gi, '')
    .replace(/\b[a-z0-9-]+\.(com|net|org|id|me|co|io|xyz|link|ly|app)(\/\S*)?\b/gi, '')
    .replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
}

function buildMessage(r) {
  const s = Math.max(1, Math.min(5, r.stars | 0));
  const lines = ['*Ulasan AM Premium*', `${'⭐'.repeat(s)} (${s}/5)`];
  if (r.text) lines.push(`"${r.text}"`);
  lines.push(`— ${r.username}`);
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

async function flushOutbox(db, max) {
  const snap = await db.ref('system/ratingOutbox').once('value');
  const items = [];
  snap.forEach((c) => { items.push([c.key, c.val()]); });
  for (const [k, v] of items.slice(0, max)) {
    const r = await post(v.message);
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
  const message = buildMessage(rec);
  let posted = false;
  try {
    try { await flushOutbox(db, 5); } catch (e) { /* antrean gagal dibaca: lanjut */ }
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

module.exports = { pending, submit, cleanText, buildMessage };
