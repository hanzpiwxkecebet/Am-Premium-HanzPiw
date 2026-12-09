const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const photos = require('../server/services/photoService');
const auth = require('../server/controllers/authController');
const admin = require('../server/controllers/adminController');
const chat = require('../server/controllers/chatController');

const jpg = (n) => 'data:image/jpeg;base64,' + Buffer.alloc(n, 1).toString('base64');
const gifBuf = (n = 100) => Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(n)]);
const mp4Buf = (n = 100) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(n)]);
const base = { photoURL: jpg(900), photoThumb: jpg(300) };

// Meniru klien: start -> chunk berulang (lewat service yang sama dengan endpoint)
async function upload(db, uid, type, buf, allowMp4) {
  const st = await photos.startAnimUpload(db, uid, type, buf.length, { allowMp4 });
  for (let i = 0; i < st.chunks; i++) await photos.putAnimChunk(db, uid, i, buf.subarray(i * st.chunkSize, (i + 1) * st.chunkSize).toString('base64'));
}

test('pp bergerak: validasi jenis, MP4 owner saja, maks 5MB, isi file asli', async () => {
  assert.equal(photos.validatePhotoChange({ ...base, anim: { type: 'gif' } }).animType, 'gif');
  assert.throws(() => photos.validatePhotoChange({ ...base, anim: { type: 'mp4' } }), /khusus owner/);
  assert.equal(photos.validatePhotoChange({ ...base, anim: { type: 'mp4' } }, { allowMp4: true }).animType, 'mp4');
  assert.throws(() => photos.validatePhotoChange({ photoURL: 'x', photoThumb: 'y' }), /Foto tidak valid/);
  assert.equal(photos.validatePhotoChange({}), null);
  assert.deepEqual(photos.validatePhotoChange({ photoURL: '', photoThumb: '' }), { main: '', thumb: '', animType: null });

  const db = new FakeDb({});
  await assert.rejects(photos.startAnimUpload(db, 'u1abcdef', 'gif', 5 * 1024 * 1024 + 1), /terlalu besar/);
  await assert.rejects(photos.startAnimUpload(db, 'u1abcdef', 'mp4', 1000), /khusus owner/);
  await photos.startAnimUpload(db, 'u1abcdef', 'gif', 5 * 1024 * 1024); // tepat 5MB boleh
  // isi bukan GIF
  await upload(db, 'u1abcdef', 'gif', Buffer.alloc(100, 9));
  await assert.rejects(photos.takeUploadedAnim(db, 'u1abcdef', 'gif'), /bukan GIF/);
  // potongan belum lengkap
  await photos.startAnimUpload(db, 'u1abcdef', 'gif', 600 * 1024);
  await photos.putAnimChunk(db, 'u1abcdef', 0, gifBuf(512 * 1024 - 6).toString('base64'));
  await assert.rejects(photos.takeUploadedAnim(db, 'u1abcdef', 'gif'), /belum terkirim/);
  await assert.rejects(photos.putAnimChunk(db, 'u1abcdef', 1, Buffer.alloc(10).toString('base64')), /tidak sesuai/);
});

test('pp bergerak: GIF 5MB multi-potongan tersimpan utuh; foto diam baru menghapus animasi', async () => {
  state.db = new FakeDb({ users: { u1abcdef: { name: 'Budi', username: 'budi', role: 'user', createdAt: 1 } } });
  const big = gifBuf(5 * 1024 * 1024 - 6);
  await upload(state.db, 'u1abcdef', 'gif', big, false);
  let r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: { ...base, anim: { type: 'gif' } } }, r);
  assert.equal(r.statusCode, 200);
  const meta = state.db.root.userAnimMeta.u1abcdef;
  assert.equal(meta.s, 5 * 1024 * 1024); assert.equal(meta.n, 10);
  const parts = []; for (let i = 0; i < meta.n; i++) parts.push(Buffer.from(state.db.root.userAnimData.u1abcdef[i], 'base64'));
  assert.ok(Buffer.concat(parts).equals(big));
  assert.ok(!state.db.root.userAnimUp);
  r = mockRes(); await chat.getAvatars({ query: { uids: 'u1abcdef' } }, r);
  assert.match(r.body.data.u1abcdef, /^\/api\/public\/avatar\/u1abcdef\.gif\?v=\d+$/);
  r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: base }, r);
  assert.ok(!state.db.root.userAnimMeta && !state.db.root.userAnimData);
  r = mockRes(); await chat.getAvatars({ query: { uids: 'u1abcdef' } }, r);
  assert.match(r.body.data.u1abcdef, /^data:image\/jpeg/);
  // user biasa tidak bisa MP4
  r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: { ...base, anim: { type: 'mp4' } } }, r);
  assert.equal(r.statusCode, 400);
});

test('pp bergerak: owner MP4 untuk diri sendiri & PP user lain; non-owner ditolak', async () => {
  state.db = new FakeDb({ users: { o1abcdef: { username: 'own', role: 'owner' }, u2abcdef: { username: 'ani', role: 'user' } } });
  await upload(state.db, 'o1abcdef', 'mp4', mp4Buf(2000), true);
  let r = mockRes();
  await auth.updateProfile({ user: { uid: 'o1abcdef', role: 'owner' }, body: { ...base, anim: { type: 'mp4' } } }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.userAnimMeta.o1abcdef.t, 'mp4');

  r = mockRes();
  await admin.setUserPhoto({ user: { uid: 'x', role: 'admin' }, params: { uid: 'u2abcdef' }, body: base }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes(); await admin.userAnimStart({ user: { role: 'admin' }, params: { uid: 'u2abcdef' }, body: { type: 'gif', size: 100 } }, r);
  assert.equal(r.statusCode, 403);
  await upload(state.db, 'u2abcdef', 'mp4', mp4Buf(3000), true);
  r = mockRes();
  await admin.setUserPhoto({ user: { uid: 'o1abcdef', role: 'owner' }, params: { uid: 'u2abcdef' }, body: { ...base, anim: { type: 'mp4' } } }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.userAnimMeta.u2abcdef.t, 'mp4');
  r = mockRes();
  await admin.setUserPhoto({ user: { uid: 'o1abcdef', role: 'owner' }, params: { uid: 'u2abcdef' }, body: { photoURL: '', photoThumb: '' } }, r);
  assert.equal(r.statusCode, 200); assert.ok(!state.db.root.userAnimMeta || !state.db.root.userAnimMeta.u2abcdef);
});

test('daftar user: 50 terbaru saja, sisanya lewat pencarian, staf bisa diambil terpisah', async () => {
  const users = {};
  for (let i = 0; i < 120; i++) users['uid' + String(i).padStart(5, '0')] = { name: 'N' + i, username: 'user' + i, email: `e${i}@x.com`, role: i === 3 ? 'admin' : 'user', createdAt: i, provider: 'email' };
  state.db = new FakeDb({ users });
  const call = async (query) => { const r = mockRes(); await admin.getUsers({ query }, r); return r.body; };
  let b = await call({});
  assert.equal(b.data.length, 50); assert.equal(b.meta.total, 120); assert.equal(b.data[0].username, 'user119');
  b = await call({ q: 'user7' });
  assert.ok(b.data.length > 0 && b.data.every((u) => u.username.includes('user7')));
  assert.ok((await call({ q: 'user0' })).data.some((u) => u.username === 'user0')); // user lama tetap ketemu lewat cari
  b = await call({ staff: '1' });
  assert.deepEqual(b.data.map((u) => u.username), ['user3']);
  assert.equal((await call({ role: 'admin' })).data.length, 1);
});

