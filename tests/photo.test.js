const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const photos = require('../server/services/photoService');
const auth = require('../server/controllers/authController');
const admin = require('../server/controllers/adminController');
const chat = require('../server/controllers/chatController');

const jpg = (n) => 'data:image/jpeg;base64,' + Buffer.alloc(n, 1).toString('base64');
const gif = (n = 100) => 'data:image/gif;base64,' + Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(n)]).toString('base64');
const mp4 = (n = 100) => 'data:video/mp4;base64,' + Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(n)]).toString('base64');
const base = { photoURL: jpg(900), photoThumb: jpg(300) };

test('pp bergerak: validasi GIF (semua), MP4 (owner saja), ukuran & isi file', () => {
  assert.equal(photos.validatePhotoChange({ ...base, anim: { data: gif() } }).anim.type, 'gif');
  assert.throws(() => photos.validatePhotoChange({ ...base, anim: { data: mp4() } }), /khusus owner/);
  assert.equal(photos.validatePhotoChange({ ...base, anim: { data: mp4() } }, { allowMp4: true }).anim.type, 'mp4');
  assert.throws(() => photos.validatePhotoChange({ ...base, anim: { data: gif(1024 * 1024) } }), /GIF terlalu besar/);
  assert.throws(() => photos.validatePhotoChange({ ...base, anim: { data: 'data:image/gif;base64,' + Buffer.from('bukan gif').toString('base64') } }), /bukan GIF/);
  assert.throws(() => photos.validatePhotoChange({ ...base, anim: { data: 'data:video/mp4;base64,' + Buffer.alloc(64).toString('base64') } }, { allowMp4: true }), /bukan MP4/);
  assert.throws(() => photos.validatePhotoChange({ photoURL: 'x', photoThumb: 'y' }), /Foto tidak valid/);
  assert.equal(photos.validatePhotoChange({}), null);
  assert.deepEqual(photos.validatePhotoChange({ photoURL: '', photoThumb: '' }), { main: '', thumb: '', anim: null });
});

test('pp bergerak: simpan lewat profil, tampil di profil & chat, ganti foto diam menghapus animasi', async () => {
  state.db = new FakeDb({ users: { u1abcdef: { name: 'Budi', username: 'budi', role: 'user', createdAt: 1 } } });
  let r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: { ...base, anim: { type: 'gif', data: gif() } } }, r);
  assert.equal(r.statusCode, 200);
  assert.ok(state.db.root.userAnim.u1abcdef.d);
  // user biasa tidak boleh MP4
  r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: { ...base, anim: { data: mp4() } } }, r);
  assert.equal(r.statusCode, 400);
  // chat memberi URL animasi
  r = mockRes();
  await chat.getAvatars({ query: { uids: 'u1abcdef' } }, r);
  assert.match(r.body.data.u1abcdef, /^\/api\/public\/avatar\/u1abcdef\.gif\?v=\d+$/);
  // ganti ke foto diam -> animasi hilang
  r = mockRes();
  await auth.updateProfile({ user: { uid: 'u1abcdef', role: 'user' }, body: base }, r);
  assert.ok(!state.db.root.userAnim && !state.db.root.userAnimMeta);
  r = mockRes(); await chat.getAvatars({ query: { uids: 'u1abcdef' } }, r);
  assert.match(r.body.data.u1abcdef, /^data:image\/jpeg/);
});

test('pp bergerak: owner pakai MP4 untuk diri sendiri dan mengganti PP user lain; non-owner ditolak', async () => {
  state.db = new FakeDb({ users: { o1abcdef: { username: 'own', role: 'owner' }, u2abcdef: { username: 'ani', role: 'user' } } });
  let r = mockRes();
  await auth.updateProfile({ user: { uid: 'o1abcdef', role: 'owner' }, body: { ...base, anim: { data: mp4() } } }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.userAnimMeta.o1abcdef.t, 'mp4');

  r = mockRes();
  await admin.setUserPhoto({ user: { uid: 'x', role: 'admin' }, params: { uid: 'u2abcdef' }, body: base }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes();
  await admin.setUserPhoto({ user: { uid: 'o1abcdef', role: 'owner' }, params: { uid: 'u2abcdef' }, body: { ...base, anim: { data: mp4() } } }, r);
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

test('pp bergerak: file disajikan publik dengan dukungan Range, id aneh ditolak', async () => {
  let router;
  try { router = require('../server/routes/public'); } catch (e) { return; } // express tidak terpasang di lingkungan tes ini
  const h = router.stack.find((l) => l.route && l.route.path === '/avatar/:file').route.stack[0].handle;
  const buf = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(992, 7)]);
  state.db = new FakeDb({ userAnim: { abcdef12: { t: 'mp4', d: buf.toString('base64') } } });
  let r = mockRes(); await h({ params: { file: 'abcdef12.mp4' }, headers: {} }, r);
  assert.equal(r.statusCode, 200); assert.equal(r.headers['Content-Type'], 'video/mp4'); assert.equal(r.body.length, 1000);
  r = mockRes(); await h({ params: { file: 'abcdef12.mp4' }, headers: { range: 'bytes=0-99' } }, r);
  assert.equal(r.statusCode, 206); assert.equal(r.body.length, 100);
  r = mockRes(); await h({ params: { file: 'abcdef12.gif' }, headers: {} }, r); assert.equal(r.statusCode, 404);
  r = mockRes(); await h({ params: { file: '../x.mp4' }, headers: {} }, r); assert.equal(r.statusCode, 404);
});
