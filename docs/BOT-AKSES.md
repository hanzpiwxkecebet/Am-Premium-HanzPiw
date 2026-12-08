# Akses menu panel lewat bot WhatsApp

Owner mengatur menu panel apa saja yang boleh dibuka staf (moderator / admin / manager) lewat bot.

## Perintah bot (khusus owner)
- `1addakses naam0212` -> bot tampilkan daftar menu (✅ boleh / ❌ tidak). Balas angka (contoh `1 3 5`) untuk membalik status;
  `semua`, `kosong`, `reset` (kembali ikut role), `selesai`.
- `1delakses naam0212` cabut semua akses menu · `1cekakses naam0212` lihat saja · `1listadmin` daftar semua staf.

## Menu yang bisa diatur (13, sama dengan drawer panel)
Overview, Pengumuman, Email Sistem, Semua User, Redeem, Log Lengkap, Staff & Tim, Statistik & Backup, Komunitas,
Stiker Chat, Audio, Sistem, Danger Zone.
Menu halaman Owner bawaannya khusus owner; hanya owner (lewat bot) yang bisa memberikannya. Staf yang diberi salah satunya
otomatis diarahkan ke halaman /owner yang hanya menampilkan menu miliknya.

## Aturan
- Staf yang belum pernah diatur tetap memakai akses bawaan sesuai role (tidak ada yang tiba-tiba kehilangan akses).
- Setelah diatur lewat bot, hanya menu bertanda ✅ yang bisa dibuka (server menolak yang ❌).
- Hati-hati: Staff & Tim = ubah role (tetap dibatasi hierarki role), Sistem/Danger Zone = pengaturan global & reset data, Statistik & Backup = backup/restore.
- Perubahan berlaku maksimal ±15 detik; staf cukup refresh halaman.

## Pengaturan
1. Vercel > Environment Variables: `BOT_API_KEY` = kunci rahasia panjang -> Redeploy.
2. Bot `config.js`: `site.url` = alamat website (https://...), `site.key` = kunci yang sama. Restart bot.
3. Firebase: publish ulang `firebase/database.rules.json` (menambah index role).

## AI untuk WhatsApp
Bot memakai AI website lewat `POST /api/bot/ai` (kunci sama: `BOT_API_KEY`). Persona, model, nyala/mati ada di panel Owner > Sistem > AI;
kunci Gemini tetap di Vercel (`GEMINI_API_KEY`). Batas harian dihitung per nomor pengirim di `botAiUsage/<tanggal>` (hanya server yang menulis).
Syarat: AI website harus dinyalakan (Owner > Sistem > AI) dan `GEMINI_API_KEY` terisi.
