# Peringatan stok email via WhatsApp

Situs (Vercel) tidak bisa menjaga sesi WhatsApp, jadi pesan dikirim lewat **bot WhatsApp-mu** (Pterodactyl) yang membuka satu endpoint HTTP.
Kalau bot mati, situs tetap normal; hanya pesan WA yang tidak terkirim (status terakhir tampil di Panel Owner → Statistik & Backup).

## 1. Env di Vercel (lalu Redeploy)
- `WA_NOTIFY_URL` — alamat endpoint bot, contoh `https://bot-kamu.contoh.com/notify`
- `WA_NOTIFY_KEY` — kunci rahasia panjang (acak). Pilih tipe Secret/Sensitive.

## 2. Kontrak endpoint di bot
Situs memanggil:

```
POST {WA_NOTIFY_URL}
Header: x-api-key: <WA_NOTIFY_KEY>
Body (JSON): { "to": "6281234567890", "message": "teks pesan" }
```

Bot membalas HTTP 200 (boleh `{"ok":true}`) bila pesan berhasil dikirim, atau status 4xx/5xx bila gagal.
Nomor `to` sudah berformat internasional tanpa `+` (62…).

Contoh sisi bot (Express + Baileys; sesuaikan dengan bot-mu, `sock` = koneksi Baileys yang sudah login):

```js
const express = require('express');
const crypto = require('crypto');
const app = express();
app.use(express.json({ limit: '10kb' }));
app.post('/notify', async (req, res) => {
  const given = Buffer.from(String(req.headers['x-api-key'] || ''));
  const want = Buffer.from(process.env.WA_NOTIFY_KEY || '');
  if (!want.length || given.length !== want.length || !crypto.timingSafeEqual(given, want)) return res.status(401).json({ ok: false });
  const to = String((req.body || {}).to || '').replace(/\D/g, '');
  const message = String((req.body || {}).message || '').slice(0, 1000);
  if (!/^62\d{8,13}$/.test(to) || !message) return res.status(400).json({ ok: false });
  try { await sock.sendMessage(to + '@s.whatsapp.net', { text: message }); return res.json({ ok: true }); }
  catch (e) { return res.status(502).json({ ok: false, message: e.message }); }
});
app.listen(process.env.PORT || 3001);
```

Di Pterodactyl, buka port yang dipakai (Network/Allocation) dan pastikan alamatnya bisa diakses dari internet (domain atau IP:port). Gunakan HTTPS bila memungkinkan.

## 3. Pengaturan di panel
Panel Owner → tab **Statistik & Backup** → kartu "Peringatan Stok Email via WhatsApp": isi nomor penerima (maks 5), batas menipis, interval pengingat, lalu Simpan dan **Kirim Pesan Tes**.

## Kapan pesan dikirim
- Stok email tersedia turun di bawah batas → peringatan, lalu diulang sesuai interval selama masih menipis.
- Stok kembali di atas batas → pesan "sudah pulih" (bisa dimatikan).
- Pengecekan terjadi saat admin menambah/menghapus/mengubah email, saat user generate (maks sekali per ±90 detik), dan lewat health check (`/api/cron/health?secret=...`). Supaya terdeteksi cepat walau sepi aktivitas, pasang pinger gratis (mis. cron-job.org) yang memanggil URL itu tiap 15–30 menit.
- Saat peringatan WA aktif, stok menipis tidak lagi dikirim ke Telegram.
