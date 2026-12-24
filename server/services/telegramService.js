// Notifikasi & backup ke Telegram (khusus owner). Env: TELEGRAM_BOT_TOKEN + TELEGRAM_OWNER_CHAT_ID.
// Flag notifikasi disimpan di system/alerts: { newUser, error, limitOut, health, songRequest } (true/false).
const axios = require('axios');
const { getDb } = require('../config/firebase');

const FLAGS = ['newUser', 'error', 'limitOut', 'health', 'songRequest'];
const configured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_OWNER_CHAT_ID);
const API = () => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;

async function sendMessage(text) {
  if (!configured()) return { ok: false, reason: 'Telegram belum dikonfigurasi' };
  try {
    await axios.post(`${API()}/sendMessage`, { chat_id: process.env.TELEGRAM_OWNER_CHAT_ID, text: String(text).substring(0, 3900), disable_web_page_preview: true }, { timeout: 5000 });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: (e.response && e.response.data && e.response.data.description) || e.message };
  }
}

async function sendDocument(buf, filename, caption) {
  if (!configured()) return { ok: false, reason: 'Telegram belum dikonfigurasi' };
  try {
    const form = new FormData();
    form.append('chat_id', String(process.env.TELEGRAM_OWNER_CHAT_ID));
    if (caption) form.append('caption', String(caption).substring(0, 900));
    form.append('document', new Blob([buf]), filename);
    const r = await fetch(`${API()}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(45000) });
    const j = await r.json().catch(() => ({}));
    return j.ok ? { ok: true } : { ok: false, reason: j.description || `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

async function readFlags() {
  try {
    const v = (await getDb().ref('system/alerts').once('value')).val() || {};
    const out = {};
    FLAGS.forEach((f) => { out[f] = v[f] !== false; });   // bawaan: nyala
    return out;
  } catch (e) { return { newUser: true, error: true, limitOut: true, health: true, songRequest: true }; }
}

// Kirim notifikasi satu jenis. cooldown (ms) per key mencegah banjir pesan yang sama (lintas instance).
async function notify(kind, text, { key = kind, cooldownMs = 0 } = {}) {
  if (!configured()) return false;
  try {
    const flags = await readFlags();
    if (flags[kind] === false) return false;
    if (cooldownMs) {
      const safe = String(key).replace(/[^A-Za-z0-9_-]/g, '_').substring(0, 60);
      const ref = getDb().ref(`alertState/${safe}`);
      const last = (await ref.once('value')).val() || 0;
      if (Date.now() - last < cooldownMs) return false;
      await ref.set(Date.now());
    }
    return (await sendMessage(text)).ok;
  } catch (e) { return false; }
}

module.exports = { configured, sendMessage, sendDocument, notify, readFlags, FLAGS };
