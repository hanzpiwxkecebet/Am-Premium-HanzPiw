const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const access = require('../server/services/accessService');
const acct = require('../server/controllers/accountController');
const adminCtl = require('../server/controllers/adminController');
const colors = require('../server/controllers/roleColorController');
const act = require('../server/services/adminActivityService');
const bot = require('../server/controllers/botController');

test('tangan kanan: semua menu kecuali Danger Zone, tidak bisa dikurangi lewat menuAccess', () => {
  const e = access.effective('righthand', { overview: false });
  assert.equal(e.danger, false);
  assert.ok(access.MENU_IDS.filter((id) => id !== 'danger').every((id) => e[id] === true));
  assert.equal(access.effective('owner').danger, true);
  assert.ok(access.isStaffRole('righthand'));
  assert.ok(access.LEVEL.righthand > access.LEVEL.manager && access.LEVEL.righthand < access.LEVEL.owner);
});

test('tangan kanan: hanya owner yang bisa mengangkat; tangan kanan tidak bisa mengangkat sesama / owner', async () => {
  state.db = new FakeDb({ users: { t1abcdef: { username: 'tt', role: 'user' }, m1abcdef: { username: 'mm', role: 'manager' } } });
  let r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 't1abcdef' }, body: { role: 'righthand' }, user: { uid: 'o1abcdef', role: 'owner' } }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.users.t1abcdef.role, 'righthand');
  r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 'm1abcdef' }, body: { role: 'righthand' }, user: { uid: 't1abcdef', role: 'righthand' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 'm1abcdef' }, body: { role: 'admin' }, user: { uid: 't1abcdef', role: 'righthand' } }, r);
  assert.equal(r.statusCode, 200); // boleh mengelola role di bawahnya
});

test('warna role: simpan hex valid, tolak yang salah, kosong = bawaan; hanya owner/tangan kanan', async () => {
  state.db = new FakeDb({});
  let r = mockRes();
  await colors.put({ user: { uid: 'x', role: 'admin' }, body: { owner: '#112233' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'owner' }, body: { owner: 'merah' } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'owner' }, body: { owner: '#FF8800', righthand: '#00AAFF' } }, r);
  assert.deepEqual(r.body.data, { owner: '#ff8800', righthand: '#00aaff' });
  r = mockRes(); await colors.getPublic({}, Object.assign(r, { set() {} }));
  assert.equal(r.body.data.righthand, '#00aaff');
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'righthand' }, body: { owner: '' } }, r);
  assert.deepEqual(r.body.data, { righthand: '#00aaff' });
});

test('top admin: skor aksi x3 + pesan + hari login x5, hanya staf, periode', async () => {
  const today = act.dayKey(), old = act.dayKey(Date.now() - 20 * 86400000);
  state.db = new FakeDb({
    users: { a1abcdef: { name: 'Ani', username: 'ani', role: 'admin' }, b1abcdef: { name: 'Budi', username: 'budi', role: 'moderator' }, c1abcdef: { name: 'Cici', username: 'cici', role: 'user' } },
    adminActivity: {
      [today]: { a1abcdef: { act: 4, chat: 10, login: 1 }, b1abcdef: { act: 1, chat: 2, login: 1 }, c1abcdef: { act: 99 } },
      [old]: { b1abcdef: { act: 50, chat: 0, login: 1 } },
    },
  });
  let list = await act.ranking('week');
  assert.deepEqual(list.map((x) => x.username), ['ani', 'budi']); // cici bukan staf
  assert.equal(list[0].score, 4 * 3 + 10 + 5);
  assert.equal(list[1].score, 1 * 3 + 2 + 5);
  list = await act.ranking('month');
  assert.equal(list[0].username, 'budi'); // 51 aksi + 2 pesan + 2 hari login
  assert.equal(list[0].score, 51 * 3 + 2 + 10);
  // bump menghitung hanya staf, bot/system diabaikan
  await act.bump('a1abcdef', 'admin', 'act'); await act.bump('c1abcdef', 'user', 'act'); await act.bump('bot', 'owner', 'act');
  assert.equal(state.db.root.adminActivity[today].a1abcdef.act, 5);
  assert.equal(state.db.root.adminActivity[today].c1abcdef.act, 99);
  assert.ok(!state.db.root.adminActivity[today].bot);
});

test('top admin WA: bot kirim daftar, dibersihkan & disimpan', async () => {
  state.db = new FakeDb({});
  const r = mockRes();
  await bot.putWaAdmins({ body: { list: [{ name: 'Rina\u0000', tag: '+62•••123', n: '40', groups: 3 }, { name: 'X', n: 0 }] } }, r);
  assert.equal(r.body.data.saved, 1);
  assert.equal(state.db.root.system.waAdminTop.list[0].name, 'Rina');
  assert.equal(state.db.root.system.waAdminTop.list[0].tag, '62•••123');
});

test('1 HP 1 akun: akun ke-2 diblokir, akun pertama aman, owner dikecualikan, izin manual dihormati', async () => {
  const did = 'abcdef0123456789abcd';
  state.db = new FakeDb({ users: {
    a1abcdef: { name: 'A', username: 'a', role: 'user' }, b1abcdef: { name: 'B', username: 'b', role: 'user' },
    c1abcdef: { name: 'C', username: 'c', role: 'user', multiAllowed: true }, o1abcdef: { name: 'O', username: 'o', role: 'owner' },
  } });
  const sync = async (uid, role) => { const r = mockRes(); await acct.postDevice({ user: { uid, role }, body: { did }, headers: {}, ip: '1.1.1.1' }, r); return r; };
  await sync('o1abcdef', 'owner'); // owner tidak memakai jatah
  await sync('a1abcdef', 'user');
  assert.ok(!state.db.root.users.a1abcdef.multiBlocked);
  await sync('b1abcdef', 'user');
  assert.equal(state.db.root.users.b1abcdef.multiBlocked, true);
  await sync('a1abcdef', 'user'); // akun pertama sinkron lagi: tetap aman
  assert.ok(!state.db.root.users.a1abcdef.multiBlocked);
  await sync('c1abcdef', 'user'); // diizinkan manual
  assert.ok(!state.db.root.users.c1abcdef.multiBlocked);
  await sync('o1abcdef', 'owner');
  assert.ok(!state.db.root.users.o1abcdef.multiBlocked);
  // owner mematikan batas (0) -> tidak ada yang diblokir
  state.db.root.system = { maxAccountsPerDevice: 0 };
  state.db.root.users.d1abcdef = { name: 'D', username: 'd', role: 'user' };
  await sync('d1abcdef', 'user');
  assert.ok(!state.db.root.users.d1abcdef.multiBlocked);
});

test('hadiah redeem teks: hanya owner/tangan kanan, tidak mengubah akun, teks tampil ke user', async () => {
  const redeem = require('../server/controllers/redeemController');
  state.db = new FakeDb({ users: { u1abcdef: { username: 'uu', role: 'user', dailyLimit: 5 } } });
  let r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'm1abcdef', role: 'manager' }, body: { type: 'text', value: 'Kena prank 🗿' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { type: 'text', value: 'x'.repeat(301) } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 't1abcdef', role: 'righthand' }, body: { code: 'PRANK1', type: 'text', value: 'Kena prank 🗿', maxUses: 0 } }, r);
  assert.equal(r.statusCode, 201);
  r = mockRes();
  await redeem.redeemCode({ user: { uid: 'u1abcdef', role: 'user' }, body: { code: 'PRANK1' } }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.data.type, 'text');
  assert.equal(r.body.data.value, 'Kena prank 🗿');
  assert.equal(state.db.root.users.u1abcdef.dailyLimit, 5);
  assert.equal(state.db.root.users.u1abcdef.role, 'user');
  assert.ok(Object.values(state.db.root.users.u1abcdef.redeemHistory)[0].value === 'Kena prank 🗿');
});
