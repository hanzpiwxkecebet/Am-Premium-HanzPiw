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
    [/^Nomor baru bisa diganti lagi dalam (\d+) hari$/, "New number can be changed again in $1 days"],
    [/^(\d+) dipakai hari ini$/, '$1 used today'],
    [/^Pin dari (.+)$/, 'Pinned by $1'],
    [/^Teman yang sudah bergabung: (\d+) \/ (\d+)$/, 'Friends joined: $1 / $2'],
    [/^Kamu dan temanmu masing-masing dapat \+(\d+) limit harian saat teman mendaftar lewat linkmu\.$/, 'You and your friend each get +$1 daily limit when they sign up through your link.'],
    [/^Baterai (\d+)%(, sedang di-charge)?$/, function (m, p, c) { return 'Battery ' + p + '%' + (c ? ', charging' : ''); }],
    [/^(\d+) online$/, '$1 online'],
    [/^Sisa limit: (.+)$/, 'Remaining limit: $1']
  ];
  var MORE2 = {
 "Sedang": "Medium",
 "Gagal mengatur push": "Failed to set up push",
 "Gagal terhubung. Coba refresh halaman.": "Connection failed. Try refreshing the page.",
 "Pengguna": "User",
 "Gagal menyimpan": "Failed to save",
 "Gambar tidak bisa dibaca. Coba foto JPG, PNG, atau WebP.": "Image can't be read. Try a JPG, PNG, or WebP photo.",
 "Foto dihapus": "Photo removed",
 "Gagal menyimpan foto": "Failed to save photo",
 "Username harus 3-20 karakter (huruf, angka, underscore)": "Username must be 3-20 characters (letters, numbers, underscore)",
 "Itu sudah username kamu sekarang": "That's already your username",
 "Gagal mengganti username": "Failed to change username",
 "Ulangi password baru": "Repeat new password",
 "Username baru bisa diganti lagi pada": "You can change your username again on",
 "Hadiah (mis. Premium 7 hari)": "Prize (e.g. Premium 7 days)",
 "Menit": "Minutes",
 "Durasi menit": "Duration (minutes)",
 "Level minimal": "Minimum level",
 "Pemenang · Durasi (menit) · Level minimal": "Winners · Duration (minutes) · Minimum level",
 "Respons tidak valid": "Invalid response",
 "Offline / Tidak dapat dijangkau": "Offline / Unreachable",
 "dipakai hari ini": "used today",
 "Isi email dan password": "Enter email and password",
 "Login berhasil!": "Login successful!",
 "Login gagal": "Login failed",
 "Isi username dan password": "Enter username and password",
 "Login dengan Google berhasil!": "Google login successful!",
 "Kirim Reset": "Send Reset",
 "Masukkan email": "Enter your email",
 "Email reset dikirim! Cek inbox kamu.": "Reset email sent! Check your inbox.",
 "XP terbanyak minggu ini": "Most XP this week",
 "Minggu ini": "This week",
 "Bulan ini": "This month",
 "Peringkat dihitung dari XP yang kamu kumpulkan sejak Senin 00.00 WIB dan di-reset tiap minggu. Dapat XP dari chat, generate yang berhasil, buka situs tiap hari, serta menang kuis & giveaway. Owner tidak ikut peringkat.": "Rankings are based on XP collected since Monday 00:00 WIB and reset every week. Earn XP from chatting, successful generates, opening the site daily, and winning quizzes & giveaways. The owner is not ranked.",
 "hari": "days",
 "jam": "hours",
 "menit": "minutes",
 "Belum masuk": "Not entered yet",
 "Gagal terhubung": "Connection failed",
 "Verifikasi dikirim ke email sistem. Buka inbox-nya untuk mengambil link verifikasi.": "Verification sent to the system email. Open its inbox to get the verification link.",
 "Gagal mengirim rating": "Failed to send rating",
 "Generate Berhasil!": "Generate Successful!",
 "Generate Gagal": "Generate Failed",
 "Akun Alight Motion Premium berhasil dibuat. Cek email kamu.": "Alight Motion Premium account created. Check your email.",
 "Proses tidak berhasil. Link tidak valid atau layanan sedang bermasalah.": "The process failed. The link is invalid or the service is having problems.",
 "detik": "seconds",
 "Menunggu link verifikasi dari pengguna...": "Waiting for the verification link from the user...",
 "Buka inbox email sistem untuk ambil link verifikasi": "Open the system email inbox to get the verification link",
 "Cek email kamu dan paste link verifikasinya": "Check your email and paste the verification link",
 "Gagal mengirim verifikasi": "Failed to send verification",
 "Proses berhasil! Akun premium dibuat.": "Success! Premium account created.",
 "Verifikasi tidak berhasil.": "Verification was unsuccessful.",
 "Verifikasi gagal": "Verification failed",
 "Gangguan sistem": "System error",
 "Semua waktu": "All time",
 "Hari ini": "Today",
 "7 hari": "7 days",
 "30 hari": "30 days",
 "Dari tanggal": "From date",
 "Cari ID atau email...": "Search ID or email...",
 "Tidak ada riwayat yang cocok dengan filter": "No history matches the filter",
 "Tidak ada data untuk diekspor": "No data to export",
 "Durasi (detik)": "Duration (seconds)",
 "Gagal menyalin": "Failed to copy",
 "Gagal memuat history": "Failed to load history",
 "Menampilkan dari": "Showing from",
 "· gangguan sistem (limit kembali)": "· system error (limit refunded)",
 "Nama wajib diisi": "Name is required",
 "Username wajib diisi": "Username is required",
 "Format username tidak valid (3-20 karakter, a-z, 0-9, _)": "Invalid username format (3-20 characters, a-z, 0-9, _)",
 "Email wajib diisi": "Email is required",
 "Format email tidak valid": "Invalid email format",
 "Password harus minimal 8 karakter, mengandung huruf besar, huruf kecil, dan angka": "Password must be at least 8 characters with uppercase, lowercase, and a number",
 "Akun berhasil dibuat!": "Account created!",
 "Registrasi gagal": "Registration failed",
 "Email sudah digunakan akun lain": "Email is already used by another account",
 "Password terlalu lemah": "Password is too weak",
 "MODE PREVIEW: ini hanya tampilan, website tidak sedang maintenance": "PREVIEW MODE: display only, the website is not under maintenance",
 "Limit": "Limit",
 "Kode berhasil diredeem!": "Code redeemed!",
 "Redeem gagal": "Redeem failed",
 "Gagal memuat riwayat": "Failed to load history",
 "BUKA": "OPEN",
 "Nanti saja": "Later",
 "Referral berhasil": "Referral successful",
 "perangkat belum terverifikasi": "device not verified",
 "Browser ini tidak mendukung push notifikasi": "This browser doesn't support push notifications",
 "Push belum diaktifkan oleh owner": "Push has not been enabled by the owner",
 "Mode maintenance sedang aktif. Hanya kamu (owner) yang bisa masuk.": "Maintenance mode is on. Only you (owner) can enter.",
 "Ketuk untuk memutar lagu": "Tap to play music",
 "Akses menu ini belum diberikan owner": "The owner hasn't granted access to this menu",
 "Menu ini khusus": "This menu is only for",
 "Stok email sistem:": "System email stock:",
 "Stok email sistem bertambah:": "System email stock increased:",
 "Generate akun premium": "Generate premium accounts",
 "Buka menu Generator, pilih email sistem atau email sendiri, lalu tekan Mulai Generate. Satu proses memakai 1 limit harian.": "Open Generator, choose a system email or your own, then press Start Generating. Each run uses 1 daily limit.",
 "Tambah limit dengan Redeem & Referral": "Get more limit with Redeem & Referral",
 "Punya kode redeem? Masukkan di menu Redeem. Ajak teman lewat kode referral di Profil: kalian berdua dapat bonus limit.": "Have a redeem code? Enter it in Redeem. Invite friends with your referral code in Profile: you both get bonus limit.",
 "Gabung Global Chat (ada room, DM, stiker, voice note). Tombol speaker di atas memutar playlist, bisa shuffle, favorit, dan lirik.": "Join Global Chat (rooms, DMs, stickers, voice notes). The speaker button above plays the playlist with shuffle, favorites, and lyrics.",
 "belum login": "not logged in",
 "Gagal dimuat": "Failed to load",
 "Sedang diputar": "Now playing",
 "Ketuk untuk memutar": "Tap to play",
 "Ulang semua": "Repeat all",
 "Tidak mengulang": "No repeat",
 "notifikasi chat baru": "new chat notification",
 "DM dari": "DM from",
 "Terakhir dari": "Last from",
 "Server terlalu lama merespons. Coba lagi.": "The server took too long to respond. Try again.",
 "Permintaan gagal": "Request failed",
 "Belum login": "Not logged in",
 "Respons server tidak valid": "Invalid server response",
 "Akun diblokir": "Account blocked",
 "Akun ini diblokir karena terdeteksi lebih dari 1 akun di 1 perangkat.": "This account is blocked because more than 1 account was detected on 1 device.",
 "Gagal memuat data": "Failed to load data",
 "File tidak bisa dibaca": "File can't be read",
 "File harus gambar, GIF, atau MP4": "File must be an image, GIF, or MP4",
 "File harus gambar atau GIF": "File must be an image or GIF",
 "maksimal 5 MB": "max 5 MB",
 "File tidak bisa dibaca. Pilih ulang dari penyimpanan HP (bukan dari Drive/cloud).": "File can't be read. Pick it again from your phone storage (not from Drive/cloud).",
 "Video terlalu lama dibaca. Coba MP4 lain.": "The video took too long to read. Try another MP4.",
 "Video tidak didukung browser ini (biasanya karena kodek H.265/HEVC). Ubah dulu ke MP4 H.264.": "This browser doesn't support the video (usually H.265/HEVC codec). Convert to MP4 H.264 first.",
 "Video tidak punya gambar yang bisa dibaca": "The video has no readable image",
 "Gambar tidak bisa dibaca. Coba JPG, PNG, WebP, atau GIF.": "Image can't be read. Try JPG, PNG, WebP, or GIF.",
 "Username sudah digunakan": "Username is already taken",
 "Username atau password salah": "Wrong username or password",
 "Server bermasalah, coba lagi": "Server problem, try again",
 "Email/username atau password salah": "Wrong email/username or password",
 "Password salah": "Wrong password",
 "Akun tidak ditemukan": "Account not found",
 "Akun ini dinonaktifkan": "This account has been disabled",
 "Terlalu banyak percobaan. Coba lagi beberapa menit lagi": "Too many attempts. Try again in a few minutes",
 "Koneksi bermasalah. Periksa internet kamu": "Connection problem. Check your internet",
 "Domain ini belum diizinkan di Firebase Authentication": "This domain isn't authorized in Firebase Authentication",
 ", sedang di-charge": ", charging",
 "Kemarin": "Yesterday",
 "Ketuk untuk pratinjau": "Tap to preview",
 "suara · ketuk lagi untuk batal": "voice · tap again to cancel",
 "Gagal memilih": "Failed to select",
 "Putar pesan suara": "Play voice message",
 "gagal": "failed",
 "Gagal memulai rekaman": "Failed to start recording",
 "Gagal mengirim suara": "Failed to send voice message",
 "Gagal memberi reaksi": "Failed to react",
 "Kamu": "You",
 "Pin pesan": "Pin message",
 "Hapus": "Delete",
 "Muat pesan lama": "Load older messages",
 "Belum ada pesan. Jadilah yang pertama menyapa!": "No messages yet. Be the first to say hi!",
 "pesan baru": "new messages",
 "Pesan asli sudah tidak ada di layar": "The original message is no longer on screen",
 "Pesan Dipin": "Pinned Message",
 "Belum ada stiker. Owner bisa menambahkannya lewat menu Owner, bagian Stiker Chat.": "No stickers yet. The owner can add them in the Owner menu, Chat Stickers section.",
 "Belum ada favorit. Buka sebuah pack lalu tekan bintang di pojok stiker.": "No favorites yet. Open a pack and tap the star on a sticker's corner.",
 "Kirim stiker": "Send sticker",
 "Teks tidak boleh kosong": "Text can't be empty",
 "File bukan gambar yang valid": "File is not a valid image",
 "Gambar terlalu besar, pilih gambar lain": "Image is too large, choose another",
 "Gagal mengirim": "Failed to send",
 "Gagal mengirim stiker": "Failed to send sticker",
 "Hapus pesan?": "Delete message?",
 "gagal memuat": "failed to load",
 "sedang mengetik…": "is typing…",
 "Nama grup minimal 2 karakter": "Group name must be at least 2 characters",
 "Grup dibuat": "Group created",
 "Hapus grup ini beserta semua pesannya?": "Delete this group and all its messages?",
 "Grup dihapus": "Group deleted",
 "sedang ditutup. Hanya admin yang bisa mengirim pesan.": "is closed. Only admins can send messages.",
 "sedang ditutup oleh admin. Kamu belum bisa mengirim pesan.": "is closed by an admin. You can't send messages yet.",
 "Isi pertanyaan dan minimal 2 pilihan": "Enter a question and at least 2 options",
 "Gagal membuat polling": "Failed to create poll",
 "Selamat, kamu menang! +50 XP": "Congratulations, you won! +50 XP",
 "Kamu ikut giveaway!": "You joined the giveaway!",
 "Gagal ikut": "Failed to join",
 "Akhiri giveaway sekarang dan pilih pemenang?": "End the giveaway now and pick winners?",
 "Batalkan giveaway ini?": "Cancel this giveaway?",
 "Kurang tepat, coba lagi besok": "Not quite, try again tomorrow",
 "Gagal menjawab": "Failed to answer",
 "Gagal membuat giveaway": "Failed to create giveaway",
 "semua": "all",
 "Sebut semua anggota di obrolan ini": "Mention everyone in this chat",
 "Pilih file gambar": "Choose an image file",
 "Gagal memuat chat:": "Failed to load chat:",
 "coba lagi": "try again",
 "Kode redeem wajib diisi": "Redeem code is required",
 "Format kode tidak valid": "Invalid code format",
 "Kamu sudah menggunakan kode ini": "You have already used this code",
 "Kode tidak ditemukan": "Code not found",
 "Kode sudah tidak aktif": "Code is no longer active",
 "Kode sudah kedaluwarsa": "Code has expired",
 "Kode sudah mencapai batas penggunaan": "Code has reached its usage limit",
 "File audio tidak valid": "Invalid audio file",
 "ID upload tidak valid": "Invalid upload ID",
 "Sesi upload tidak ditemukan atau sudah selesai": "Upload session not found or already finished",
 "Nomor potongan tidak valid": "Invalid chunk number",
 "Data potongan tidak valid": "Invalid chunk data",
 "Ukuran potongan tidak sesuai": "Chunk size mismatch",
 "Ukuran file tidak cocok, ulangi upload": "File size mismatch, upload again",
 "Isi file bukan audio yang didukung (MP3, M4A/AAC, OGG, WAV, FLAC, WebM)": "File is not a supported audio format (MP3, M4A/AAC, OGG, WAV, FLAC, WebM)",
 "Lagu tidak valid": "Invalid song",
 "Lagu tidak ada di tempat sampah": "Song is not in the trash",
 "Lagu sudah ada di playlist": "Song is already in the playlist",
 "Dihapus permanen": "Permanently deleted",
 "Lagu tidak ditemukan": "Song not found",
 "Data lagu tidak lengkap": "Incomplete song data",
 "URL tidak aman": "Unsafe URL",
 "Akun ini diblokir karena terdeteksi akun kembar di satu perangkat. Hubungi owner.": "This account is blocked because duplicate accounts were detected on one device. Contact the owner.",
 "Beri rating untuk generate sebelumnya dulu.": "Please rate your previous generate first.",
 "Permintaan sebelumnya masih diproses. Tunggu sebentar.": "Your previous request is still being processed. Please wait.",
 "Email sistem tidak ditemukan": "System email not found",
 "Email sistem tidak diotorisasi": "System email is not authorized",
 "Email ini telah digunakan, pilih email lain": "This email has already been used, choose another",
 "Email sistem sedang dinonaktifkan": "System email is currently disabled",
 "Verifikasi dikirim. Cek email kamu dan masukkan link verifikasi.": "Verification sent. Check your email and enter the verification link.",
 "Email, link, dan requestId wajib diisi": "Email, link, and requestId are required",
 "requestId tidak valid": "Invalid requestId",
 "Request tidak ditemukan": "Request not found",
 "Email tidak cocok dengan permintaan sebelumnya": "Email doesn't match the previous request",
 "Data registrasi tidak lengkap": "Incomplete registration data",
 "UID tidak cocok dengan akun yang login": "UID doesn't match the logged-in account",
 "Email tidak ditemukan": "Email not found",
 "Username itu dicadangkan sistem. Pilih yang lain.": "That username is reserved. Choose another.",
 "Registrasi berhasil": "Registration successful",
 "Server belum dikonfigurasi": "Server is not configured",
 "Layanan login tidak merespons, coba lagi": "Login service isn't responding, try again",
 "Layanan login bermasalah, coba lagi": "Login service problem, try again",
 "Profil tidak ditemukan": "Profile not found",
 "Tidak ada data yang diperbarui": "No data was updated",
 "Profil berhasil diperbarui": "Profile updated",
 "Metode login tidak valid": "Invalid login method",
 "Pilih bintang 1 sampai 5": "Choose 1 to 5 stars",
 "Tidak ada rating yang perlu diisi": "No rating is needed",
 "Rating sudah dikirim": "Rating already sent",
 "Hanya owner / Tangan Kanan": "Owner / Right Hand only",
 "Warna harus berformat #RRGGBB": "Color must be in #RRGGBB format",
 "Terlalu banyak request. Coba lagi nanti.": "Too many requests. Try again later.",
 "Terlalu banyak percobaan login. Coba lagi dalam 15 menit.": "Too many login attempts. Try again in 15 minutes.",
 "Terlalu cepat! Tunggu sebentar sebelum generate lagi.": "Too fast! Wait a moment before generating again.",
 "Terlalu banyak percobaan redeem. Coba lagi nanti.": "Too many redeem attempts. Try again later.",
 "Terlalu sering memuat chat.": "Loading chat too often.",
 "Token tidak ditemukan": "Token not found",
 "Akun kamu disuspend": "Your account is suspended",
 "Akun ini diblokir karena terdeteksi lebih dari 1 akun di 1 perangkat. Hubungi admin kalau ini salah.": "This account is blocked because more than 1 account was detected on 1 device. Contact the admin if this is a mistake.",
 "Token tidak valid atau kedaluwarsa": "Token is invalid or expired",
 "Tidak terautentikasi": "Not authenticated",
 "Akses ditolak: izin tidak cukup": "Access denied: insufficient permission",
 "Alamat tidak diizinkan": "Address not allowed",
 "Limit harian habis": "Daily limit reached",
 "Limit owner tidak terbatas": "Owner limit is unlimited", "Limit tidak terbatas": "Unlimited limit",
 "Limit berhasil dikonsumsi": "Limit consumed",
 "Gagal mengirim verifikasi ke API": "Failed to send verification to the API",
 "Link verifikasi wajib diisi": "Verification link is required",
 "Akses ditolak: menu ini belum diberikan ke akun kamu": "Access denied: this menu hasn't been granted to your account",
 "Foto tidak valid. Gunakan gambar JPG, PNG, atau WebP.": "Invalid photo. Use a JPG, PNG, or WebP image.",
 "Jenis animasi tidak valid (GIF atau MP4)": "Invalid animation type (GIF or MP4)",
 "File tidak valid": "Invalid file",
 "Sesi unggah tidak ditemukan, ulangi": "Upload session not found, try again",
 "Berkas animasi belum diunggah, ulangi": "Animation file not uploaded yet, try again",
 "Ukuran file tidak cocok, ulangi": "File size mismatch, try again",
 "Frame tidak dikenal": "Unknown frame",
 "Tema tidak dikenal": "Unknown theme",
 "Tidak ada yang diubah": "Nothing was changed",
 "Tidak diizinkan": "Not allowed",
 "Tidak ditemukan": "Not found",
 "Terlalu banyak percobaan kode referral.": "Too many referral code attempts.",
 "Aplikasi sedang dalam maintenance": "The app is under maintenance",
 "Terlalu banyak percobaan verifikasi. Tunggu sebentar.": "Too many verification attempts. Wait a moment.",
 "Terlalu sering cek inbox. Tunggu sebentar.": "Checking the inbox too often. Wait a moment.",
 "Alamat email tidak diizinkan": "Email address not allowed",
 "Pelan-pelan, kamu mengirim terlalu cepat.": "Slow down, you're sending too fast.",
 "Terlalu cepat memberi reaksi.": "Reacting too fast.",
 "Terlalu banyak unggah gambar. Coba lagi sebentar.": "Too many image uploads. Try again shortly.",
 "Terlalu cepat.": "Too fast.",
 "Terlalu sering membuat giveaway.": "Creating giveaways too often.",
 "Terlalu banyak pratinjau.": "Too many previews.",
 "Terlalu sering mengedit.": "Editing too often.",
 "Semua": "All"
};
  Object.keys(MORE2).forEach(function (k) { EN[k] = MORE2[k]; });
  [
    [/^Perkiraan kirim verifikasi ±\s*(\d+)\s*detik$/, "Estimated verification send time ±$1 seconds"],
    [/^Kirim verifikasi ±\s*(\d+)\s*detik$/, "Send verification ±$1 seconds"],
    [/^Username baru bisa diganti lagi dalam (\d+) hari$/, "You can change your username again in $1 days"],
    [/^File terlalu besar \(maks (\d+) ?MB(?: per lagu)?\)$/, "File is too large (max $1 MB)"],
    [/^Potongan (\d+) belum terkirim, ulangi(?: upload)?$/, "Chunk $1 hasn't been sent, try again"],
    [/^Proses tidak valid \(status: (.+)\)$/, "Invalid process (status: $1)"],
    [/^Verifikasi gagal karena gangguan sistem \((.+)\)\. Limit kamu sudah dikembalikan, silakan ulangi dari awal\.$/, "Verification failed due to a system error ($1). Your limit has been refunded, please start over."],
    [/^Verifikasi gagal: (.+)$/, "Verification failed: $1"],
    [/^Berhasil! Kamu dan @(.+) masing-masing dapat \+(\d+) limit harian\.$/, "Success! You and @$1 each get +$2 daily limit."],
    [/^Maksimal (\d+) running text$/, "Maximum $1 running texts"],
    [/^Maksimal (\d+) lagu di playlist$/, "Maximum $1 songs in the playlist"],
    [/^Level harus 1.(\d+)$/, "Level must be 1–$1"],
    [/^Frame ini terbuka di Level (\d+)$/, "This frame unlocks at Level $1"],
    [/^Tema ini terbuka di Level (\d+)$/, "This theme unlocks at Level $1"],
    [/^API gagal: (.+)$/, "API failed: $1"],
    [/^Gagal memuat chat: (.+)$/, "Failed to load chat: $1"],
    [/^Menampilkan (\d+) dari (\d+)$/, "Showing $1 of $2"],
    [/^(\d+) pesan baru$/, "$1 new messages"],
    [/^(.+) sedang mengetik…$/, "$1 is typing…"],
    [/^(\d+) hari lagi$/, "$1 days left"],
    [/^Kamu dan temanmu masing-masing dapat \+\s*(\d+) limit harian saat teman mendaftar lewat linkmu\.$/, "You and your friend each get +$1 daily limit when they sign up through your link."]
  ].forEach(function (r) { RULES.push(r); });
  Object.assign(EN, {"Tampilan": "Appearance", "Ringan": "Light", "Sudut": "Corners", "Tajam": "Sharp", "Bulat": "Round", "Buat giveaway": "Create giveaway", "Mulai giveaway": "Start giveaway", "Pemenang": "Winners", "Jumlah pemenang": "Number of winners", "Min. level": "Min. level", "Papan Peringkat - AM Premium Generator": "Leaderboard - AM Premium Generator", "Admin Teraktif": "Most Active Admins", "Grup WhatsApp": "WhatsApp Group", "Tonton Tutorial": "Watch Tutorial", "Beri Rating": "Give a Rating", "Ulasan (opsional)": "Review (optional)", "Diproses": "Processed", "Sampai tanggal": "To date", "Metode": "Method", "Urutan": "Sort", "Terbaru dulu": "Newest first", "Terlama dulu": "Oldest first", "Ekspor CSV": "Export CSV", "Indonesia": "Indonesian", "Sudah diproses": "Processed"});
  Object.assign(EN, {"Terapkan ke semua user": "Apply to all users", "Unlimited": "Unlimited", "Default": "Default", "Limit dikembalikan ke default": "Limit reset to default", "Gagal mengembalikan limit": "Failed to reset limit"});
  Object.assign(EN, {"Request": "Request", "Judul lagu": "Song title", "Artis (opsional)": "Artist (optional)", "Kirim": "Send", "Terkirim": "Sent", "Request terkirim": "Request sent", "Judul lagu wajib diisi": "Song title is required", "Gagal": "Failed"});
  Object.assign(EN, {"Donasi": "Donate", "Nomor User": "User Numbers", "Muat lagi": "Load more", "Belum ada nomor": "No numbers yet", "Link donasi tidak valid": "Invalid donation link"});
  Object.assign(EN, {"Buka Pelanggaran": "Lift Violation"});
  Object.assign(EN, {"Ganti Banner": "Change Banner", "Bawaan": "Default", "Banner diperbarui": "Banner updated", "Banner dikembalikan": "Banner restored", "Pilih file MP4 atau isi link": "Choose an MP4 file or enter a link", "MP4 maksimal 4 MB": "MP4 max 4 MB", "File harus MP4": "File must be MP4", "Unggah MP4 (maks 4 MB)": "Upload MP4 (max 4 MB)", "Atau link (https, .mp4 / .webm / .gif / .jpg / .png / .webp)": "Or a link (https, .mp4 / .webm / .gif / .jpg / .png / .webp)", "Link harus https://": "Link must be https://", "Link tidak valid": "Invalid link"});
  Object.assign(EN, {"Lebih baik follow": "Better to follow", "Follow": "Follow", "Reset semua nomor": "Reset all numbers", "Semua nomor direset": "All numbers reset", "Link TikTok tidak valid": "Invalid TikTok link"});
  Object.assign(EN, {"Wajib Join": "Join Required", "Wajib": "Required", "Opsional": "Optional", "Lebih baik join": "Better to join", "Join": "Join", "Cek": "Check", "Nomor WhatsApp": "WhatsApp number", "Kirim Kode": "Send Code", "Dapatkan Kode": "Get Code", "Aktif": "Active", "Cari nomor / nama / email": "Search number / name / email", "Nomor direset": "Number reset", "Nomor tidak ditemukan": "Number not found", "Nonaktif": "Inactive", "Kirim ke WhatsApp": "Send via WhatsApp", "Nomor bot belum diatur": "Bot number is not set", "Nomor bot tidak valid": "Invalid bot number", "Nomor bot (628xxx)": "Bot number (628xxx)", "Nomor bot cadangan (628xxx)": "Fallback bot number (628xxx)", "Verifikasi nomor WhatsApp dulu": "Verify your WhatsApp number first", "Kode": "Code", "Verifikasi": "Verify", "Kode terkirim": "Code sent", "Kode salah": "Wrong code", "Kode kedaluwarsa": "Code expired", "Minta kode dulu": "Request a code first", "Nomor ini sudah dipakai akun lain": "This number is used by another account", "Nomor ini sudah terverifikasi": "This number is already verified", "Nomor terverifikasi": "Number verified", "Nomor WhatsApp tidak valid": "Invalid WhatsApp number", "Nomor tidak terdaftar di WhatsApp": "Number is not registered on WhatsApp", "Pengecekan grup sedang bermasalah, coba lagi": "Group check is having problems, try again", "Pengecekan sedang bermasalah, coba lagi": "Check is having problems, try again", "Wajib join grup dulu": "Join the required group first", "Belum join semua grup wajib": "You have not joined all required groups", "Terlalu banyak percobaan, minta kode baru": "Too many attempts, request a new code", "Tunggu sebentar sebelum minta kode lagi": "Wait a moment before requesting another code", "Gagal mengirim kode": "Failed to send code", "Bot tidak bisa dihubungi": "Bot cannot be reached", "Tambah": "Add", "+ Tambah": "+ Add", "Hapus": "Delete", "Grup": "Group", "Nama": "Name"});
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
