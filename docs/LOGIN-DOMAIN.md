# Mengganti alamat di layar "Login dengan Google"

Layar pilih akun Google menampilkan "Lanjutkan ke <authDomain>". Bawaannya `am-premium-genetator-hanzpiw.firebaseapp.com`.
Alamat itu bukan link database dan tidak bisa dipakai membobol data (keamanan data ada di Firebase Rules), tapi bisa diganti ke domain situsmu.

`vercel.json` sudah meneruskan `/__/auth/*` ke Firebase, jadi domain situs bisa dipakai untuk login. Urutan wajib:

1. Deploy zip ini (rewrite `/__/auth` aktif, belum mengubah apa pun).
2. Firebase Console -> Authentication -> Settings -> Authorized domains -> tambahkan domain situs (mis. `hanzpiw.vercel.app`).
3. Google Cloud Console (project Firebase yang sama) -> APIs & Services -> Credentials -> OAuth 2.0 Client IDs -> "Web client (auto created by Google Service)" -> Authorized redirect URIs -> tambahkan `https://DOMAIN-SITUS/__/auth/handler` -> Save (butuh beberapa menit).
4. Vercel -> Environment Variables -> ubah `FIREBASE_AUTH_DOMAIN` menjadi `DOMAIN-SITUS` (tanpa https://) -> Redeploy.
5. Tes login Google. Jika error `redirect_uri_mismatch`, langkah 3 belum benar atau belum aktif.

Mengembalikan: ubah `FIREBASE_AUTH_DOMAIN` kembali ke `am-premium-genetator-hanzpiw.firebaseapp.com` lalu Redeploy.
Catatan: ganti `am-premium-genetator-hanzpiw.firebaseapp.com` di `vercel.json` bila nama project Firebase berubah.
