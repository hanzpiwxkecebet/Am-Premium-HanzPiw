// Status generator untuk user: stok email sistem + beban proses + perkiraan waktu kirim verifikasi.
// Tidak ada antrean sungguhan; "beban" dihitung dari proses yang sedang berjalan, estimasi dari rata-rata kirim terbaru.
const LOW_STOCK = 10;
const PENDING_WINDOW_MS = 60 * 1000;
let cache = { t: 0, v: null };

// Rata-rata bergerak (EMA) lama panggilan /send ke API pihak ketiga, disimpan lintas instance
async function recordSend(db, ms) {
  const v = Math.round(Number(ms));
  if (!Number.isFinite(v) || v <= 0 || v > 120000) return;
  try {
    await db.ref('system/genLoad/avgSendMs').transaction((cur) => (Number(cur) > 0 ? Math.round(cur * 0.8 + v * 0.2) : v));
  } catch (e) { /* hanya statistik */ }
}

function levelOf(available) { return available <= 0 ? 'habis' : available < LOW_STOCK ? 'sedikit' : 'banyak'; }
function loadOf(pending) { return pending <= 2 ? 'lancar' : pending <= 6 ? 'ramai' : 'padat'; }
function estimateSec(avgMs, pending) {
  if (!(avgMs > 0)) return null;
  return Math.max(3, Math.min(120, Math.round((avgMs / 1000) * (1 + pending / 4))));
}

async function getStatus(db, { force = false } = {}) {
  if (!force && cache.v && Date.now() - cache.t < 12000) return cache.v;
  const [av, iu, pr, ld] = await Promise.all([
    db.ref('emails').orderByChild('status').equalTo('available').once('value'),
    db.ref('emails').orderByChild('status').equalTo('in_use').once('value'),
    db.ref('pendingRequests').once('value'),
    db.ref('system/genLoad/avgSendMs').once('value'),
  ]);
  let available = 0, inUse = 0, pending = 0;
  av.forEach((c) => { const e = c.val() || {}; if (e.authorized === true && !e.premiumOnly) available++; });   // stok publik; pool Premium dihitung terpisah
  iu.forEach((c) => { const e = c.val() || {}; if (e.authorized === true) inUse++; });
  const now = Date.now();
  pr.forEach((c) => { const t = c.val() && c.val().t; if (t && now - t < PENDING_WINDOW_MS) pending++; });
  const v = { available, inUse, pending, level: levelOf(available), load: loadOf(pending), estSec: estimateSec(Number(ld.val()), pending) };
  cache = { t: now, v };
  return v;
}
function _reset() { cache = { t: 0, v: null }; }

module.exports = { LOW_STOCK, recordSend, getStatus, levelOf, loadOf, estimateSec, _reset };
