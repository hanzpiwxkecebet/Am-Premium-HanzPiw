const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb } = require('./helpers');
const { isPremiumExpired, expirePremiumIfNeeded, extendPremium } = require('../server/services/premiumService');
const { maintainEmails, isUsedExpired, USED_RETENTION_MS, LOCK_TTL_MS } = require('../server/services/emailService');

const DAY = 24 * 60 * 60 * 1000;

test('premium: kedaluwarsa hanya untuk role premium yang punya masa aktif lewat', () => {
  const now = 1_000_000_000;
  assert.equal(isPremiumExpired({ role: 'premium', premiumExpiresAt: now - 1 }, now), true);
  assert.equal(isPremiumExpired({ role: 'premium', premiumExpiresAt: now + 1 }, now), false);
  assert.equal(isPremiumExpired({ role: 'premium' }, now), false, 'tanpa masa aktif = permanen (diberi admin)');
  assert.equal(isPremiumExpired({ role: 'admin', premiumExpiresAt: now - 1 }, now), false, 'staff tidak disentuh');
  assert.equal(isPremiumExpired({ role: 'user', premiumExpiresAt: now - 1 }, now), false);
});

test('premium: extendPremium memperpanjang dari sisa masa, bukan menimpa', () => {
  const now = 1_000_000_000;
  assert.equal(extendPremium(0, 30, now), now + 30 * DAY);
  assert.equal(extendPremium(now + 10 * DAY, 30, now), now + 40 * DAY);
  assert.equal(extendPremium(now - 5 * DAY, 30, now), now + 30 * DAY, 'masa lama sudah lewat: mulai dari sekarang');
});

test('premium: expirePremiumIfNeeded menurunkan role di database', async () => {
  const now = Date.now();
  const db = new FakeDb({ users: { u1: { role: 'premium', premiumExpiresAt: now - 1000 }, u2: { role: 'premium', premiumExpiresAt: now + DAY } } });
  const a = await expirePremiumIfNeeded(db, 'u1', await db.ref('users/u1').once('value').then((s) => s.val()), now);
  assert.equal(a.role, 'user');
  assert.equal(db.root.users.u1.role, 'user');
  assert.ok(db.root.users.u1.premiumExpiresAt == null);
  const b = await expirePremiumIfNeeded(db, 'u2', db.root.users.u2, now);
  assert.equal(b.role, 'premium');
});

test('email: terpakai > 7 hari dihapus, < 7 hari tetap "used", lock basi dilepas', async () => {
  const now = 2_000_000_000_000;
  const db = new FakeDb({
    emails: {
      oldUsed:   { email: 'a@x.com', authorized: true, status: 'used', usedAt: now - 7 * DAY - 1 },
      freshUsed: { email: 'b@x.com', authorized: true, status: 'used', usedAt: now - 6 * DAY },
      staleLock: { email: 'c@x.com', authorized: true, status: 'in_use', lockedBy: 'u9', lockedAt: now - LOCK_TTL_MS - 1, lockedRequestId: 'req-1' },
      freshLock: { email: 'd@x.com', authorized: true, status: 'in_use', lockedBy: 'u8', lockedAt: now - 1000 },
      free:      { email: 'e@x.com', authorized: true, status: 'available' },
    },
    usage: { u9: { 'req-1': { status: 'waiting_verification' } } },
  });
  const r = await maintainEmails(db, now);
  assert.deepEqual(r, { purged: 1, released: 1 });
  assert.equal(db.root.emails.oldUsed, undefined, 'email terpakai 7 hari dihapus');
  assert.equal(db.root.emails.freshUsed.status, 'used', 'belum 7 hari: tetap Telah Digunakan');
  assert.equal(db.root.emails.staleLock.status, 'available');
  assert.ok(db.root.emails.staleLock.lockedBy == null);
  assert.equal(db.root.emails.freshLock.status, 'in_use');
  assert.equal(db.root.emails.free.status, 'available');
  assert.equal(db.root.usage.u9['req-1'].status, 'expired');
  // idempotent
  assert.deepEqual(await maintainEmails(db, now), { purged: 0, released: 0 });
});

test('email: batas tepat 7 hari', () => {
  const now = 5_000_000_000_000;
  assert.equal(isUsedExpired({ status: 'used', usedAt: now - USED_RETENTION_MS }, now), true);
  assert.equal(isUsedExpired({ status: 'used', usedAt: now - USED_RETENTION_MS + 1 }, now), false);
  assert.equal(isUsedExpired({ status: 'used' }, now), false, 'tanpa usedAt tidak dihapus');
});

// ─── Playlist backsound ────────────────────────────────────────
const { sanitizePlaylist, readPlaylist } = require('../server/services/playlistService');

test('playlist: kategori dirapikan, duplikat & baris kosong dibuang, "ALL" tidak disimpan', () => {
  const out = sanitizePlaylist([
    { title: '  Lagu A ', url: 'https://x.com/a.mp3', cat: ' sad ' },
    { title: 'Dobel', url: 'https://x.com/a.mp3', cat: 'OLD' },
    { title: '', url: '', cat: 'OLD' },
    { title: '', url: 'http://x.com/b.mp3', cat: 'all' },
  ]);
  assert.deepEqual(out, [
    { title: 'Lagu A', url: 'https://x.com/a.mp3', cat: 'SAD' },
    { title: 'Lagu 2', url: 'http://x.com/b.mp3', cat: '' },
  ]);
});

test('playlist: URL tidak valid / terlalu banyak lagu ditolak, data DB rusak jadi kosong', () => {
  assert.throws(() => sanitizePlaylist([{ title: 'x', url: 'javascript:alert(1)' }]), /URL/);
  assert.throws(() => sanitizePlaylist([{ title: 'x', url: 'https://a b.com/x.mp3' }]), /URL/);
  assert.throws(() => sanitizePlaylist(Array.from({ length: 61 }, (_, i) => ({ url: `https://x.com/${i}.mp3` }))), /Maksimal/);
  assert.throws(() => sanitizePlaylist('bukan array'), /daftar/);
  assert.deepEqual(readPlaylist(null), []);
  assert.deepEqual(readPlaylist([{ url: 'ftp://x' }]), []);
  assert.equal(readPlaylist({ 0: { title: 'A', url: 'https://x.com/a.mp3', cat: 'old' } })[0].cat, 'OLD');
});
// ─── Global Chat ───────────────────────────────────────────────
const chatSvc = require('../server/services/chatService');

test('chat: teks dibersihkan (kontrol, bidi), tidak di-escape HTML, dipotong 500', () => {
  assert.equal(chatSvc.cleanText('  halo ‮ dunia\u0000  '), 'halo  dunia');
  assert.equal(chatSvc.cleanText('<3 & "oke"'), '<3 & "oke"', 'tampil pakai textContent, jadi tidak di-escape');
  assert.equal(chatSvc.cleanText('a\n\n\n\n\nb'), 'a\n\nb');
  assert.equal(chatSvc.cleanText('x'.repeat(900)).length, 500);
  assert.equal(chatSvc.cleanText(null), '');
});

test('chat: data URL gambar divalidasi lewat byte pertama, bukan header', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
  const ok = chatSvc.parseImageDataUrl('data:image/jpeg;base64,' + jpeg.toString('base64'));
  assert.equal(ok.mime, 'image/jpeg');
  const fake = Buffer.from('<svg onload=alert(1)></svg>' + ' '.repeat(20));
  assert.equal(chatSvc.parseImageDataUrl('data:image/png;base64,' + fake.toString('base64')), null, 'isi bukan PNG');
  assert.equal(chatSvc.parseImageDataUrl('data:image/svg+xml;base64,AAAA'), null);
  assert.equal(chatSvc.parseImageDataUrl('data:image/jpeg;base64,' + Buffer.concat([jpeg, Buffer.alloc(300 * 1024)]).toString('base64')), null, 'terlalu besar');
  assert.equal(chatSvc.validMediaId('0123456789abcdef'), true);
  assert.equal(chatSvc.validMediaId('../../etc/passwd'), false);
});

test('chat: link stiker dikenali (Telegram, sticker.ly, gambar langsung) dan yang berbahaya ditolak', () => {
  assert.deepEqual(chatSvc.parseStickerLink('https://t.me/addstickers/Cat_Pack'), { type: 'telegram', name: 'Cat_Pack' });
  assert.deepEqual(chatSvc.parseStickerLink('tg://addstickers?set=Cat_Pack'), { type: 'telegram', name: 'Cat_Pack' });
  assert.deepEqual(chatSvc.parseStickerLink('sticker.ly/s/ABC123'), { type: 'stickerly', code: 'ABC123', url: 'https://sticker.ly/s/ABC123' });
  assert.equal(chatSvc.parseStickerLink('https://cdn.example.com/a/b.webp').type, 'direct');
  assert.equal(chatSvc.parseStickerLink('http://127.0.0.1/x.png'), null);
  assert.equal(chatSvc.parseStickerLink('https://10.0.0.5/x.png'), null);
  assert.equal(chatSvc.parseStickerLink('https://evil.com/page'), null);
  assert.equal(chatSvc.isSafePublicUrl('https://localhost/x.png'), false);
  assert.equal(chatSvc.isSafePublicUrl('https://user:pw@example.com/x.png'), false);
  assert.equal(chatSvc.isSafePublicUrl('https://[::1]/x.png'), false);
});

test('chat: gambar stiker sticker.ly diambil dari HTML, urut, pack yang cocok kodenya dipilih', () => {
  const u = (code, n) => `https://stickerly.pstatic.net/sticker_pack/AAA/${code}/2/uuid-${String(n).padStart(3, '0')}.png`;
  const html = `<title>Kucing Lucu - Sticker.ly</title>
    <img src="${u('OTHER1', 0)}"><img src="${u('WTKUQD', 2)}"><img src="${u('WTKUQD', 0)}"><img src="${u('WTKUQD', 1)}"><img src="${u('WTKUQD', 1)}">
    <script>{"x":"${u('WTKUQD', 3).replace(/\//g, '\\/')}"}</script>`;
  const r = chatSvc.extractStickerly(html, 'WTKUQD');
  assert.equal(r.name, 'Kucing Lucu');
  assert.deepEqual(r.urls, [0, 1, 2, 3].map((n) => u('WTKUQD', n)));
  assert.deepEqual(chatSvc.extractStickerly('<html></html>', 'X').urls, []);
});

test('ticker: tiap bar punya label sendiri, maks 5, data lama tetap terbaca', () => {
  const { sanitizeTicker, readTicker } = require('../server/services/tickerService');
  const t = sanitizeTicker({ enabled: true, items: [{ label: '  Welcome ', text: 'a' }, { label: 'x', text: '' }, { text: '  b  ' }, { label: 'Info', text: 'c' }] });
  assert.deepEqual(t, { enabled: true, items: [{ label: 'Welcome', text: 'a' }, { label: 'PENGUMUMAN', text: 'b' }, { label: 'Info', text: 'c' }] });
  assert.equal(sanitizeTicker({ label: 'x'.repeat(40), items: [{ text: 'y'.repeat(500) }] }).items[0].text.length, 240);
  assert.equal(sanitizeTicker({ label: 'x'.repeat(40), items: [{ text: 'y' }] }).items[0].label.length, 14);
  assert.throws(() => sanitizeTicker({ items: [1, 2, 3, 4, 5, 6].map((n) => ({ text: String(n) })) }), /Maksimal 5/);
  assert.deepEqual(readTicker({ label: 'Lama', items: ['satu', 'dua'] }).items, [{ label: 'Lama', text: 'satu' }, { label: 'Lama', text: 'dua' }]);
  assert.deepEqual(readTicker('rusak'), { enabled: true, items: [] });
  assert.equal(sanitizeTicker({ enabled: false, items: [{ text: 'a' }] }).enabled, false);
});

test('lagu: lirik hanya untuk lagu di playlist, favorit per akun dibersihkan', async () => {
  const { FakeDb, install, mockRes } = require('./helpers');
  const st = install();
  const ex = require('../server/controllers/songExtrasController');
  st.db = new FakeDb({ system: { backsoundPlaylist: [{ title: 'A', url: 'https://x.y/a.mp3', cat: 'OLD' }] } });
  const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };
  assert.equal((await call(ex.putLyrics, { body: { url: 'https://x.y/zzz.mp3', text: 'la' } })).statusCode, 404);
  assert.equal((await call(ex.putLyrics, { body: { url: 'javascript:alert(1)', text: 'la' } })).statusCode, 400);
  assert.equal((await call(ex.putLyrics, { body: { url: 'https://x.y/a.mp3', text: '[00:01.00]baris satu' } })).statusCode, 200);
  const g = await call(ex.getLyrics, { query: { u: 'https://x.y/a.mp3' }, set() {} });
  assert.match(g.body.data.text, /baris satu/);
  assert.equal((await call(ex.putLyrics, { body: { url: 'https://x.y/a.mp3', text: '' } })).statusCode, 200);
  assert.equal((await call(ex.getLyrics, { query: { u: 'https://x.y/a.mp3' } })).body.data.text, '');
  const f = await call(ex.putFavSongs, { user: { uid: 'u1' }, body: { urls: ['https://x.y/a.mp3', 'https://x.y/a.mp3', 'bukan-url', '/api/public/song/0123456789abcdef'] } });
  assert.deepEqual(f.body.data, ['https://x.y/a.mp3', '/api/public/song/0123456789abcdef']);
  assert.deepEqual((await call(ex.getFavSongs, { user: { uid: 'u1' } })).body.data.length, 2);
});

test('ops: statistik harian, backup bisa divalidasi & dipulihkan (gabung), flag notifikasi', async () => {
  const { FakeDb, install, mockRes } = require('./helpers');
  const st = install();
  st.db = new FakeDb({ users: { a: { name: 'A', role: 'user' } }, usernames: { a: { uid: 'a' } }, system: { stats: { totalSuccess: 5 } } });
  const statsSvc = require('../server/services/statsService');
  const backup = require('../server/services/backupService');
  const tg = require('../server/services/telegramService');
  await statsSvc.bump('ok'); await statsSvc.bump('ok'); await statsSvc.bump('fail');
  await statsSvc.markActive('a'); await statsSvc.markActive('a'); await statsSvc.markActive('b');
  const days = await statsSvc.readDaily(3);
  const today = days[days.length - 1];
  assert.equal(days.length, 3);
  assert.equal(today.ok, 2); assert.equal(today.fail, 1); assert.equal(today.successRate, 67); assert.equal(today.active, 2);
  const r = await backup.runBackup({ sendToTelegram: false });
  const back = JSON.parse(require('zlib').gunzipSync(r.buffer).toString());
  assert.equal(back.data.users.a.name, 'A');
  assert.throws(() => backup.validateBackup({ data: [] }), /tidak valid/);
  assert.throws(() => backup.validateBackup({ data: { users: 'x' } }, ['users']), /rusak/);
  assert.throws(() => backup.validateBackup({ data: { users: {} } }, ['chat']), /Pilih minimal/);
  st.db._set('users/b', { name: 'B' });
  const secs = backup.validateBackup({ data: { users: { a: { name: 'A2' } }, hacker: { x: 1 } } });
  assert.deepEqual(Object.keys(secs), ['users'], 'hanya bagian yang diizinkan');
  await backup.restore(secs);
  assert.equal(st.db.root.users.a.name, 'A2'); assert.equal(st.db.root.users.b.name, 'B', 'restore menggabung, tidak menghapus');
  assert.equal(tg.configured(), false);
  assert.equal(await tg.notify('error', 'x'), false);
  const ops = require('../server/controllers/adminOpsController');
  const res = mockRes(); await ops.putFlags({ body: { flags: { newUser: false, ngawur: true } } }, res);
  assert.equal(res.body.data.newUser, false); assert.equal(res.body.data.error, true);
  const res2 = mockRes(); await ops.restoreBackup({ user: { uid: 'o', role: 'owner' }, body: { backup: back, sections: ['users'] } }, res2);
  assert.equal(res2.statusCode, 400, 'tanpa konfirmasi RESTORE ditolak');
});

test('push: enkripsi RFC 8291 bisa didekripsi penerima, tanda tangan VAPID valid, endpoint dibatasi', async () => {
  const crypto = require('crypto');
  const { FakeDb, install } = require('./helpers');
  const st = install(); st.db = new FakeDb({});
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  process.env.VAPID_PUBLIC_KEY = e.getPublicKey().toString('base64url'); process.env.VAPID_PRIVATE_KEY = e.getPrivateKey().toString('base64url');
  const push = require('../server/services/pushService');
  assert.equal(push.configured(), true);
  assert.equal(push.validEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(push.validEndpoint('https://127.0.0.1/x'), false);
  assert.equal(push.validEndpoint('http://fcm.googleapis.com/x'), false);
  // penerima (browser) pura-pura
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  const body = push.encryptPayload(sub, '{"title":"Halo"}');
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain.toString().replace(/\x02$/, ''), '{"title":"Halo"}');
  assert.equal(body.readUInt32BE(16), 4096);
  // VAPID JWT
  const h = push.vapidHeader(sub.endpoint);
  const jwt = /t=([^,]+),/.exec(h)[1].split('.');
  const pubKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: e.getPublicKey().subarray(1, 33).toString('base64url'), y: e.getPublicKey().subarray(33, 65).toString('base64url') }, format: 'jwk' });
  assert.equal(crypto.verify('sha256', Buffer.from(jwt[0] + '.' + jwt[1]), { key: pubKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(jwt[2], 'base64url')), true);
  assert.equal(JSON.parse(Buffer.from(jwt[1], 'base64url')).aud, 'https://fcm.googleapis.com');
});

test('referral: kedua pihak dapat bonus sekali; tolak diri sendiri, perangkat sama, akun lama, kode ganda', async () => {
  const { FakeDb, install, mockRes } = require('./helpers');
  const st = install();
  const now = Date.now();
  st.db = new FakeDb({
    users: { a: { username: 'andi', dailyLimit: 5, createdAt: now - 9e9 }, b: { username: 'budi', dailyLimit: 5, createdAt: now }, c: { username: 'cici', createdAt: now }, old: { username: 'lama', createdAt: now - 9e9 } },
    usernames: { andi: { uid: 'a' }, budi: { uid: 'b' }, cici: { uid: 'c' }, lama: { uid: 'old' } },
    system: { referralBonus: 3, defaultLimit: 5 },
  });
  const acct = require('../server/controllers/accountController');
  const call = async (fn, req) => { const r = mockRes(); await fn(Object.assign({ headers: {}, ip: '1.1.1.1' }, req), r); return r; };
  await call(acct.postDevice, { user: { uid: 'a' }, body: { did: 'aaaaaaaaaaaaaaaa' }, ip: '9.9.9.1' });
  await call(acct.postDevice, { user: { uid: 'b' }, body: { did: 'bbbbbbbbbbbbbbbb' }, ip: '9.9.9.2' });
  await call(acct.postDevice, { user: { uid: 'c' }, body: { did: 'aaaaaaaaaaaaaaaa' }, ip: '9.9.9.3' });   // perangkat sama dengan a
  assert.equal((await call(acct.postDevice, { user: { uid: 'c' }, body: { did: 'xyz' } })).statusCode, 400);
  assert.equal((await call(acct.applyReferral, { user: { uid: 'b' }, body: { code: 'budi' } })).statusCode, 400, 'kode sendiri');
  assert.equal((await call(acct.applyReferral, { user: { uid: 'c' }, body: { code: 'andi' } })).statusCode, 409, 'perangkat sama');
  assert.equal((await call(acct.applyReferral, { user: { uid: 'old' }, body: { code: 'andi' } })).statusCode, 400, 'akun lama');
  const ok = await call(acct.applyReferral, { user: { uid: 'b' }, body: { code: '@Andi' } });
  assert.equal(ok.statusCode, 200);
  assert.equal(st.db.root.users.a.dailyLimit, 8); assert.equal(st.db.root.users.b.dailyLimit, 8);
  assert.equal(st.db.root.users.b.referredBy, 'a'); assert.ok(st.db.root.referrals.a.b);
  assert.equal((await call(acct.applyReferral, { user: { uid: 'b' }, body: { code: 'andi' } })).statusCode, 409, 'tidak bisa dua kali');
  const info = await call(acct.getReferral, { user: { uid: 'a' } });
  assert.equal(info.body.data.count, 1); assert.equal(info.body.data.code, 'andi');
  delete require.cache[require.resolve('../server/controllers/adminOpsController')];   // modul ini terikat DB tes sebelumnya
  const ops = require('../server/controllers/adminOpsController');
  const dup = await call(ops.getDupes, { user: { uid: 'o' } });
  assert.equal(dup.body.data.filter((g) => g.kind === 'perangkat').length, 1);
  assert.equal(dup.body.data.find((g) => g.kind === 'perangkat').users.length, 2);
});

test('chat: pesan sama berulang (3x/60 dtk) ditolak sebagai spam', async () => {
  const { FakeDb, install, mockRes } = require('./helpers');
  const st = install(); st.db = new FakeDb({ users: { s1: { name: 'S', username: 's' } } });
  const ctrl = require('../server/controllers/chatController');
  const send = async (t) => { const r = mockRes(); await ctrl.sendMessage({ user: { uid: 's1', role: 'user' }, body: { text: t }, query: {} }, r); return r.statusCode; };
  assert.equal(await send('promo murah'), 200); assert.equal(await send('promo murah'), 200);
  assert.equal(await send('promo murah'), 429);
  assert.equal(await send('pesan lain'), 200);
});

test('celah: blokir akun kembar di atas batas, bisa diizinkan; pendapatan tercatat; typing/dilihat via server; push @semua', async () => {
  const { FakeDb, install, mockRes } = require('./helpers');
  const st = install();
  st.db = new FakeDb({
    users: { ua: { name: 'A', username: 'aa' }, ub: { name: 'B', username: 'bb' }, uc: { name: 'C', username: 'cc' } },
    system: { maxAccountsPerDevice: 2 },
  });
  Object.keys(require.cache).filter((k) => k.includes('/server/') && !k.includes('/config/')).forEach((k) => delete require.cache[k]);   // modul terikat DB tes lain
  const acct = require('../server/controllers/accountController');
  const call = async (fn, req) => { const r = mockRes(); await fn(Object.assign({ headers: {}, query: {} }, req), r); return r; };
  for (const u of ['ua', 'ub', 'uc']) { await call(acct.postDevice, { user: { uid: u }, body: { did: 'dddddddddddddddd' } }); await new Promise((r) => setTimeout(r, 3)); }
  assert.equal(st.db.root.users.uc.multiBlocked, true, 'akun ke-3 disuspend');
  assert.equal(st.db.root.users.uc.status, 'suspended');
  assert.equal(st.db.root.users.ua.multiBlocked, true, 'akun lama ikut disuspend');
  assert.equal(st.db.root.users.ua.status, 'suspended');
  delete require.cache[require.resolve('../server/controllers/adminOpsController')];
  const ops = require('../server/controllers/adminOpsController');
  await call(ops.allowDupe, { user: { uid: 'o', role: 'owner' }, body: { uid: 'uc', allow: true } });
  assert.equal(st.db.root.users.uc.multiAllowed, true); assert.equal(st.db.root.users.uc.multiBlocked, undefined); assert.equal(st.db.root.users.uc.status, 'active');
  assert.equal((await call(ops.putMaxAccounts, { user: { uid: 'o' }, body: { max: 99 } })).statusCode, 400);
  // pendapatan
  await call(ops.addRevenue, { user: { uid: 'o', role: 'owner' }, body: { amount: 15000, note: 'Premium <b>' } });
  await call(ops.addRevenue, { user: { uid: 'o', role: 'owner' }, body: { amount: -5000 } });
  assert.equal((await call(ops.addRevenue, { user: { uid: 'o' }, body: { amount: 0 } })).statusCode, 400);
  const days = await require('../server/services/statsService').readDaily(1);
  assert.equal(days[0].revenue, 10000);
  const log = await call(ops.revenueLog, { user: { uid: 'o' } });
  assert.equal(log.body.data.length, 2); assert.ok(!/[<>]/.test(JSON.stringify(log.body.data)));
  // typing + dilihat via server
  const chatc = require('../server/controllers/chatController');
  st.db._set('users/ua/name', 'A');
  await call(chatc.postTyping, { user: { uid: 'ua', role: 'user' }, body: { on: true, room: 'umum' } });
  assert.equal(st.db.root.chat.typing.umum.ua.name, 'A');
  await call(chatc.postRead, { user: { uid: 'ua', role: 'user' }, body: { ts: Date.now(), to: 'ub' } });
  assert.ok(st.db.root.chat.reads['ua:ub'].ua.ts);
  assert.equal((await call(chatc.postRead, { user: { uid: 'ua' }, body: { ts: -1 } })).statusCode, 400);
  const state = await call(chatc.getState, { user: { uid: 'ub', role: 'user' }, query: { ping: '0', room: 'umum' } });
  assert.ok(state.body.data.typing.ua);
  await call(chatc.postTyping, { user: { uid: 'ua', role: 'user' }, body: { on: false, room: 'umum' } });
  assert.equal(st.db.root.chat.typing, undefined);
  // lirik otomatis (lrclib dipalsukan)
  const ex = require('../server/controllers/songExtrasController');
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => [{ id: 1, trackName: 'Lagu', artistName: 'Penyanyi', duration: 200.4, syncedLyrics: '[00:01.00]hai' }, { id: 2, trackName: 'Kosong' }] });
  try {
    const r = await call(ex.searchLyrics, { query: { q: 'lagu penyanyi' } });
    assert.equal(r.body.data.length, 1); assert.equal(r.body.data[0].synced, true); assert.match(r.body.data[0].text, /hai/);
    assert.equal((await call(ex.searchLyrics, { query: { q: 'a' } })).statusCode, 400);
  } finally { global.fetch = realFetch; }
  // push @semua: tanpa VAPID tidak mengirim apa pun
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
  assert.equal(await require('../server/services/pushService').sendToAll({ title: 'x' }), 0);
});
