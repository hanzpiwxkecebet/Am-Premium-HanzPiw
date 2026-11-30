// Membuat sepasang kunci VAPID untuk Web Push. Jalankan: node scripts/gen-vapid.js
// Salin hasilnya ke env Vercel: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (rahasia!), VAPID_SUBJECT=mailto:emailkamu@domain.com
const crypto = require('crypto');
const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();
console.log('VAPID_PUBLIC_KEY=' + ecdh.getPublicKey().toString('base64url'));
console.log('VAPID_PRIVATE_KEY=' + ecdh.getPrivateKey().toString('base64url'));
console.log('VAPID_SUBJECT=mailto:emailkamu@domain.com');
