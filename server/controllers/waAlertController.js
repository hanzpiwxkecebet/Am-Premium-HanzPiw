// Pengaturan owner untuk peringatan stok email via WhatsApp (lihat services/waAlertService.js)
const { getDb } = require('../config/firebase');
const wa = require('../services/waAlertService');
const { logAction } = require('../services/auditService');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const audit = (req, action, summary) => logAction({ actorUID: req.user.uid, actorRole: req.user.role, action, summary }).catch(() => {});

async function adminGet(req, res) {
  const db = getDb();
  const [raw, status, state] = await Promise.all([db.ref('system/waAlert').once('value'), db.ref('system/waAlertStatus').once('value'), db.ref('system/waAlertState').once('value')]);
  let available = null;
  try { available = await wa.countAvailable(db); } catch (e) { /* tampilkan tanpa angka */ }
  const st = state.val() || {};
  return res.json({ success: true, data: { settings: wa.settingsOf(raw.val()), configured: wa.configured(), status: status.val() || null, available, low: !!st.low } });
}

async function adminPut(req, res) {
  const db = getDb();
  const cur = wa.settingsOf((await db.ref('system/waAlert').once('value')).val());
  const next = wa.clean(req.body, cur);
  if (req.body && req.body.numbers !== undefined) {
    const given = (Array.isArray(req.body.numbers) ? req.body.numbers : String(req.body.numbers || '').split(/[\n,;]+/)).map((x) => String(x).trim()).filter(Boolean);
    const bad = given.filter((g) => !wa.normalizeNumber(g));
    if (bad.length) return fail(res, 400, `Nomor tidak valid: ${bad.slice(0, 3).join(', ')}. Contoh: 081234567890`);
    if (given.length > wa.MAX_NUMBERS) return fail(res, 400, `Maksimal ${wa.MAX_NUMBERS} nomor`);
  }
  if (next.enabled && !next.numbers.length) return fail(res, 400, 'Isi minimal satu nomor WhatsApp sebelum mengaktifkan');
  await db.ref('system/waAlert').set(next);
  audit(req, 'wa_alert_settings', `Peringatan stok WA ${next.enabled ? 'aktif' : 'nonaktif'} (${next.numbers.length} nomor, batas ${next.threshold})`);
  return res.json({ success: true, data: { settings: next } });
}

async function adminTest(req, res) {
  if (!wa.configured()) return fail(res, 400, 'WA_NOTIFY_URL dan WA_NOTIFY_KEY belum diisi di environment server');
  const s = wa.settingsOf((await getDb().ref('system/waAlert').once('value')).val());
  if (!s.numbers.length) return fail(res, 400, 'Isi dan simpan nomor WhatsApp dulu');
  const r = await wa.sendAll(s.numbers, '✅ *AM Premium*\nTes peringatan stok email berhasil. Pesan ini dikirim dari panel owner.');
  await getDb().ref('system/waAlertStatus').set({ ts: Date.now(), ok: r.ok, kind: 'test', sent: r.sent, total: r.total, error: r.error || '' }).catch(() => {});
  if (!r.sent) return fail(res, 502, `Bot WhatsApp tidak merespons: ${r.error || 'tidak diketahui'}`);
  return res.json({ success: true, data: r });
}

module.exports = { adminGet, adminPut, adminTest };
