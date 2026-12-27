const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const adminCtl = require('../server/controllers/adminController');
const svc = require('../server/services/redeemAnnounceService');

test('kode redeem baru dikirim ke bot; hadiah teks tidak membocorkan isinya', async () => {
  process.env.WA_NOTIFY_URL = 'http://bot.local:3000/notify'; process.env.WA_NOTIFY_KEY = 'k';
  state.db = new FakeDb({});
  state.axiosCalls.length = 0;
  let r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { code: 'ABCD1234', type: 'premium', value: 7, maxUses: 5, label: 'Natal' } }, r);
  assert.equal(r.statusCode, 201);
  await new Promise((x) => setImmediate(x));
  const c = state.axiosCalls.find((x) => /\/redeem\/new$/.test(x.url));
  assert.ok(c); assert.equal(c.url, 'http://bot.local:3000/redeem/new');
  assert.deepEqual([c.body.code, c.body.type, c.body.value, c.body.maxUses, c.body.label], ['ABCD1234', 'premium', 7, 5, 'Natal']);
  assert.equal(c.opts.headers['x-api-key'], 'k');
  state.axiosCalls.length = 0;
  r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { code: 'RAHASIA1', type: 'text', value: 'isi rahasia', maxUses: 0 } }, r);
  await new Promise((x) => setImmediate(x));
  const t = state.axiosCalls.find((x) => /\/redeem\/new$/.test(x.url));
  assert.equal(t.body.type, 'text'); assert.equal('value' in t.body, false);
});

test('bot tidak dikonfigurasi atau error: pembuatan kode tetap sukses', async () => {
  delete process.env.WA_NOTIFY_URL; delete process.env.WA_NOTIFY_KEY;
  state.db = new FakeDb({});
  assert.equal((await svc.announce('X', { type: 'limit', value: 1 })).ok, false);
  const r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { type: 'limit', value: 3 } }, r);
  assert.equal(r.statusCode, 201);
});
