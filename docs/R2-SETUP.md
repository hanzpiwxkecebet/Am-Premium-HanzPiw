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


## Alternatif tanpa Cloudflare: Backblaze B2 atau Supabase (S3-compatible)

Pakai env S3_* (kalau S3_ENDPOINT diisi, env R2_* diabaikan):

| Env | Backblaze B2 | Supabase Storage |
|---|---|---|
| `S3_ENDPOINT` | `https://s3.<region>.backblazeb2.com` | `https://<project-ref>.storage.supabase.co/storage/v1/s3` |
| `S3_REGION` | mis. `us-west-004` (lihat di halaman bucket) | region project (mis. `ap-southeast-1`) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Application Key (izin baca-tulis ke bucket) | S3 access key (Project Settings -> Storage -> S3 Connection) |
| `S3_BUCKET` | nama bucket (set Public) | nama bucket (set Public) |
| `S3_PUBLIC_URL` | `https://f<nnn>.backblazeb2.com/file/<bucket>` (Friendly URL di halaman bucket) | `https://<project-ref>.supabase.co/storage/v1/object/public/<bucket>` |

CORS bucket wajib mengizinkan PUT dari domain situs (Backblaze: Bucket Settings -> CORS Rules, pilih S3 API; Supabase: biasanya sudah terbuka). Detail menu bisa berubah, cek dokumentasi penyedia.
