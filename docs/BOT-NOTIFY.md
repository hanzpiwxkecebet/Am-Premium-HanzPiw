# Bot WhatsApp: endpoint peringatan untuk website

Bot (`wa-sharech-bot`, folder `notify.js`) sekarang membuka endpoint HTTP kecil. Website memakainya untuk mengirim
peringatan stok Email Sistem menipis ke WhatsApp. Kalau bot mati, website tetap normal.

## Di panel Pterodactyl
1. Allocation: pakai port yang sudah dialokasikan (env `SERVER_PORT` otomatis dipakai). Atau isi `config.notify.port`.
2. Isi `config.js` > `notify.key` dengan kunci rahasia panjang (atau env `NOTIFY_KEY`).
3. Restart bot. Log menampilkan: `Notify: endpoint siap di port ...`.

## Di Vercel (Environment Variables) lalu Redeploy
- `WA_NOTIFY_URL` = `http://IP-SERVER:PORT/notify`  (IP:port dari Allocation panel)
- `WA_NOTIFY_KEY` = kunci yang sama dengan `notify.key`

## Tes
`curl -X POST http://IP:PORT/notify -H "x-api-key: KUNCI" -H "Content-Type: application/json" -d '{"to":"08123456789","message":"tes"}'`
→ `{"ok":true}`. Di panel owner: Sistem → Peringatan Stok via WhatsApp → Kirim Pesan Tes.
