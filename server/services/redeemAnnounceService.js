// Kode redeem baru diumumkan oleh bot WhatsApp ke grup/channel yang sudah di-set owner (1setgcredeem / 1setchredeem).
// Website hanya mengirim datanya ke bot: POST {WA_NOTIFY_URL tanpa /notify}/redeem/new (header x-api-key). Gagal tidak mengganggu pembuatan kode.
const axios = require('axios');

const configured = () => !!(process.env.WA_NOTIFY_URL && process.env.WA_NOTIFY_KEY);
const botBase = () => String(process.env.WA_NOTIFY_URL || '').replace(/\/+$/, '').replace(/\/notify$/, '');

function payload(codeId, d) {
  const out = { code: codeId, type: d.type, maxUses: Number(d.maxUses) || 0, expiresAt: d.expiresAt || null, label: d.label || '' };
  // Hadiah teks / special bersifat rahasia: nilainya tidak dikirim ke grup
  if (d.type === 'limit' || d.type === 'premium') out.value = Number(d.value);
  if (d.type === 'special') { const g = require('./specialRewardService').describe(d.value); if (g) out.gift = g; }
  return out;
}

async function announce(codeId, d) {
  if (!configured()) return { ok: false, error: 'WA_NOTIFY belum diisi' };
  try {
    const r = await axios.post(botBase() + '/redeem/new', payload(codeId, d), {
      headers: { 'x-api-key': process.env.WA_NOTIFY_KEY, 'Content-Type': 'application/json' }, timeout: 8000, validateStatus: () => true,
    });
    return r.status >= 200 && r.status < 300 && r.data && r.data.ok !== false ? { ok: true } : { ok: false, error: 'Bot HTTP ' + r.status };
  } catch (e) { return { ok: false, error: String(e.code || e.message).slice(0, 80) }; }
}

module.exports = { announce, payload, configured };
