# Setup Cloudflare R2 untuk lagu

1. dash.cloudflare.com -> R2 Object Storage -> aktifkan -> Create bucket (mis. `am-songs`).
2. Bucket -> Settings -> Public access -> aktifkan **R2.dev subdomain** (catat alamatnya, mis. `https://pub-xxxx.r2.dev`).
3. Bucket -> Settings -> CORS Policy -> tempel:

```json
[
  {
    "AllowedOrigins": ["https://am-premium-free-hanzpiw.vercel.app"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

4. R2 -> Manage API Tokens -> Create API token -> izin **Object Read & Write**, batasi ke bucket tadi. Catat Access Key ID dan Secret Access Key.
5. Env Vercel (lalu Redeploy):
   - `R2_ACCOUNT_ID` (Account ID Cloudflare, ada di halaman R2)
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET` (nama bucket)
   - `R2_PUBLIC_URL` (alamat r2.dev tanpa garis miring di akhir)

Kalau env belum lengkap, upload lagu otomatis memakai cara lama (Firebase).
