// Web Push asli (notifikasi muncul walau website ditutup) — tanpa dependensi luar: VAPID (RFC 8292) + enkripsi aes128gcm (RFC 8291).
// Env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (buat dengan: node scripts/gen-vapid.js), VAPID_SUBJECT (mailto:... opsional).
const crypto = require('crypto');
const { getDb } = require('../config/firebase');

const b64u = (b) => Buffer.from(b).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s), 'base64url');
const configured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
const publicKey = () => process.env.VAPID_PUBLIC_KEY || '';

// Hanya endpoint layanan push resmi browser yang diterima (cegah SSRF lewat endpoint buatan)
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)$/i;
function validEndpoint(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && PUSH_HOSTS.test(x.hostname) && u.length <= 600; } catch (e) { return false; }
}
const subKey = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex').substring(0, 24);

function privateKeyObject() {
  // Kunci publik 65 byte (04||X||Y), privat 32 byte -> JWK -> KeyObject
  const pub = fromB64u(process.env.VAPID_PUBLIC_KEY), d = fromB64u(process.env.VAPID_PRIVATE_KEY);
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: b64u(d) }, format: 'jwk' });
}

function vapidHeader(endpoint) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || 'mailto:admin@example.com' }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKeyObject(), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${process.env.VAPID_PUBLIC_KEY}`;
}

// RFC 8291: enkripsi payload untuk satu langganan { endpoint, keys: { p256dh, auth } }
function encryptPayload(sub, payload) {
  const uaPublic = fromB64u(sub.keys.p256dh), authSecret = fromB64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, data]);
}

async function sendOne(sub, payloadObj) {
  const body = encryptPayload(sub, JSON.stringify(payloadObj).substring(0, 3000));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: vapidHeader(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
    body, signal: AbortSignal.timeout(5000),
  });
  return r.status;
}

// Kirim ke semua perangkat milik user. Langganan yang sudah mati (404/410) dibuang. Tidak pernah melempar error.
async function sendToUser(uid, payloadObj) {
  if (!configured()) return 0;
  try {
    const db = getDb();
    const snap = await db.ref(`pushSubs/${uid}`).once('value');
    const jobs = [];
    snap.forEach((c) => {
      const sub = c.val();
      if (!sub || !validEndpoint(sub.endpoint) || !sub.keys) return;
      jobs.push(sendOne(sub, payloadObj).then(async (st) => {
        if (st === 404 || st === 410) await db.ref(`pushSubs/${uid}/${c.key}`).remove();
        return st >= 200 && st < 300 ? 1 : 0;
      }).catch(() => 0));
    });
    return (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  } catch (e) { return 0; }
}

// Kirim ke semua pengguna yang berlangganan (untuk @semua dari owner). Dibatasi agar tidak melewati batas waktu fungsi.
async function sendToAll(payloadObj, { exceptUid = null, exceptUids = null, max = 400 } = {}) {
  if (!configured()) return 0;
  try {
    const db = getDb();
    const snap = await db.ref('pushSubs').once('value');
    const jobs = [];
    snap.forEach((u) => {
      if (u.key === exceptUid || (exceptUids && exceptUids.has(u.key))) return;
      u.forEach((c) => {
        const sub = c.val();
        if (jobs.length >= max || !sub || !validEndpoint(sub.endpoint) || !sub.keys) return;
        jobs.push(sendOne(sub, payloadObj).then(async (st) => {
          if (st === 404 || st === 410) await db.ref(`pushSubs/${u.key}/${c.key}`).remove();
          return st >= 200 && st < 300 ? 1 : 0;
        }).catch(() => 0));
      });
    });
    return (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  } catch (e) { return 0; }
}

module.exports = { sendToAll, configured, publicKey, validEndpoint, subKey, sendToUser, encryptPayload, vapidHeader };
