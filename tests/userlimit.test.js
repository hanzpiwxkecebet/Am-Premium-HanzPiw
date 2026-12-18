const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install({});
const ctrl = require('../server/controllers/adminController');
const lim = require('../server/services/limitService');

const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const owner = { uid: 'own-uid-0001', role: 'owner' };
const mgr = { uid: 'mgr-uid-0001', role: 'manager' };
const seed = () => {
  state.db = new FakeDb({
    system: { defaultDailyLimit: 15 },
    users: {
      'own-uid-0001': { role: 'owner', username: 'own' },
      'mgr-uid-0001': { role: 'manager', username: 'mgr' },
      'usr-uid-0001': { role: 'user', username: 'usr', dailyLimit: 3, usedToday: 3, lastResetDate: lim.getTodayJakarta() },
    },
  });
  lim.clearDefaultLimitCache();
};
const put = (user, body) => call(ctrl.updateUserLimit, { user, params: { uid: 'usr-uid-0001' }, body });

test('limit: owner bisa set user unlimited, generate tidak pernah habis', async () => {
  seed();
  assert.equal((await lim.consumeLimit('usr-uid-0001')).success, false);
  assert.equal((await put(owner, { unlimited: true })).statusCode, 200);
  const c = await lim.checkLimit('usr-uid-0001');
  assert.equal(c.unlimited, true);
  assert.equal(c.remaining, -1);
  const r = await lim.consumeLimit('usr-uid-0001');
  assert.equal(r.success, true);
  assert.equal(r.unlimited, true);
});

test('limit: menetapkan angka mencabut unlimited; reset mengembalikan ke default sistem', async () => {
  seed();
  await put(owner, { unlimited: true });
  await put(owner, { limit: 7 });
  let u = state.db._get('users/usr-uid-0001');
  assert.equal(u.dailyLimit, 7);
  assert.ok(!u.unlimited);
  await put(owner, { unlimited: true });
  const r = await put(owner, { reset: true });
  assert.equal(r.statusCode, 200);
  u = state.db._get('users/usr-uid-0001');
  assert.equal(u.dailyLimit, 15);
  assert.ok(!u.unlimited);
  assert.equal((await lim.checkLimit('usr-uid-0001')).unlimited, undefined);
});

test('limit: manager tidak boleh set unlimited / reset', async () => {
  seed();
  assert.equal((await put(mgr, { unlimited: true })).statusCode, 403);
  assert.equal((await put(mgr, { reset: true })).statusCode, 403);
  assert.equal((await put(mgr, { limit: 9 })).statusCode, 200);
});
