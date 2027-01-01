/**
 * birthdayService — daftar ulang tahun untuk tema "Ulang Tahun" (system/birthdays).
 * Tiap entri { id, name, day, month }. Tema tampil otomatis di tampilan baru: 2 hari sebelum sampai 7 hari sesudah.
 */
const MAX = 40;
const DIM = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function cleanName(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20); }

function cleanRole(v) { return cleanName(v).slice(0, 24); }

// Bersihkan daftar dari klien. Melempar Error(pesan) kalau ada entri yang tidak valid.
function sanitize(list) {
  if (!Array.isArray(list)) throw new Error('Daftar ulang tahun tidak valid');
  if (list.length > MAX) throw new Error('Maksimal ' + MAX + ' orang');
  const out = {};
  list.forEach((x, i) => {
    const name = cleanName(x && x.name), day = Number(x && x.day), month = Number(x && x.month);
    if (!name) throw new Error('Nama wajib diisi (baris ' + (i + 1) + ')');
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > DIM[month - 1]) throw new Error('Tanggal lahir tidak valid: ' + name);
    const id = 'b' + String(i + 1).padStart(2, '0');
    const role = cleanRole(x && x.role);
    out[id] = role ? { name, role, day, month } : { name, day, month };
  });
  return out;
}

// Bawaan (sebelum owner pernah menyimpan daftar): ulang tahun owner. Setelah daftar disimpan, daftar itulah yang dipakai.
const DEFAULTS = [{ id: 'b01', name: 'Hanz', role: 'Owner', day: 7, month: 7 }];

// Bentuk untuk klien: [{id,name,role,day,month}]
function read(raw) {
  if (raw === undefined || raw === null) return DEFAULTS.map((x) => ({ ...x }));
  if (typeof raw !== 'object') return [];
  return Object.keys(raw).sort().map((id) => {
    const x = raw[id] || {};
    const name = cleanName(x.name), day = Number(x.day), month = Number(x.month);
    if (!name || !(month >= 1 && month <= 12) || !(day >= 1 && day <= DIM[month - 1])) return null;
    return { id, name, role: cleanRole(x.role), day, month };
  }).filter(Boolean).slice(0, MAX);
}

module.exports = { sanitize, read, cleanName, DEFAULTS };
