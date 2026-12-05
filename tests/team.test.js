const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install({});
const ctrl = require('../server/controllers/teamController');

const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const owner = { user: { uid: 'owner-uid-1', role: 'owner' } };
const seed = () => {
  state.db = new FakeDb({
    users: {
      'admin-uid-01': { name: 'Rina', username: 'rina', role: 'admin', email: 'rina@secret.test' },
      'helper-uid-01': { name: 'Dito', username: 'dito', role: 'moderator' },
      'banned-uid-01': { name: 'Bad', username: 'bad', role: 'admin', status: 'suspended' },
    },
    userThumbs: { 'admin-uid-01': 'data:image/jpeg;base64,AAAA' },
  });
};

test('cleanMembers: buang uid aneh/dobel, potong tugas, maks 20', () => {
  const l = ctrl.cleanMembers([{ uid: 'admin-uid-01', task: '  Helper  ' }, { uid: 'admin-uid-01', task: 'dobel' }, { uid: '../x', task: 'a' }, { uid: 'helper-uid-01', task: 'x'.repeat(100) }, null]);
  assert.equal(l.length, 2); assert.equal(l[0].task, 'Helper'); assert.equal(l[1].task.length, 40);
  assert.equal(ctrl.cleanMembers(Array.from({ length: 30 }, (_, i) => ({ uid: 'user-uid-' + String(i).padStart(3, '0'), task: '' }))).length, 20);
  assert.deepEqual(ctrl.cleanMembers('bukan array'), []);
});
test('adminPut: menyimpan daftar; akun yang tidak ada ditolak', async () => {
  seed();
  const bad = await call(ctrl.adminPut, { ...owner, body: { members: [{ uid: 'ghost-uid-01', task: 'x' }] } });
  assert.equal(bad.statusCode, 400);
  const ok = await call(ctrl.adminPut, { ...owner, body: { members: [{ uid: 'admin-uid-01', task: 'Helper' }, { uid: 'helper-uid-01', task: 'Tambah Email Sistem' }] } });
  assert.equal(ok.statusCode, 200);
  assert.equal(state.db.root.system.team.length, 2);
  const g = await call(ctrl.adminGet, owner);
  assert.equal(g.body.data.members[1].task, 'Tambah Email Sistem');
});
test('getTeam: nama, role, tugas, foto; tanpa uid/email; akun suspended disembunyikan', async () => {
  seed();
  state.db.root.system = { team: [{ uid: 'admin-uid-01', task: 'Helper' }, { uid: 'banned-uid-01', task: 'x' }, { uid: 'helper-uid-01', task: 'Tambah Email Sistem' }, { uid: 'hilang-uid-01', task: 'y' }] };
  const r = await call(ctrl.getTeam, { user: { uid: 'u1', role: 'user' } });
  const d = r.body.data;
  assert.equal(d.length, 2);
  assert.deepEqual(d.map((x) => x.name), ['Rina', 'Dito']);
  assert.equal(d[0].role, 'admin'); assert.equal(d[0].task, 'Helper'); assert.match(d[0].photo, /^data:image\//); assert.equal(d[1].photo, '');
  assert.ok(!JSON.stringify(d).includes('rina@secret.test') && !JSON.stringify(d).includes('admin-uid-01'));
});
