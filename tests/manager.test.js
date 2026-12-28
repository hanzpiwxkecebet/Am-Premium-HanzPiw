const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install({});
const ctrl = require('../server/controllers/adminController');

const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const mgr = { uid: 'mgr-uid-0001', role: 'manager' };
const seed = () => {
  state.db = new FakeDb({
    users: {
      'mgr-uid-0001': { role: 'manager', username: 'mgr' },
      'adm-uid-0001': { role: 'admin', username: 'adm', status: 'suspended' },
      'usr-uid-0001': { role: 'user', username: 'usr', status: 'suspended' },
      'mgr-uid-0002': { role: 'manager', username: 'mgr2', status: 'suspended' },
    },
  });
};
const mk = (b) => call(ctrl.createRedeemCode, { user: mgr, body: b });

test('manager: kode redeem dibatasi nilai, tipe, dan jumlah per hari', async () => {
  seed();
  assert.equal((await mk({ type: 'special', value: 'x' })).statusCode, 403);
  assert.equal((await mk({ type: 'limit', value: 51, maxUses: 1 })).statusCode, 403);
  assert.equal((await mk({ type: 'premium', value: 31, maxUses: 1 })).statusCode, 403);
  assert.equal((await mk({ type: 'limit', value: 10, maxUses: 0 })).statusCode, 403);
  assert.equal((await mk({ type: 'limit', value: 10, maxUses: 101 })).statusCode, 403);
  for (let i = 0; i < ctrl.MANAGER_REDEEM.perDay; i++) assert.equal((await mk({ type: 'limit', value: 10, maxUses: 5 })).statusCode, 201, 'kode ke-' + (i + 1));
  assert.equal((await mk({ type: 'limit', value: 10, maxUses: 5 })).statusCode, 429);
});

test('manager: owner tidak dibatasi', async () => {
  seed();
  const r = await call(ctrl.createRedeemCode, { user: { uid: 'o', role: 'owner' }, body: { type: 'special', value: 'mystery', maxUses: 0 } });
  assert.equal(r.statusCode, 201);
});

test('manager: hanya melihat kode buatannya; owner melihat semua', async () => {
  seed();
  await mk({ type: 'limit', value: 5, maxUses: 1 });
  state.db._set('redeem/PUNYAOWNER', { type: 'limit', value: 5, active: true, createdBy: 'owner', createdAt: 1 });
  assert.equal((await call(ctrl.getRedeemCodes, { user: mgr })).body.data.length, 1);
  assert.equal((await call(ctrl.getRedeemCodes, { user: { uid: 'o', role: 'owner' } })).body.data.length, 2);
});

test('manager: tidak bisa aktifkan / atur limit sesama manager manager lain; user biasa boleh', async () => {
  seed();
  assert.equal((await call(ctrl.activateUser, { user: mgr, params: { uid: 'mgr-uid-0002' } })).statusCode, 403);
  assert.equal((await call(ctrl.updateUserLimit, { user: mgr, params: { uid: 'mgr-uid-0002' }, body: { adjustment: 5 } })).statusCode, 403);
  const ok = await call(ctrl.activateUser, { user: mgr, params: { uid: 'usr-uid-0001' } });
  assert.equal(ok.statusCode, 200);
});

test('ubah role: manager bisa diberikan owner, tapi owner tidak bisa dibuat lewat API', async () => {
  seed();
  const own = { uid: 'owner-uid-01', role: 'owner' };
  state.db._set('users/owner-uid-01', { role: 'owner', username: 'o' });
  const r = await call(ctrl.updateUserRole, { user: own, params: { uid: 'usr-uid-0001' }, body: { role: 'manager' } });
  assert.equal(r.statusCode, 200);
  assert.equal(state.db._get('users/usr-uid-0001/role'), 'manager');
  assert.equal((await call(ctrl.updateUserRole, { user: own, params: { uid: 'usr-uid-0001' }, body: { role: 'owner' } })).statusCode, 403);
});
