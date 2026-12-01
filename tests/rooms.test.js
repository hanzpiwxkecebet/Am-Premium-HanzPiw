const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install({});
const ctrl = require('../server/controllers/chatController');
const user = (uid, role = 'user') => ({ uid, role });
const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const seed = (extra = {}) => {
  state.db = new FakeDb(Object.assign({ users: { u1: { name: 'Budi', username: 'budi' }, adm: { name: 'Adm', username: 'adm' }, own: { name: 'Own', username: 'own' } } }, extra));
  ctrl._resetRoomCache();
};
const send = async (u, body) => { await call(ctrl.loadRoomsMw, {}); return call(ctrl.sendMessage, { user: u, body }); };

test('/closegc: tutup room umum saja, room lain tetap bisa; /opengc membuka lagi', async () => {
  seed();
  const c = await send(user('adm', 'admin'), { room: 'umum', text: '/closegc' });
  assert.equal(c.statusCode, 200);
  assert.deepEqual([c.body.data.room, c.body.data.closed], ['umum', true]);
  assert.equal(Object.keys((state.db.root.chat || {}).messages || {}).length, 0, 'perintah tidak jadi pesan chat');

  ctrl._resetRoomCache();
  const blocked = await send(user('u1'), { room: 'umum', text: 'halo' });
  assert.equal(blocked.statusCode, 403);
  assert.match(blocked.body.message, /ditutup/);
  assert.equal((await send(user('u1'), { room: 'jualbeli', text: 'jual' })).statusCode, 200, 'room lain tetap terbuka');
  assert.equal((await send(user('adm', 'admin'), { room: 'umum', text: 'admin tetap bisa' })).statusCode, 200);
  assert.equal((await send(user('own', 'owner'), { room: 'umum', text: 'owner juga' })).statusCode, 200);

  const o = await send(user('adm', 'admin'), { room: 'umum', text: '/opengc' });
  assert.equal(o.body.data.closed, false);
  ctrl._resetRoomCache();
  assert.equal((await send(user('u1'), { room: 'umum', text: 'halo lagi' })).statusCode, 200);
});

test('/closegc dengan nama room lain, dan user/moderator tidak boleh memakai perintah', async () => {
  seed();
  const c = await send(user('adm', 'admin'), { room: 'umum', text: '/closegc Jual-Beli' });
  assert.equal(c.body.data.room, 'jualbeli');
  assert.ok(state.db.root.chat.closed.jualbeli);
  assert.equal((await send(user('u1'), { room: 'umum', text: '/closegc' })).statusCode, 403);
  assert.equal((await send(user('u1', 'moderator'), { room: 'umum', text: '/closegc' })).statusCode, 403);
  assert.equal((await send(user('adm', 'admin'), { room: 'umum', text: '/closegc tidakada' })).statusCode, 400);
  assert.equal((await send(user('adm', 'admin'), { to: 'u1', text: '/closegc' })).statusCode, 400, 'tidak berlaku di DM');
});

test('grup baru: hanya valid, tidak dobel, bisa dipakai chat, dihapus bersih', async () => {
  seed();
  const r = await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: '  Komunitas  Dev ' } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.data.id, 'komunitas-dev');
  assert.equal((await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: 'komunitas dev' } })).statusCode, 400, 'dobel');
  assert.equal((await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: 'Umum' } })).statusCode, 400, 'nama bawaan');
  assert.equal((await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: '!!' } })).statusCode, 400);

  assert.equal((await send(user('u1'), { room: 'komunitas-dev', text: 'halo grup' })).statusCode, 200);
  assert.equal(Object.keys(state.db.root.chat.rooms['komunitas-dev'].messages).length, 1);
  assert.equal((await send(user('u1'), { room: 'tidak-ada', text: 'x' })).statusCode, 400);

  const closed = await send(user('adm', 'admin'), { room: 'komunitas-dev', text: '/closegc' });
  assert.equal(closed.body.data.name, 'Komunitas Dev');

  assert.equal((await call(ctrl.deleteRoom, { user: user('own', 'owner'), params: { id: 'umum' } })).statusCode, 404, 'bawaan tidak bisa dihapus');
  assert.equal((await call(ctrl.deleteRoom, { user: user('own', 'owner'), params: { id: 'komunitas-dev' } })).statusCode, 200);
  const ch = state.db.root.chat || {};
  assert.equal((ch.rooms || {})['komunitas-dev'], undefined);
  assert.equal((ch.roomList || {})['komunitas-dev'], undefined);
  assert.equal((ch.closed || {})['komunitas-dev'], undefined);
});

test('batas jumlah grup tambahan', async () => {
  seed();
  for (let i = 0; i < 12; i++) assert.equal((await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: 'Grup ' + (i + 10) } })).statusCode, 200);
  assert.equal((await call(ctrl.createRoom, { user: user('own', 'owner'), body: { name: 'Grup lagi' } })).statusCode, 400);
});
