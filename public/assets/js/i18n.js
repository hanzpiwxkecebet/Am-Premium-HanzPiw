// Pilihan bahasa Indonesia / English. Bahasa asli situs adalah Indonesia; saat English dipilih, teks yang
// cocok dengan kamus di bawah diganti otomatis (termasuk konten yang muncul belakangan).
(function () {
  'use strict';
  if (window.I18n) return;
  var KEY = 'am_lang';
  function get() { try { var v = localStorage.getItem(KEY); return v === 'en' ? 'en' : 'id'; } catch (e) { return 'id'; } }
  var lang = get();

  var EN = {
    // umum
    'Batal': 'Cancel', 'Simpan': 'Save', 'Kirim': 'Send', 'Keluar': 'Log out', 'Semua': 'All', 'Berhasil': 'Success', 'Gagal': 'Failed', 'Hari Ini': 'Today',
    'Memeriksa...': 'Checking...', 'Memuat chat...': 'Loading chat...', 'Reset': 'Reset',
    // dashboard
    'Aksi Cepat': 'Quick Actions', 'Sisa Limit Hari Ini': 'Remaining Limit Today', 'Statistik Global': 'Global Stats', 'Status Layanan': 'Service Status',
    'Total Proses': 'Total Processes', 'Sukses Rate': 'Success Rate', 'Pengumuman': 'Announcements', 'Update & pengumuman': 'Updates & announcements',
    'Hubungi Owner': 'Contact Owner', 'Komunitas & Kontak': 'Community & Contact', 'Panel Admin': 'Admin Panel', 'Semua pengguna': 'All users',
    'Channel Informasi AM': 'AM Info Channel', 'Channel Utama HanzPiw': 'HanzPiw Main Channel', 'Channel Telegram': 'Telegram Channel', 'Info website AM Premium': 'AM Premium website info',
    '0 dipakai': '0 used', '/ 20 limit': '/ 20 limit',
    // generator
    'Generate akun Alight Motion Premium': 'Generate Alight Motion Premium accounts', 'Metode Email': 'Email Method', 'Email Sendiri': 'Own Email', 'Email Sistem': 'System Email',
    'Pilih Email Sistem': 'Choose System Email', 'Mulai Generate': 'Start Generating', 'Generate Lagi': 'Generate Again', 'Batalkan': 'Cancel', 'Progress Log': 'Progress Log',
    'Cek Email Kamu': 'Check Your Email', 'Email Kamu': 'Your Email', 'Buka Inbox': 'Open Inbox', 'Link Verifikasi': 'Verification Link', 'Submit Verifikasi': 'Submit Verification',
    'Sisa limit:': 'Remaining limit:', 'Ambil link di inbox': 'Get the link from your inbox', 'Verifikasi akan dikirim ke email ini': 'Verification will be sent to this email',
    'Kembali ke sini, tempel link di kolom bawah, lalu Submit.': 'Come back here, paste the link below, then Submit.', '(terbuka di tab baru).': '(opens in a new tab).',
    // history
    'Riwayat aktivitas generator': 'Generator activity history',
    // redeem
    'Masukkan Kode Redeem': 'Enter Redeem Code', 'Redeem Sekarang': 'Redeem Now', 'Riwayat Redeem': 'Redeem History', 'Jenis Kode': 'Code Types', 'Akses Premium': 'Premium Access',
    'Akses khusus': 'Special access', 'Tambah limit harian': 'Add daily limit', 'Gunakan kode redeem kamu': 'Use your redeem code',
    'Dapatkan limit tambahan, premium, atau akses khusus': 'Get extra limit, premium, or special access',
    // updates
    'Pengumuman terbaru dari admin': 'Latest announcements from admin',
    // profile
    'Profil': 'Profile', 'Informasi dan pengaturan akun': 'Account information and settings', 'Edit Nama': 'Edit Name', 'Edit Username': 'Edit Username', 'Ganti Foto Profil': 'Change Profile Photo',
    'Ganti Password': 'Change Password', 'Reset Password via Email': 'Reset Password via Email', 'Bergabung': 'Joined', 'Install Aplikasi': 'Install App', 'Suara Notifikasi': 'Notification Sound',
    'Channel Telegram Utama': 'Main Telegram Channel', 'Dark Mode': 'Dark Mode',
    // chat
    'Global Chat': 'Global Chat', 'Umum': 'General', 'Jual-Beli': 'Buy & Sell', 'Bantuan': 'Help', 'Pesan baru': 'New messages', 'Buat polling': 'Create poll', 'Kirim polling': 'Send poll',
    'Merekam suara…': 'Recording voice…', 'Gambar siap dikirim': 'Image ready to send', 'Teruskan lagu ke chat': 'Share song to chat',
  };
  var EXTRA = {
    // login / register / maintenance
    'Masuk': 'Log in', 'atau': 'or', 'Lanjutkan dengan Google': 'Continue with Google', 'Belum punya akun?': "Don't have an account?", 'Daftar sekarang': 'Sign up now',
    'Lupa password?': 'Forgot password?', 'Password': 'Password', 'Username': 'Username', 'Daftar Akun': 'Create Account', 'Nama Lengkap': 'Full Name', '3-20 karakter, huruf kecil, angka, underscore': '3-20 characters, lowercase, numbers, underscore',
    '≥ 8 karakter': '≥ 8 characters', 'Huruf besar': 'Uppercase', 'Huruf kecil': 'Lowercase', 'Angka': 'Number', 'Konfirmasi Password': 'Confirm Password', 'Buat Akun': 'Create Account',
    'Sudah punya akun?': 'Already have an account?', 'Masuk sekarang': 'Log in now', 'Sistem sedang dalam pemeliharaan.': 'The system is under maintenance.', 'Kami akan kembali secepatnya.': "We'll be back soon.",
    'Cek Status': 'Check Status', 'Auto-check dalam': 'Auto-check in',
    // pesan toast umum
    'Aplikasi sedang di-install': 'App is being installed', 'Browser tidak mendukung rekam suara': 'This browser does not support voice recording', 'Email disalin': 'Email copied', 'Email reset password dikirim!': 'Password reset email sent!',
    'File harus berupa gambar': 'File must be an image', 'Gagal keluar': 'Failed to log out', 'Gagal membuka chat': 'Failed to open chat', 'Gagal memuat pesan lama': 'Failed to load older messages',
    'Generate berhasil!': 'Generate successful!', 'Izin mikrofon ditolak': 'Microphone permission denied', 'Link tersalin': 'Link copied', 'Masukkan email yang valid': 'Enter a valid email',
    'Masukkan kode redeem yang valid': 'Enter a valid redeem code', 'Nama diperbarui': 'Name updated', 'Nama terlalu pendek': 'Name is too short', 'Password berhasil diganti': 'Password changed successfully',
    'Password minimal 8 karakter': 'Password must be at least 8 characters', 'Password tidak cocok': 'Passwords do not match', 'Paste link verifikasi dari email': 'Paste the verification link from your email',
    'Pesan dipin': 'Message pinned', 'Pesan suara gagal dimuat': 'Voice message failed to load', 'Pilih email sistem terlebih dahulu': 'Choose a system email first', 'Pilih foto dulu': 'Choose a photo first',
    'Proses dibatalkan': 'Process cancelled', 'Push aktif di perangkat ini': 'Push enabled on this device', 'Push dimatikan': 'Push disabled', 'Rekaman terlalu besar, coba lebih singkat': 'Recording too large, try a shorter one',
    'Session expired, mulai ulang': 'Session expired, start again', 'Ukuran foto maksimal 2 MB': 'Photo size max 2 MB', 'Username diperbarui': 'Username updated', 'Verifikasi gagal. Link tidak valid?': 'Verification failed. Invalid link?',
    'Silakan login ulang sebelum ganti password': 'Please log in again before changing your password', 'Lagu ini sudah tidak ada di playlist': 'This song is no longer in the playlist',
    // pesan dari server
    'Pesan kosong': 'Empty message', 'Terlalu cepat, coba lagi sebentar.': 'Too fast, try again shortly.', 'Jangan mengirim pesan yang sama berulang-ulang.': "Don't send the same message repeatedly.",
    'Kode referral tidak ditemukan': 'Referral code not found', 'Kamu sudah pernah memakai kode referral': 'You have already used a referral code', 'Tidak bisa memakai kode sendiri': "You can't use your own code",
    'Program referral sedang tidak aktif': 'Referral program is currently inactive', 'Kode redeem tidak valid': 'Invalid redeem code',
    // profil/ chat tambahan
    'Bahasa / Language': 'Language', 'Panduan Singkat': 'Quick Guide', 'Ajak Teman (Referral)': 'Invite Friends (Referral)', 'Salin': 'Copy', 'Pakai': 'Apply', 'Memuat…': 'Loading…',
    'Lewati': 'Skip', 'Lanjut': 'Next', 'Lirik': 'Lyrics', 'Belum ada lirik untuk lagu ini.': 'No lyrics for this song yet.', 'Memuat lirik…': 'Loading lyrics…', 'Lirik gagal dimuat.': 'Failed to load lyrics.',
    'Percakapan': 'Conversations', 'Belum ada DM. Cari nama atau @username di atas.': 'No DMs yet. Search a name or @username above.', 'User tidak ditemukan': 'User not found',
    'Beri reaksi': 'React', 'Terkirim': 'Sent', 'Hapus dari favorit': 'Remove from favorites', 'Tambah ke favorit': 'Add to favorites'
  };
  Object.keys(EXTRA).forEach(function (k) { EN[k] = EXTRA[k]; });
  var MORE = {
    'Aktif': 'Active', 'AKTIF': 'ACTIVE', 'Nonaktif': 'Inactive', 'Tidak Aktif': 'Inactive', 'Penting': 'Important',
    'Gagal memuat': 'Failed to load', 'Tidak dapat diperiksa': 'Cannot be checked', 'Gagal memuat pengumuman': 'Failed to load announcements',
    'Firebase SDK gagal dimuat. Periksa koneksi internet lalu refresh halaman.': 'Firebase SDK failed to load. Check your internet connection and refresh the page.',
    'Generator Dikunci': 'Generator Locked', 'Fitur Generate sedang ditutup sementara.': 'The Generate feature is temporarily closed.', 'Silakan kembali lagi nanti.': 'Please come back later.',
    'Fitur Generate sedang dikunci oleh owner. Silakan coba lagi nanti.': 'The Generate feature has been locked by the owner. Please try again later.', 'Kembali ke Home': 'Back to Home',
    'Link verifikasi sudah dikirim. Buka email dan copy link verifikasinya.': 'Verification link sent. Open your email and copy the verification link.',
    'Tunggu email verifikasi masuk, lalu salin link verifikasinya.': 'Wait for the verification email, then copy the verification link.',
    'Email ini dikunci untukmu sampai kamu submit. Selesaikan dulu supaya bisa dipakai user lain.': 'This email is locked for you until you submit. Finish it so other users can use it.',
    'Salin email': 'Copy email', 'Paste link verifikasi dari email...': 'Paste the verification link from your email...',
    'Cari berdasarkan ID...': 'Search by ID...', 'Server sedang sibuk': 'Server is busy', 'Coba lagi': 'Try again',
    'Galeri': 'Gallery', 'Kamera': 'Camera', 'Stiker': 'Stickers', 'Polling': 'Poll', 'Lampiran': 'Attach', 'Rekam suara': 'Record voice',
    'Kembali': 'Back', 'Lepas pin': 'Unpin', 'Kembali ke daftar DM': 'Back to DM list', 'Batal teruskan lagu': 'Cancel sharing song', 'Batal balas': 'Cancel reply', 'Hapus gambar': 'Remove image', 'Batal rekam': 'Cancel recording',
    'Ketik pesan... (/closegc, /opengc)': 'Type a message... (/closegc, /opengc)',
    'Izin diblokir di pengaturan browser': 'Permission blocked in browser settings', 'Notifikasi tag & DM walau website ditutup': 'Tag & DM notifications even when the site is closed',
    'Browser tidak mendukung': 'Browser not supported', 'Program referral sedang tidak aktif.': 'The referral program is currently inactive.', 'Gagal memuat referral.': 'Failed to load referral.',
    'Kamu sudah memakai kode referral.': 'You have already used a referral code.', 'Kode referral tidak valid': 'Invalid referral code', 'Kode ini sudah mencapai batas referral': 'This code has reached its referral limit',
    'Koneksi bermasalah. Coba refresh halaman.': 'Connection problem. Try refreshing the page.',
    'Sedang Pemeliharaan': 'Under Maintenance', 'Mohon maaf atas ketidaknyamanan ini. Tim kami sedang bekerja keras untuk meningkatkan layanan.': 'Sorry for the inconvenience. Our team is working hard to improve the service.',
    'Backsound gagal dimuat': 'Backsound failed to load', 'Ketuk untuk memutar backsound': 'Tap to play backsound', 'Matikan backsound': 'Turn off backsound', 'Nyalakan backsound': 'Turn on backsound', 'Buka playlist lagu': 'Open song playlist',
    'Tim AM Premium': 'AM Premium Team',
    'Menu Panel': 'Panel Menu', 'Tampilan Menu': 'Menu view', 'Tampilan Panel': 'Panel view', 'Tab (lama)': 'Tabs (old)',
    'Panel': 'Panel', 'Manajemen': 'Management', 'Sistem': 'System', 'Log Lengkap': 'Full Logs', 'Staff & Tim': 'Staff & Team',
    'Semua User': 'All Users', 'Email Sistem': 'System Emails', 'Statistik & Backup': 'Stats & Backup', 'Stiker Chat': 'Chat Stickers',
    'Menu ini khusus Owner': 'This menu is for Owner only', 'Menu ini khusus Manager ke atas': 'This menu is for Manager and above',
    'Menu ini khusus Admin ke atas': 'This menu is for Admin and above', 'Menu ini khusus Moderator ke atas': 'This menu is for Moderator and above',

    'Mode Hemat Data': 'Data Saver Mode', 'Otomatis': 'Automatic', 'Install Aplikasi': 'Install App', 'Mengerti': 'Got it', 'Mengedit pesan': 'Editing message', 'Edit': 'Edit',
    'Ketuk untuk memuat gambar (hemat data)': 'Tap to load image (data saver)', 'Pasang sebagai aplikasi biar lebih cepat dibuka.': 'Install as an app for faster access.',
    'Batas waktu edit (5 menit) sudah lewat': 'Edit time limit (5 minutes) has passed', 'Gagal mengedit': 'Failed to edit', 'Mode hemat data aktif': 'Data saver is on', 'Mode hemat data mati': 'Data saver is off',
    'Papan Peringkat': 'Leaderboard', 'Papan Peringkat Mingguan': 'Weekly Leaderboard', 'Frame Foto Profil': 'Profile Photo Frame', 'Tema Profil': 'Profile Theme', 'Komunitas': 'Community',
    'Giveaway': 'Giveaway', 'Ikut': 'Join', 'Sudah ikut ✓': 'Joined ✓', 'Batalkan': 'Cancel', 'Akhiri sekarang': 'End now', 'Kuis harian': 'Daily quiz', 'Peringkat': 'Rank',
    'Pin dari': 'Pinned by', 'PIN DARI': 'PINNED BY', 'Pengumuman': 'Announcements', 'PENGUMUMAN': 'ANNOUNCEMENTS',
    'Perangkat ini sudah dipakai akun lain': 'This device is already used by another account', 'Memuat...': 'Loading...', 'Tidak ada data': 'No data', 'Belum ada riwayat': 'No history yet'
  };
  Object.keys(MORE).forEach(function (k) { EN[k] = MORE[k]; });
  // Kalimat dengan angka/nama di dalamnya: [pola, pengganti]
  var RULES = [
    [/^(\d+) dipakai hari ini$/, '$1 used today'],
    [/^Pin dari (.+)$/, 'Pinned by $1'],
    [/^Teman yang sudah bergabung: (\d+) \/ (\d+)$/, 'Friends joined: $1 / $2'],
    [/^Kamu dan temanmu masing-masing dapat \+(\d+) limit harian saat teman mendaftar lewat linkmu\.$/, 'You and your friend each get +$1 daily limit when they sign up through your link.'],
    [/^Baterai (\d+)%(, sedang di-charge)?$/, function (m, p, c) { return 'Battery ' + p + '%' + (c ? ', charging' : ''); }],
    [/^(\d+) online$/, '$1 online'],
    [/^Sisa limit: (.+)$/, 'Remaining limit: $1']
  ];
  var ENL = {};
  Object.keys(EN).forEach(function (k) { ENL[k.toLowerCase()] = EN[k]; });
  var EN_PH = { 'Ketik pesan...': 'Type a message...', 'Cari nama atau @username...': 'Search name or @username...', 'Pertanyaan': 'Question', 'Pilihan 1': 'Option 1', 'Pilihan 2': 'Option 2', 'Pilihan 3 (opsional)': 'Option 3 (optional)', 'Pilihan 4 (opsional)': 'Option 4 (optional)', 'email@contoh.com': 'email@example.com', 'Masukkan password': 'Enter password', 'username_kamu': 'your_username', 'Nama kamu': 'Your name', 'username_unik': 'unique_username', 'Min. 8 karakter': 'Min. 8 characters', 'Ulangi password': 'Repeat password', 'Punya kode teman? Masukkan username-nya': "Got a friend's code? Enter their username" };

  function lookup(t) {
    if (EN[t]) return EN[t];
    for (var i = 0; i < RULES.length; i++) if (RULES[i][0].test(t)) return t.replace(RULES[i][0], RULES[i][1]);
    var l = ENL[t.toLowerCase()];
    if (l) return t === t.toUpperCase() ? l.toUpperCase() : l;
    return null;
  }
  function tr(text) {
    var t = text.trim();
    if (!t) return text;
    var v = lookup(t);
    return v ? text.replace(t, v) : text;
  }
  function walk(root) {
    if (lang !== 'en' || !root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) { var p = n.parentNode; if (p && /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) continue; if (n.nodeValue && n.nodeValue.trim()) list.push(n); }
    list.forEach(function (node) { var v = tr(node.nodeValue); if (v !== node.nodeValue) node.nodeValue = v; });
    if (root.querySelectorAll) root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(function (e) {
      ['placeholder', 'title', 'aria-label'].forEach(function (a) { var v = e.getAttribute(a); var r = v && (EN_PH[v] || lookup(v.trim())); if (r) e.setAttribute(a, r); });
    });
  }
  var pending = false;
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; walk(document.body); }); }
  function start() {
    if (lang !== 'en') return;
    document.documentElement.lang = 'en';
    walk(document.body);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder'] });
  }
  function set(l) {
    try { localStorage.setItem(KEY, l === 'en' ? 'en' : 'id'); } catch (e) { /* abaikan */ }
    try { if (window.top && window.top !== window) window.top.location.reload(); else location.reload(); } catch (e) { location.reload(); }
  }
  // Teks yang dibuat lewat skrip (onboarding, dll.): t('Indonesia', 'English')
  function t(id, en) { return lang === 'en' ? en : id; }
  window.I18n = { lang: function () { return lang; }, set: set, t: t, apply: function () { walk(document.body); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
