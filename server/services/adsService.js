// Iklan popup (sekali sehari di Home). Dikelola owner di panel; bawaan di bawah dipakai kalau belum pernah diatur.
const DEFAULT_ADS = [
  { id: 'ch-info', label: 'IKLAN', title: 'Gabung Saluran Informasi Website', text: 'Dapatkan update fitur terbaru, info maintenance, dan pengumuman AM Premium langsung di WhatsApp kamu. Gratis & tanpa spam!', button: 'JOIN SALURAN INFO', url: 'https://whatsapp.com/channel/0029VbEJInnA2pLGEGi6rT1g', enabled: true },
  { id: 'ch-main', label: 'IKLAN', title: 'Gabung Saluran Utama HanzPiw', text: 'Ikuti saluran utama untuk promo, info produk, dan kabar terbaru dari HanzPiw. Gratis & tanpa spam!', button: 'JOIN SALURAN UTAMA', url: 'https://whatsapp.com/channel/0029VbDvpID7oQhXPaT1ar1B', enabled: true },
  { id: 'grp', label: 'IKLAN', title: 'Gabung Grup WhatsApp HanzPiw', text: 'Ngobrol bareng member lain, tanya-tanya, dan dapat bantuan langsung di grup komunitas HanzPiw.', button: 'JOIN GRUP WHATSAPP', url: 'https://chat.whatsapp.com/IYNDbzXbZ4TLJOi9kHQQlh?s=cl&p=a&iam=2', enabled: true },
  { id: 'trk', label: 'DUKUNG', title: 'Traktir HanzPiw', text: 'Suka dengan website ini? Dukung pengembangannya lewat Trakteer supaya fitur-fitur baru terus hadir.', button: 'TRAKTIR SEKARANG', url: 'https://trakteer.id/hanzpiww', enabled: true },
];
const MAX_ADS = 8;
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().substring(0, n);

// Rapikan daftar iklan dari input owner: hanya link https, panjang dibatasi, id unik.
function cleanAds(input) {
  const arr = Array.isArray(input) ? input : [];
  const out = [], seen = new Set();
  for (const a of arr.slice(0, MAX_ADS)) {
    if (!a || typeof a !== 'object') continue;
    const url = String(a.url || '').trim();
    if (!/^https:\/\/[^\s]{4,500}$/.test(url)) continue;
    const title = str(a.title, 80); if (!title) continue;
    let id = str(a.id, 24).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'ad' + (out.length + 1);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    out.push({ id, label: str(a.label, 14) || 'IKLAN', title, text: str(a.text, 240), button: str(a.button, 30) || 'BUKA', url, enabled: a.enabled !== false });
  }
  return out;
}
const adsOf = (sys) => (Array.isArray(sys && sys.ads) ? sys.ads : DEFAULT_ADS);

module.exports = { DEFAULT_ADS, MAX_ADS, cleanAds, adsOf };
