const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install({});
const access = require('../server/services/accessService');
const bot = require('../server/controllers/botController');

const fresh = () => {
  state.db = new FakeDb({
    users: {
      o: { username: 'hanz', role: 'owner', name: 'Hanz' },
      a1: { username: 'naam0212', role: 'admin', name: 'Naam' },
      m1: { username: 'mod1', role: 'moderator', name: 'Mod' },
      g1: { username: 'mgr1', role: 'manager', name: 'Mgr' },
      u1: { username: 'budi', role: 'user', name: 'Budi' },
    },
    usernames: { hanz: { uid: 'o' }, naam0212: { uid: 'a1' }, mod1: { uid: 'm1' }, mgr1: { uid: 'g1' }, budi: { uid: 'u1' } },
  });
  return state.db;
};
const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };

test('effective: default ikut role, owner penuh, user kosong, eksplisit menimpa', () => {
  const OWN7 = { staff: false, ops: false, community: false, stickers: false, audio: false, system: false, danger: false };
  assert.deepEqual(access.effective('admin'), { overview: false, announce: true, emails: true, work: true, users: false, redeem: false, logs: false, ...OWN7 });
  assert.equal(access.effective('manager').users, true);
  assert.equal(access.effective('owner').logs, true);
  assert.equal(access.effective('user').announce, false);
  assert.deepEqual(access.effective('admin', { users: true }), { overview: false, announce: false, emails: false, work: true, users: true, redeem: false, logs: false, ...OWN7 });
  assert.equal(access.effective('manager').system, false);
  assert.equal(access.effective('manager', { system: true }).system, true);
  const any = (user, ...ids) => { const res = mockRes(); let n = false; access.requireAnyMenu(ids)({ user }, res, () => { n = true; }); return n; };
  assert.equal(any({ role: 'admin', menuAccess: { danger: true } }, 'system', 'danger'), true);
  assert.equal(any({ role: 'admin' }, 'system', 'danger'), false);
  assert.equal(access.effective('user', { users: true }).users, false);
});

test('requireMenu: admin tanpa pengaturan boleh email, ditolak users; dengan izin users boleh', () => {
  const run = (user, id) => { const res = mockRes(); let nexted = false; access.requireMenu(id)({ user }, res, () => { nexted = true; }); return { nexted, res }; };
  assert.equal(run({ role: 'admin' }, 'emails').nexted, true);
  assert.equal(run({ role: 'admin' }, 'users').nexted, false);
  assert.equal(run({ role: 'admin', menuAccess: { users: true } }, 'users').nexted, true);
  assert.equal(run({ role: 'admin', menuAccess: { users: true } }, 'emails').nexted, false);
  assert.equal(run({ role: 'owner' }, 'logs').nexted, true);
});

test('bot API: get, toggle, set, all, reset, bukan staf, owner, tidak ditemukan', async () => {
  const db = fresh();
  let r = await call(bot.getAccess, { params: { username: '@Naam0212' } });
  assert.equal(r.body.data.role, 'admin'); assert.equal(r.body.data.custom, false); assert.equal(r.body.data.access.emails, true);

  r = await call(bot.putAccess, { params: { username: 'naam0212' }, body: { toggle: ['users', 'emails'] } });
  assert.equal(r.body.data.access.users, true); assert.equal(r.body.data.access.emails, false); assert.equal(r.body.data.access.announce, true);
  assert.equal(r.body.data.custom, true);
  assert.equal(db.root.users.a1.menuAccess.users, true); assert.equal(db.root.users.a1.menuAccess.system, false); assert.equal(Object.keys(db.root.users.a1.menuAccess).length, 14);

  r = await call(bot.putAccess, { params: { username: 'naam0212' }, body: { all: false } });
  assert.ok(Object.values(r.body.data.access).every((v) => v === false));
  r = await call(bot.putAccess, { params: { username: 'naam0212' }, body: { set: { logs: true, bogus: true } } });
  assert.equal(r.body.data.access.logs, true); assert.equal(db.root.users.a1.menuAccess.bogus, undefined);
  r = await call(bot.putAccess, { params: { username: 'naam0212' }, body: { reset: true } });
  assert.equal(r.body.data.custom, false); assert.equal(db.root.users.a1.menuAccess, undefined);

  r = await call(bot.putAccess, { params: { username: 'budi' }, body: { all: true } }); assert.equal(r.statusCode, 400);
  r = await call(bot.putAccess, { params: { username: 'hanz' }, body: { all: true } }); assert.equal(r.statusCode, 400);
  r = await call(bot.getAccess, { params: { username: 'tidakada' } }); assert.equal(r.statusCode, 404);
  r = await call(bot.getAccess, { params: { username: 'a b' } }); assert.equal(r.statusCode, 404);
});

test('bot API: kunci wajib', async () => {
  delete process.env.BOT_API_KEY;
  const run = (hdr) => { const res = mockRes(); let n = false; bot.botAuth({ headers: hdr }, res, () => { n = true; }); return { n, res }; };
  assert.equal(run({}).res.statusCode, 503);
  process.env.BOT_API_KEY = 'rahasia-panjang';
  assert.equal(run({}).res.statusCode, 401);
  assert.equal(run({ 'x-api-key': 'salah' }).res.statusCode, 401);
  assert.equal(run({ 'x-api-key': 'rahasia-panjang' }).n, true);
});

test('bot API: staff list', async () => {
  fresh();
  const r = await call(bot.staff, {});
  assert.deepEqual(r.body.data.map((x) => x.username), ['mgr1', 'mod1', 'naam0212']);
});
