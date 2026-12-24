/**
 * accessService — akses menu panel per staf (moderator / admin / manager).
 * Disimpan di users/{uid}/menuAccess = { overview:true, announce:false, ... } (hanya server yang menulis).
 * Belum pernah diatur (menuAccess kosong) -> akses mengikuti role seperti sebelumnya.
 * Owner selalu akses penuh. Menu halaman Owner (Sistem, Danger Zone, Staff, dll) bawaannya khusus owner,
 * tapi bisa diberikan ke staf oleh owner lewat bot (hanya owner yang bisa memakai perintah itu).
 */
const LEVEL = { user: 0, premium: 1, moderator: 2, admin: 3, manager: 4, righthand: 5, owner: 6 };
// Tangan Kanan: semua menu seperti owner, kecuali yang berbahaya (selalu terkunci)
const LOCKED_FOR_RIGHTHAND = ['danger'];

// min = role minimum untuk akses bawaan
const MENUS = [
  { id: 'overview', label: 'Overview', min: 'manager' },
  { id: 'announce', label: 'Pengumuman', min: 'moderator' },
  { id: 'emails', label: 'Email Sistem', min: 'admin' },
  { id: 'work', label: 'Papan Kerja', min: 'moderator' },
  { id: 'users', label: 'Semua User', min: 'manager' },
  { id: 'redeem', label: 'Redeem', min: 'manager' },
  { id: 'logs', label: 'Log Lengkap', min: 'manager' },
  // Menu halaman Owner: bawaan khusus owner, bisa diberikan owner ke staf lewat bot
  { id: 'staff', label: 'Staff & Tim', min: 'owner' },
  { id: 'ops', label: 'Statistik & Backup', min: 'owner' },
  { id: 'community', label: 'Komunitas', min: 'owner' },
  { id: 'stickers', label: 'Stiker Chat', min: 'owner' },
  { id: 'audio', label: 'Audio', min: 'owner' },
  { id: 'system', label: 'Sistem', min: 'owner' },
  { id: 'danger', label: 'Danger Zone', min: 'owner' },
];
const MENU_IDS = MENUS.map((m) => m.id);
const STAFF = ['moderator', 'admin', 'manager', 'righthand'];

const isStaffRole = (role) => STAFF.includes(role);

// Hasil akhir {menuId: boolean}
function effective(role, menuAccess) {
  const out = {};
  if (role === 'owner') { MENU_IDS.forEach((id) => { out[id] = true; }); return out; }
  if (role === 'righthand') { MENU_IDS.forEach((id) => { out[id] = !LOCKED_FOR_RIGHTHAND.includes(id); }); return out; }
  const staff = isStaffRole(role);
  const explicit = menuAccess && typeof menuAccess === 'object' && !Array.isArray(menuAccess);
  for (const m of MENUS) {
    if (!staff) out[m.id] = false;
    else if (explicit) out[m.id] = m.id === 'work' && menuAccess.work === undefined ? true : menuAccess[m.id] === true; // Papan Kerja: bawaan terbuka untuk semua staf, kecuali owner mematikannya
    else out[m.id] = (LEVEL[role] || 0) >= LEVEL[m.min];
  }
  return out;
}

const can = (user, id) => !!(user && effective(user.role, user.menuAccess)[id]);

// Express middleware: harus login (verifyToken sebelumnya) dan punya akses menu
function requireMenu(id) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Tidak terautentikasi' });
    if (!can(req.user, id)) return res.status(403).json({ success: false, message: 'Akses ditolak: menu ini belum diberikan ke akun kamu' });
    next();
  };
}

// Lolos kalau punya salah satu menu
function requireAnyMenu(ids) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Tidak terautentikasi' });
    if (!ids.some((id) => can(req.user, id))) return res.status(403).json({ success: false, message: 'Akses ditolak: menu ini belum diberikan ke akun kamu' });
    next();
  };
}

// Normalisasi input pengaturan: { id: boolean } hanya untuk menu yang dikenal
function sanitize(map) {
  const out = {};
  for (const id of MENU_IDS) out[id] = !!(map && map[id] === true);
  return out;
}

module.exports = { LEVEL, LOCKED_FOR_RIGHTHAND, MENUS, MENU_IDS, STAFF, isStaffRole, effective, can, requireMenu, requireAnyMenu, sanitize };
