// Hadiah kode redeem tipe "special". Format nilai kode:
//   mystery            kotak misteri: hadiah diacak
//   xp2[:JAM]          booster XP x2 (default 24 jam, 1-168)
//   title:TEKS[:HARI]  gelar di chat (TEKS 1-20 karakter, default 7 hari, 1-365)
//   glow[:HARI]        nama berkilau di chat (default 3 hari, 1-30)
//   chain              berantai: pemakai ke-1 dapat paling besar, makin ke belakang makin kecil
const DAY = 86400000, HOUR = 3600000;
const { grant } = require('./weeklyPrizeService');

const TITLE_RE = /^[\p{L}\p{N} .,!_+&'-]{1,20}$/u;
const int = (v, def, min, max) => { if (v === undefined || v === '') return def; const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

function parse(value) {
  const parts = String(value == null ? '' : value).trim().split(':');
  const kind = (parts[0] || '').trim().toLowerCase();
  if (kind === 'mystery' || kind === 'chain') return parts.length === 1 ? { kind } : null;
  if (kind === 'xp2') { const h = int(parts[1], 24, 1, 168); return h && parts.length <= 2 ? { kind, hours: h } : null; }
  if (kind === 'glow') { const d = int(parts[1], 3, 1, 30); return d && parts.length <= 2 ? { kind, days: d } : null; }
  if (kind === 'title') {
    const text = (parts[1] || '').trim(); const d = int(parts[2], 7, 1, 365);
    return TITLE_RE.test(text) && d && parts.length <= 3 ? { kind, text, days: d } : null;
  }
  return null;
}

// Kotak misteri: [bobot, hadiah, label zonk]
const MYSTERY = [
  [30, { limit: 10 }], [22, { limit: 25 }], [12, { limit: 50 }], [14, { days: 3 }], [8, { days: 7 }],
  [6, { unl: 1 }], [3, { unl: 3 }], [1, { days: 14, limit: 30 }], [4, null],
];
const ZONK = ['Zonk! Kotaknya kosong, coba lagi lain kali.', 'Zonk! Cuma angin yang keluar dari kotak.', 'Zonk! Belum rezekimu kali ini.'];
function pickMystery(rnd = Math.random) {
  const total = MYSTERY.reduce((a, x) => a + x[0], 0);
  let r = rnd() * total;
  for (const [w, rw] of MYSTERY) { if ((r -= w) < 0) return rw; }
  return MYSTERY[0][1];
}

// Berantai: pemakai ke-N
function chainReward(n) {
  if (n <= 1) return { days: 14, limit: 30 };
  if (n === 2) return { days: 7, limit: 15 };
  if (n === 3) return { days: 3 };
  return { limit: 10 };
}

const gotText = (g) => [g.days && `${g.days} hari Premium`, g.limit && `+${g.limit} limit`, g.unl && `${g.unl} hari Limit Tak Terbatas`].filter(Boolean).join(', ');

// Terapkan hadiah. ctx.usedCount = urutan pemakai kode ini (untuk "chain"). Mengembalikan { message, detail }.
async function apply(db, uid, role, value, ctx = {}, rnd = Math.random) {
  const p = parse(value);
  if (!p) {   // nilai lama bebas (access key): hanya disimpan di akun
    await db.ref(`users/${uid}/specialAccess`).set(String(value));
    return { message: 'Kode berhasil diredeem! (special)', detail: null };
  }
  const now = Date.now();
  if (p.kind === 'mystery') {
    const rw = pickMystery(rnd);
    if (!rw) { const m = ZONK[Math.floor(rnd() * ZONK.length)]; return { message: m, detail: m }; }
    const got = await grant(db, uid, rw);
    const t = gotText(got) || 'Hadiah Premium tidak bisa dipakai akun staff';
    return { message: `Kotak misteri terbuka! Kamu dapat ${t}`, detail: `Kotak misteri: ${t}` };
  }
  if (p.kind === 'chain') {
    const n = Math.max(1, Number(ctx.usedCount) || 1);
    const got = await grant(db, uid, chainReward(n));
    const t = gotText(got) || 'hadiah tidak bisa dipakai akun staff';
    return { message: `Kamu pemakai ke-${n}! Dapat ${t}`, detail: `Pemakai ke-${n}: ${t}` };
  }
  const ref = db.ref(`userXp/${uid}`);
  const read = async (k) => Number((await db.ref(`userXp/${uid}/${k}`).once('value')).val()) || 0;
  if (p.kind === 'xp2') {
    const cur = await read('boostUntil');
    const until = Math.max(now, cur) + p.hours * HOUR;
    await ref.update({ boostUntil: until });
    return { message: `Booster XP x2 aktif ${p.hours} jam`, detail: `Booster XP x2 selama ${p.hours} jam` };
  }
  if (p.kind === 'glow') {
    const cur = await read('glowUntil');
    await ref.update({ glowUntil: Math.max(now, cur) + p.days * DAY });
    return { message: `Nama berkilau aktif ${p.days} hari`, detail: `Nama berkilau di chat selama ${p.days} hari` };
  }
  await ref.update({ titleText: p.text, titleUntil: now + p.days * DAY });   // title
  return { message: `Gelar "${p.text}" aktif ${p.days} hari`, detail: `Gelar "${p.text}" di chat selama ${p.days} hari` };
}

// Deskripsi hadiah untuk pengumuman (tanpa angka rahasia); null kalau nilai lama bebas
function describe(value) {
  const p = parse(value);
  if (!p) return null;
  if (p.kind === 'mystery') return 'Kotak misteri (hadiah diacak)';
  if (p.kind === 'chain') return 'Hadiah berantai: makin cepat makin besar';
  if (p.kind === 'xp2') return `Booster XP x2 ${p.hours} jam`;
  if (p.kind === 'glow') return `Nama berkilau ${p.days} hari`;
  return `Gelar "${p.text}" ${p.days} hari`;
}

module.exports = { describe, parse, apply, pickMystery, chainReward, MYSTERY };
