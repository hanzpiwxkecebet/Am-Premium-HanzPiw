// Utility functions

function formatDate(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  return d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  return d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDuration(ms) {
  if (!ms || ms < 0) return '-';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

function animateNumber(el, from, to, duration = 1000) {
  if (!el) return;
  from = Number(from) || 0;
  to = Number(to) || 0;
  const start = performance.now();
  const update = (time) => {
    const elapsed = time - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(from + (to - from) * eased);
    if (progress < 1) requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
}

function setButtonLoading(btn, loading = true) {
  if (!btn) return;
  if (loading) {
    btn.classList.add('loading');
    btn.disabled = true;
  } else {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

function showElement(el) { if (el) el.classList.remove('hidden'); }
function hideElement(el) { if (el) el.classList.add('hidden'); }

function createModal(title, content, buttons = []) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const btnHtml = buttons.map(b => `<button class="btn ${b.class || 'btn-secondary'}" data-action="${b.action}">${b.label}</button>`).join('');
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>${title}</h3>
        <button class="modal-close" aria-label="Close"><i class="ic ic-x"></i></button>
      </div>
      <div class="modal-body">${content}</div>
      ${buttons.length ? `<div class="modal-footer">${btnHtml}</div>` : ''}
    </div>`;

  const close = () => { overlay.style.animation = 'fadeIn 0.2s ease reverse'; setTimeout(() => overlay.remove(), 200); };

  overlay.querySelector('.modal-close').onclick = close;
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  for (const b of buttons) {
    const btn = overlay.querySelector(`[data-action="${b.action}"]`);
    if (!btn) continue;
    if (b.onClick) btn.addEventListener('click', () => { b.onClick(); if (b.close !== false) close(); });
    else if (b.action === 'close') btn.addEventListener('click', close); // tombol "Tutup"
  }

  document.body.appendChild(overlay);
  return { overlay, close };
}

function getStatusBadge(status) {
  const map = {
    completed: '<span class="badge badge-success">Berhasil</span>',
    failed: '<span class="badge badge-failed">Gagal</span>',
    pending: '<span class="badge badge-pending">Pending</span>',
    waiting_verification: '<span class="badge badge-pending">Menunggu</span>',
    verifying: '<span class="badge badge-pending">Verifying</span>',
    expired: '<span class="badge badge-failed">Kedaluwarsa</span>',
    failed_send: '<span class="badge badge-failed">Gagal kirim</span>',
    failed_system: '<span class="badge badge-pending">Gangguan sistem · limit kembali</span>',
  };
  return map[status] || `<span class="badge">${status}</span>`;
}

function getRoleBadge(role) {
  const labels = { owner: 'Owner', righthand: 'Tangan Kanan', manager: 'Manager', admin: 'Admin', moderator: 'Mod', premium: 'Premium', user: 'User' };
  const cls = { owner: 'badge-owner', righthand: 'badge-righthand', manager: 'badge-manager', admin: 'badge-admin', moderator: 'badge-moderator', premium: 'badge-premium', user: 'badge-user' };
  return `<span class="badge ${cls[role] || 'badge-user'}">${labels[role] || role}</span>`;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Link otomatis ───────────────────────────────────────────
// Teks di-escape DULU, baru URL (http://, https://, www.) dibungkus <a>. Aman dari XSS.
// Tanda baca di ujung URL (. , ; : ! ? ) ] ") tidak ikut jadi bagian link.
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

function linkify(text) {
  const src = String(text === null || text === undefined ? '' : text);
  let out = '';
  let last = 0;
  src.replace(URL_RE, (match, offset) => {
    let url = match;
    let tail = '';
    const m = url.match(/[.,;:!?)\]}>]+$/);
    if (m) { tail = m[0]; url = url.slice(0, -tail.length); }
    // ")" yang berpasangan dengan "(" di dalam URL (mis. wikipedia) tetap bagian URL
    if (tail.startsWith(')') && (url.match(/\(/g) || []).length > (url.match(/\)/g) || []).length) {
      url += ')'; tail = tail.slice(1);
    }
    if (!/^(?:https?:\/\/|www\.)[^\s]+\.[^\s]+/i.test(url) && !/^https?:\/\/localhost/i.test(url)) return match;
    const href = /^www\./i.test(url) ? 'https://' + url : url;
    out += escapeHtml(src.slice(last, offset));
    out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow" class="auto-link">${escapeHtml(url)}</a>`;
    out += escapeHtml(tail);
    last = offset + match.length;
    return match;
  });
  out += escapeHtml(src.slice(last));
  return out;
}

// Potong teks untuk preview tanpa memotong URL di tengah (link yang terpotong = link rusak)
function truncateText(text, max) {
  const src = String(text === null || text === undefined ? '' : text);
  if (src.length <= max) return { text: src, truncated: false };
  let end = max;
  URL_RE.lastIndex = 0;
  let m;
  while ((m = URL_RE.exec(src)) !== null) {
    const s = m.index, e = m.index + m[0].length;
    if (s < max && e > max) { end = e; break; }
    if (s >= max) break;
  }
  return { text: src.slice(0, end), truncated: end < src.length };
}

// Preview pengumuman: dipotong aman + link bisa diklik
function linkifyPreview(text, max) {
  const r = truncateText(text, max);
  return linkify(r.text) + (r.truncated ? '...' : '');
}

// Logo metode daftar/login. Semua pakai logo custom (CSS), tanpa emoji:
//  google = logo Google, email = logo Gmail (alamat gmail.com) atau ikon amplop (domain lain), username = ikon @
function providerIcon(method, email) {
  if (method === 'google') return '<i class="pv pv-google" title="Google"></i>';
  if (method === 'username') return '<span class="pv-at" title="Username"><i class="ic ic-at"></i></span>';
  if (method === 'email') {
    const isGmail = /@(gmail|googlemail)\.com$/i.test(String(email || ''));
    return isGmail ? '<i class="pv pv-gmail" title="Gmail"></i>' : '<span class="pv-at" title="Email"><i class="ic ic-mail"></i></span>';
  }
  return '';
}

function providerLabel(method, email) {
  if (method === 'google') return 'Google';
  if (method === 'username') return 'Username';
  if (method === 'email') return /@(gmail|googlemail)\.com$/i.test(String(email || '')) ? 'Gmail' : 'Email';
  return '-';
}

// Sel tabel admin: "Daftar via" + (kalau ada) metode login terakhir
function providerCell(u) {
  const main = u.provider && u.provider !== 'unknown'
    ? `<div class="pv-line">${providerIcon(u.provider, u.email)}<span>${providerLabel(u.provider, u.email)}</span></div>`
    : '<div class="pv-line" style="color:var(--text-muted)">-</div>';
  const last = u.lastLoginMethod
    ? `<div class="pv-sub">Login terakhir ${providerIcon(u.lastLoginMethod, u.email)}<span>${providerLabel(u.lastLoginMethod, u.email)}</span></div>`
    : '';
  return `<div class="pv-cell">${main}${last}</div>`;
}

// Avatar kecil (thumbnail 64px dari server, atau huruf pertama nama)
function avatarSm(u) {
  const m = String((u && (u.name || u.username)) || 'U').match(/[\p{L}\p{N}]/u);
  const initial = (m ? m[0] : 'U').toUpperCase();
  const thumb = u && u.photoThumb && /^data:image\//.test(u.photoThumb) ? u.photoThumb : '';
  return `<span class="ava-sm">${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy">` : escapeHtml(initial)}</span>`;
}

function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function renderError(container, message, onRetry) {
  if (!container) return;
  container.innerHTML = `
    <div class="empty-state error-state">
      <div class="empty-icon"><i class="ic ic-alert"></i></div>
      <div style="margin-bottom:14px">${escapeHtml(message || 'Gagal memuat data')}</div>
      ${onRetry ? '<button class="btn btn-secondary btn-sm" data-retry><i class="ic ic-refresh"></i> Coba lagi</button>' : ''}
    </div>`;
  const btn = container.querySelector('[data-retry]');
  if (btn && onRetry) btn.addEventListener('click', onRetry);
}

// Salin teks ke clipboard (cadangan untuk browser/WebView yang menolak navigator.clipboard)
async function copyText(text) {
  text = String(text == null ? '' : text);
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* lanjut ke cadangan */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy'); ta.remove(); return !!ok;
  } catch (e) { return false; }
}

// Unduh teks sebagai file (mis. CSV). BOM supaya Excel membaca UTF-8 dengan benar.
function downloadText(filename, text, mime) {
  const blob = new Blob(['\ufeff' + text], { type: (mime || 'text/csv') + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
}

// Satu sel CSV: kutip ganda dilipat, dan awalan = + - @ dinetralkan (cegah formula Excel)
function csvCell(v) {
  let t = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}

// ─── PP bergerak ────────────────────────────────────────────
// URL animasi dari server: /api/public/avatar/<uid>.gif|mp4?v=...  (GIF = <img>, MP4 = <video> loop tanpa suara)
function isAnimUrl(u) { return typeof u === 'string' && /^\/api\/public\/avatar\/[A-Za-z0-9_-]+\.(gif|mp4)(\?|$)/.test(u); }
function mediaEl(url, extraStyle) {
  const st = 'width:100%;height:100%;object-fit:cover;display:block;' + (extraStyle || '');
  if (/\.mp4(\?|$)/.test(url) && isAnimUrl(url)) {
    const v = document.createElement('video');
    v.src = url; v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('loop', ''); v.setAttribute('autoplay', '');
    v.preload = 'auto'; v.disablePictureInPicture = true; v.style.cssText = st; v.style.pointerEvents = 'none';
    const go = () => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    v.addEventListener('loadeddata', go); setTimeout(go, 300);
    return v;
  }
  const img = document.createElement('img');
  img.alt = ''; img.src = url; img.style.cssText = st; img.decoding = 'async';
  return img;
}

// Pratinjau MP4 lokal (blob URL) di modal
function mediaElBlob(url) {
  const v = document.createElement('video');
  v.src = url; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', '');
  v.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'; v.play && v.play().catch(() => {});
  return v;
}

// Unggah berkas animasi per potongan 512KB. base = '/api/auth/anim' atau '/api/admin/users/<uid>/anim'.
async function uploadAnim(file, type, base, onProgress) {
  const st = await AMApp.apiCall('POST', base + '/start', { type, size: file.size });
  const cs = (st.data && st.data.chunkSize) || 512 * 1024, n = (st.data && st.data.chunks) || Math.ceil(file.size / cs);
  for (let i = 0; i < n; i++) {
    const data = await new Promise((ok, no) => {
      const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('File tidak bisa dibaca'));
      r.readAsDataURL(file.slice(i * cs, Math.min(file.size, (i + 1) * cs)));
    });
    let tries = 0;
    for (;;) { try { await AMApp.apiCall('POST', base + '/chunk', { index: i, data }, {}, 30000); break; } catch (e) { if (++tries >= 3) throw e; } }
    if (onProgress) onProgress(Math.round(((i + 1) / n) * 100));
  }
}

// Baca file foto dari perangkat -> { photoURL(256), photoThumb(64), anim?, previewUrl }.
// GIF boleh untuk semua user, MP4 hanya owner (allowMp4). Foto diam = frame pertama animasi.
async function photoFromFile(file, allowMp4) {
  const name = String(file.name || '').toLowerCase();
  const isMp4 = file.type === 'video/mp4' || (!file.type && /\.mp4$/.test(name));
  const isGif = file.type === 'image/gif';
  if (isMp4 && !allowMp4) throw new Error('MP4 khusus owner. Pakai GIF.');
  if (!isMp4 && !/^image\//.test(file.type)) throw new Error(allowMp4 ? 'File harus gambar, GIF, atau MP4' : 'File harus gambar atau GIF');
  if ((isGif || isMp4) && file.size > 5 * 1024 * 1024) throw new Error((isMp4 ? 'MP4' : 'GIF') + ' maksimal 5 MB');
  if (!isGif && !isMp4 && file.size > 2 * 1024 * 1024) throw new Error('Ukuran foto maksimal 2 MB');
  // Salin ke memori sekarang juga: di HP, berkas pilihan sering "kadaluarsa" kalau dibaca belakangan (apalagi per potongan saat unggah)
  if (isGif || isMp4) {
    try { file = new Blob([await file.arrayBuffer()], { type: isMp4 ? 'video/mp4' : 'image/gif' }); }
    catch (e) { throw new Error('File tidak bisa dibaca. Pilih ulang dari penyimpanan HP (bukan dari Drive/cloud).'); }
  }
  const objUrl = URL.createObjectURL(file);
  try {
    let src, w, h;
    if (isMp4) {
      const v = document.createElement('video');
      v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
      // Di Chrome Android, video yang tidak ada di halaman sering tidak mau memuat data -> tempel tersembunyi dulu
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      document.body.appendChild(v);
      try {
        await new Promise((ok, no) => {
          let done = false;
          const fin = (fn, a) => { if (!done) { done = true; clearTimeout(t); fn(a); } };
          const t = setTimeout(() => fin(no, new Error('Video terlalu lama dibaca. Coba MP4 lain.')), 12000);
          v.addEventListener('loadeddata', () => fin(ok));
          v.addEventListener('canplay', () => fin(ok));
          v.addEventListener('error', () => fin(no, new Error('Video tidak didukung browser ini (biasanya karena kodek H.265/HEVC). Ubah dulu ke MP4 H.264.')));
          v.src = objUrl; v.load();
          const p = v.play(); if (p && p.catch) p.catch(() => {});
        });
        try { v.pause(); v.currentTime = 0.05; await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 800); }); } catch (e) { /* pakai frame yang ada */ }
        w = v.videoWidth; h = v.videoHeight;
        src = v;
        const draw = (size, q) => { const side = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = 'high'; x.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size); return c.toDataURL('image/jpeg', q); };
        if (!w || !h) throw new Error('Video tidak punya gambar yang bisa dibaca');
        const out = { photoURL: draw(256, 0.82), photoThumb: draw(64, 0.75), anim: { type: 'mp4' }, animFile: file, previewUrl: objUrl, previewIsVideo: true };
        return out;
      } finally { v.remove(); }
    } else {
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('Gambar tidak bisa dibaca. Coba JPG, PNG, WebP, atau GIF.')); img.src = objUrl; });
      src = img; w = img.naturalWidth; h = img.naturalHeight;
    }
    if (!w || !h) throw new Error('File tidak bisa dibaca');
    const sq = (size, q) => {
      const side = Math.min(w, h), c = document.createElement('canvas'); c.width = c.height = size;
      const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = 'high';
      x.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
      return c.toDataURL('image/jpeg', q);
    };
    const out = { photoURL: sq(256, 0.82), photoThumb: sq(64, 0.75) };
    if (isGif || isMp4) {
      out.anim = { type: isMp4 ? 'mp4' : 'gif' }; out.animFile = file; // berkas diunggah per potongan oleh uploadAnim()
      out.previewUrl = objUrl; out.previewIsVideo = isMp4; // objUrl dibiarkan hidup untuk pratinjau
    } else { out.previewUrl = out.photoURL; URL.revokeObjectURL(objUrl); }
    return out;
  } catch (e) { URL.revokeObjectURL(objUrl); throw e; }
}

// ─── Warna role custom (Owner & Tangan Kanan) ───────────────
// Warna dipilih owner, disimpan di server, dibaca semua halaman lewat variabel CSS (badge di samping nama + garis bubble chat).
const ROLE_COLOR_KEY = 'am_role_colors';
function applyRoleColors(map) {
  const root = document.documentElement.style;
  ['owner', 'righthand'].forEach((r) => {
    const hex = map && /^#[0-9a-f]{6}$/i.test(map[r] || '') ? map[r] : '';
    const names = ['--rcol-' + r, '--rcol-' + r + '-fg', '--rcb1-' + r, '--rcb2-' + r, '--rcbg-' + r];
    if (!hex) { names.forEach((n) => root.removeProperty(n)); return; }
    const n = parseInt(hex.slice(1), 16), R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255;
    const mix = (a, b, t) => Math.round(a + (b - a) * t);
    const lum = (0.299 * R + 0.587 * G + 0.114 * B) / 255;
    root.setProperty('--rcol-' + r, hex);
    root.setProperty('--rcol-' + r + '-fg', lum > 0.6 ? '#111111' : '#ffffff');
    root.setProperty('--rcb1-' + r, 'rgb(' + mix(R, 0, 0.25) + ',' + mix(G, 0, 0.25) + ',' + mix(B, 0, 0.25) + ')');
    root.setProperty('--rcb2-' + r, 'rgb(' + mix(R, 255, 0.55) + ',' + mix(G, 255, 0.55) + ',' + mix(B, 255, 0.55) + ')');
    root.setProperty('--rcbg-' + r, 'rgba(' + R + ',' + G + ',' + B + ',.28)');
  });
}
async function loadRoleColors() {
  try { applyRoleColors(JSON.parse(localStorage.getItem(ROLE_COLOR_KEY) || 'null')); } catch (e) { /* abaikan */ }
  try {
    const r = await fetch('/api/public/role-colors', { credentials: 'omit' });
    const j = await r.json();
    if (j && j.success) { applyRoleColors(j.data); try { localStorage.setItem(ROLE_COLOR_KEY, JSON.stringify(j.data)); } catch (e) { /* abaikan */ } }
  } catch (e) { /* offline: pakai warna tersimpan */ }
}
try { loadRoleColors(); } catch (e) { /* abaikan */ }

window.Utils = { applyRoleColors, loadRoleColors, isAnimUrl, mediaEl, mediaElBlob, photoFromFile, uploadAnim, copyText, downloadText, csvCell, linkify, truncateText, linkifyPreview, renderError, formatDate, formatDateShort, formatDuration, animateNumber, setButtonLoading, showElement, hideElement, createModal, getStatusBadge, getRoleBadge, escapeHtml, debounce, providerIcon, providerLabel, providerCell, avatarSm };
