// Backup data penting ke file JSON (gzip) + kirim ke Telegram; restore bersifat menggabungkan (tidak menghapus).
const zlib = require('zlib');
const { getDb } = require('../config/firebase');
const tg = require('./telegramService');

// Hanya bagian ini yang dicadangkan/dipulihkan (riwayat, foto, chat, dan data sementara tidak ikut)
const SECTIONS = ['users', 'usernames', 'redeem', 'announcements', 'system', 'emails'];
const MAX_TG_BYTES = 49 * 1024 * 1024;

async function buildBackup() {
  const db = getDb();
  const snaps = await Promise.all(SECTIONS.map((s) => db.ref(s).once('value')));
  const data = {};
  SECTIONS.forEach((s, i) => { data[s] = snaps[i].val() || {}; });
  const meta = { app: 'am-premium-generator', version: 1, ts: Date.now(), counts: {} };
  SECTIONS.forEach((s) => { meta.counts[s] = Object.keys(data[s] || {}).length; });
  return { meta, data };
}
const gzip = (obj) => zlib.gzipSync(Buffer.from(JSON.stringify(obj)));

async function runBackup({ sendToTelegram = true } = {}) {
  const b = await buildBackup();
  const buf = gzip(b);
  const stamp = new Date(b.meta.ts).toISOString().replace(/[:T]/g, '-').substring(0, 16);
  const filename = `am-backup-${stamp}.json.gz`;
  const res = { filename, bytes: buf.length, counts: b.meta.counts, telegram: null };
  await getDb().ref('system/backupInfo').set({ ts: b.meta.ts, bytes: buf.length, ok: true }).catch(() => {});
  if (sendToTelegram) {
    if (!tg.configured()) res.telegram = { ok: false, reason: 'Telegram belum dikonfigurasi' };
    else if (buf.length > MAX_TG_BYTES) res.telegram = { ok: false, reason: 'File terlalu besar untuk Telegram (>49MB)' };
    else res.telegram = await tg.sendDocument(buf, filename, `Backup otomatis AM Premium\nUser: ${b.meta.counts.users} • Email: ${b.meta.counts.emails} • ${(buf.length / 1024).toFixed(0)} KB`);
  }
  return { ...res, buffer: buf };
}

// Validasi isi backup sebelum dipulihkan. Mengembalikan { sections: {nama: objek} } atau melempar Error berpesan jelas.
function validateBackup(body, wanted) {
  const data = body && body.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Format backup tidak valid');
  const names = (Array.isArray(wanted) && wanted.length ? wanted : SECTIONS).filter((s) => SECTIONS.includes(s));
  if (!names.length) throw new Error('Pilih minimal satu bagian untuk dipulihkan');
  const out = {};
  names.forEach((s) => {
    const v = data[s];
    if (v == null) return;
    if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`Bagian "${s}" rusak`);
    out[s] = v;
  });
  if (!Object.keys(out).length) throw new Error('Bagian yang dipilih tidak ada di file backup');
  return out;
}

async function restore(sections) {
  const db = getDb();
  const done = {};
  for (const [name, obj] of Object.entries(sections)) {
    await db.ref(name).update(obj);     // gabung: data yang tidak ada di backup tetap dipertahankan
    done[name] = Object.keys(obj).length;
  }
  return done;
}

module.exports = { SECTIONS, buildBackup, runBackup, validateBackup, restore, gzip };
