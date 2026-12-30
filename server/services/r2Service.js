// Cloudflare R2 (S3-compatible) tanpa dependensi tambahan: tanda tangan AWS SigV4 lewat crypto.
// Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL (mis. https://pub-xxxx.r2.dev)
// Lagu diunggah browser -> R2 langsung lewat URL bertanda tangan sementara, jadi tidak lewat Vercel.
const crypto = require('crypto');

const EXT_TYPE = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm' };
const KEY_RE = /^songs\/[a-f0-9]{16}\.(mp3|m4a|aac|ogg|wav|flac|webm)$/;

// Penyimpanan yang kompatibel S3. Pilih salah satu:
//   Cloudflare R2 : R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL
//   Selain R2 (Backblaze B2, Supabase, dll): S3_ENDPOINT (https://host[/awalan]), S3_REGION, S3_ACCESS_KEY_ID,
//   S3_SECRET_ACCESS_KEY, S3_BUCKET, S3_PUBLIC_URL (alamat dasar file publik, tanpa garis miring akhir)
const env = () => {
  const e = process.env;
  const ep = e.S3_ENDPOINT ? (() => { try { const u = new URL(e.S3_ENDPOINT); return u.protocol === 'https:' ? { host: u.host, prefix: u.pathname.replace(/\/+$/, '') } : null; } catch (x) { return null; } })() : null;
  if (e.S3_ENDPOINT) {
    return { host: ep && ep.host, prefix: (ep && ep.prefix) || '', region: e.S3_REGION || 'auto', ak: e.S3_ACCESS_KEY_ID, sk: e.S3_SECRET_ACCESS_KEY, bucket: e.S3_BUCKET, pub: String(e.S3_PUBLIC_URL || '').replace(/\/+$/, '') };
  }
  return { host: e.R2_ACCOUNT_ID ? `${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : null, prefix: '', region: 'auto', ak: e.R2_ACCESS_KEY_ID, sk: e.R2_SECRET_ACCESS_KEY, bucket: e.R2_BUCKET, pub: String(e.R2_PUBLIC_URL || '').replace(/\/+$/, '') };
};
const configured = () => { const e = env(); return !!(e.host && e.ak && e.sk && e.bucket && /^https:\/\//.test(e.pub)); };

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** URL S3 bertanda tangan (query string). headers = header yang ikut ditandatangani selain host. */
function presign({ method, host, path, region = 'auto', service = 's3', ak, sk, expires = 900, headers = {}, now = new Date() }) {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');           // 20130524T000000Z
  const date = amz.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const hs = Object.assign({ host }, Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])));
  const names = Object.keys(hs).sort();
  const q = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${ak}/${scope}`, 'X-Amz-Date': amz,
    'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': names.join(';'),
  };
  const qs = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join('&');
  const canon = [method, path.split('/').map(enc).join('/'), qs, names.map((n) => `${n}:${hs[n]}\n`).join(''), names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const sts = ['AWS4-HMAC-SHA256', amz, scope, sha(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + sk, date), region), service), 'aws4_request');
  const sig = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return `https://${host}${path.split('/').map(enc).join('/')}?${qs}&X-Amz-Signature=${sig}`;
}

function signed(method, key, extra = {}) {
  const e = env();
  return presign({ method, host: e.host, path: `${e.prefix}/${e.bucket}/${key}`, region: e.region, ak: e.ak, sk: e.sk, ...extra });
}

const typeOfName = (name) => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); const ext = m ? m[1].toLowerCase() : ''; return EXT_TYPE[ext] ? { ext, type: EXT_TYPE[ext] } : null; };
const newKey = (ext) => `songs/${crypto.randomBytes(8).toString('hex')}.${ext}`;
const publicUrl = (key) => `${env().pub}/${key}`;
const keyFromUrl = (url) => {
  const pub = env().pub; const u = String(url || '');
  if (!pub || !u.startsWith(pub + '/')) return null;
  const k = u.slice(pub.length + 1);
  return KEY_RE.test(k) ? k : null;
};

// URL unggah (PUT) yang berlaku 15 menit; Content-Type ikut ditandatangani
const uploadUrl = (key, type) => signed('PUT', key, { headers: { 'content-type': type }, expires: 900 });

async function head(key) {
  const r = await fetch(signed('HEAD', key, { expires: 120 }), { method: 'HEAD' });
  if (!r.ok) return null;
  return { size: Number(r.headers.get('content-length')) || 0, type: r.headers.get('content-type') || '' };
}
async function firstBytes(key, n = 64) {
  const r = await fetch(signed('GET', key, { expires: 120 }), { headers: { Range: `bytes=0-${n - 1}` } });
  if (!r.ok && r.status !== 206) return null;
  return Buffer.from(await r.arrayBuffer());
}
async function remove(key) {
  try { const r = await fetch(signed('DELETE', key, { expires: 120 }), { method: 'DELETE' }); return r.ok || r.status === 404; } catch (e) { return false; }
}

module.exports = { configured, presign, typeOfName, newKey, publicUrl, keyFromUrl, uploadUrl, head, firstBytes, remove, KEY_RE, EXT_TYPE };
