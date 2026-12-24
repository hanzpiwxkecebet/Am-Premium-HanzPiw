// Keistimewaan Premium. "perk" = premium aktif atau staff (staff tidak kalah dari Premium).
// Role 'premium' otomatis turun ke 'user' saat masa aktif habis (lihat premiumService), jadi semua keistimewaan ikut hilang.
const STAFF = ['moderator', 'admin', 'manager', 'righthand', 'owner'];
const isPerk = (role) => role === 'premium' || STAFF.includes(role);
const isPremium = (role) => role === 'premium';
const XP_MULT = 2;                      // XP Premium x2
const GUARANTEE_PER_DAY = 3;            // garansi limit: maks 3 pengembalian per hari
const AUTO_SWAP_TRIES = 2;              // ganti email otomatis maks 2x saat kirim verifikasi gagal
module.exports = { isPerk, isPremium, XP_MULT, GUARANTEE_PER_DAY, AUTO_SWAP_TRIES, STAFF };
