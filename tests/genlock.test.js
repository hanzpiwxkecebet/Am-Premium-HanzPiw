const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const db = new FakeDb({ system: { genLock: true, genLockMessage: 'Lagi dikunci ya' } });
install({ db });
const { checkLock } = require('../server/middleware/genLock');

const run = async (role) => { const res = mockRes(); let nexted = false; await checkLock({ user: { uid: 'u', role } }, res, () => { nexted = true; }); return { res, nexted }; };

test('lock create: user biasa diblokir dengan pesan kustom (423)', async () => {
  const { res, nexted } = await run('user');
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 423);
  assert.equal(res.body.message, 'Lagi dikunci ya');
  assert.equal(res.body.locked, true);
});
test('lock create: premium/admin juga diblokir, owner lolos', async () => {
  assert.equal((await run('premium')).res.statusCode, 423);
  assert.equal((await run('admin')).res.statusCode, 423);
  assert.equal((await run('owner')).nexted, true);
});
