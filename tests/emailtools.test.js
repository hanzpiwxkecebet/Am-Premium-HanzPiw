const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install();
const admin = require('../server/controllers/adminController');
const tools = require('../public/assets/js/email-tools.js');

const seed = () => new FakeDb({ emails: {
  e1: { email: 'b@x.com', status: 'available', authorized: true },
  e2: { email: 'a@x.com', status: 'in_use', authorized: true },
  e3: { email: 'c@x.com', status: 'used', authorized: true },
  e4: { email: 'd@x.com', status: 'disabled', authorized: true },
  e5: { email: 'e@x.com', status: 'available', authorized: false },
  e6: { email: 'f@x.com', status: 'available', authorized: true },
} });
const owner = { uid: 'o', role: 'owner' };

test('EmailTools: status, urut nama, urut per status, filter', () => {
  const list = Object.values(seed().root.emails);
  assert.deepEqual(list.map(tools.statusOf), ['available', 'in_use', 'in_use', 'disabled', 'disabled', 'available']);
  const names = (st) => tools.apply(list, st).map((e) => e.email[0]).join('');
  assert.equal(names({ sort: 'name', filter: 'all' }), 'abcdef');
  assert.equal(names({ sort: 'name-desc', filter: 'all' }), 'fedcba');
  assert.equal(names({ sort: 'available', filter: 'all' }), 'bfacde');   // aktif dulu, lalu digunakan, lalu nonaktif
  assert.equal(names({ sort: 'in_use', filter: 'all' }), 'acbfde');
  assert.equal(names({ sort: 'disabled', filter: 'all' }), 'debfac');
  assert.equal(names({ sort: 'name', filter: 'in_use' }), 'ac');
  assert.equal(names({ sort: 'name', filter: 'disabled' }), 'de');
});

test('hapus satu email: yang sedang digunakan & nonaktif juga bisa dihapus', async () => {
  state.db = seed();
  let r = mockRes(); await admin.deleteEmail({ params: { id: 'e2' }, user: owner }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.emails.e2, undefined);
  r = mockRes(); await admin.deleteEmail({ params: { id: 'e4' }, user: owner }, r);
  assert.equal(state.db.root.emails.e4, undefined);
});

test('hapus massal: per jenis dan semua; filter tidak valid ditolak', async () => {
  state.db = seed();
  let r = mockRes(); await admin.bulkDeleteEmails({ body: { filter: 'bogus' }, user: owner }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await admin.bulkDeleteEmails({ body: { filter: 'in_use' }, user: owner }, r);
  assert.equal(r.body.data.deleted, 2); assert.deepEqual(Object.keys(state.db.root.emails).sort(), ['e1', 'e4', 'e5', 'e6']);
  r = mockRes(); await admin.bulkDeleteEmails({ body: { filter: 'disabled' }, user: owner }, r);
  assert.equal(r.body.data.deleted, 2); assert.deepEqual(Object.keys(state.db.root.emails).sort(), ['e1', 'e6']);
  r = mockRes(); await admin.bulkDeleteEmails({ body: { filter: 'all' }, user: owner }, r);
  assert.equal(r.body.data.deleted, 2); assert.equal(state.db.root.emails, undefined);
  r = mockRes(); await admin.bulkDeleteEmails({ body: {}, user: owner }, r);   // kosong: tidak error
  assert.equal(r.body.data.deleted, 0);
});
