const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install({});
const imp = require('../server/controllers/impersonateController');
const { impersonationGate } = require('../server/middleware/impersonation');
const { verifyToken } = require('../server/middleware/auth');

const jwt = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
const owner = { uid: 'own-uid-0001', role: 'owner' };
let minted;
const seed = () => {
  minted = [];
  state.auth = {
    createCustomToken: async (uid, claims) => { minted.push({ uid, claims }); return 'ct-' + uid; },
    verifyIdToken: async (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()),
  };
  state.db = new FakeDb({
    users: {
      'own-uid-0001': { role: 'owner', username: 'own', status: 'active' },
      'own-uid-0002': { role: 'owner', username: 'own2', status: 'active' },
      'usr-uid-0001': { role: 'user', username: 'budi', status: 'active', email: 'b@x.id' },
      'usr-uid-0002': { role: 'user', username: 'sus', status: 'suspended' },
    },
  });
};
const start = async (user, uid) => { const res = mockRes(); await imp.start({ user, params: { uid } }, res); return res; };

test('login-sebagai: owner dapat token dengan klaim penanda', async () => {
  seed();
  const r = await start(owner, 'usr-uid-0001');
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.data.customToken, 'ct-usr-uid-0001');
  assert.equal(minted[0].uid, 'usr-uid-0001');
  assert.equal(minted[0].claims.impersonatedBy, 'own-uid-0001');
  assert.equal(minted[0].claims.impersonatedName, 'budi');
  assert.ok(Date.now() - minted[0].claims.impersonatedAt < 5000);
  const logs = Object.values(state.db._get('adminLogs') || {});
  assert.ok(logs.some((l) => l.action === 'impersonate_start' && l.targetUID === 'usr-uid-0001'));
});

test('login-sebagai: ditolak untuk sesama owner, diri sendiri, user suspend, dan non-owner', async () => {
  seed();
  assert.equal((await start(owner, 'own-uid-0002')).statusCode, 403);
  assert.equal((await start(owner, 'own-uid-0001')).statusCode, 400);
  assert.equal((await start(owner, 'usr-uid-0002')).statusCode, 400);
  assert.equal((await start(owner, 'nope-uid-0000')).statusCode, 404);
  assert.equal((await start({ uid: 'mgr', role: 'manager' }, 'usr-uid-0001')).statusCode, 403);
  assert.equal(minted.length, 0);
});

test('kembali: token sesi login-sebagai dituker dengan token owner', async () => {
  seed();
  const tok = jwt({ uid: 'usr-uid-0001', impersonatedBy: 'own-uid-0001', impersonatedAt: 1, impersonatedName: 'budi' });
  const res = mockRes();
  await imp.exit({ headers: { authorization: 'Bearer ' + tok } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.customToken, 'ct-own-uid-0001');
  assert.equal(minted[0].claims, undefined);
  // token biasa (bukan sesi login-sebagai) tidak bisa dipakai untuk "kembali"
  const bad = mockRes();
  await imp.exit({ headers: { authorization: 'Bearer ' + jwt({ uid: 'usr-uid-0001' }) } }, bad);
  assert.equal(bad.statusCode, 400);
  // klaim menunjuk ke akun yang bukan owner
  const fake = mockRes();
  await imp.exit({ headers: { authorization: 'Bearer ' + jwt({ uid: 'usr-uid-0001', impersonatedBy: 'usr-uid-0002' }) } }, fake);
  assert.equal(fake.statusCode, 403);
});

test('gerbang: sesi login-sebagai hanya boleh melihat', () => {
  const t = jwt({ uid: 'u', impersonatedBy: 'o' });
  const run = (method, url, token) => {
    const res = mockRes(); let passed = false;
    impersonationGate({ method, originalUrl: url, headers: token ? { authorization: 'Bearer ' + token } : {} }, res, () => { passed = true; });
    return { res, passed };
  };
  assert.equal(run('GET', '/api/generator/limit', t).passed, true);
  assert.equal(run('POST', '/api/generator/send', t).res.statusCode, 403);
  assert.equal(run('PUT', '/api/auth/profile', t).res.statusCode, 403);
  const noop = run('POST', '/api/auth/device', t);
  assert.equal(noop.passed, false);
  assert.equal(noop.res.statusCode, 200);
  assert.equal(noop.res.body.impersonating, true);
  assert.equal(run('POST', '/api/chat/typing', t).res.statusCode, 200);
  assert.equal(run('POST', '/api/auth/impersonate/exit', t).passed, true);
  assert.equal(run('POST', '/api/generator/send', jwt({ uid: 'u' })).passed, true);
  assert.equal(run('POST', '/api/generator/send').passed, true);
});

test('verifyToken: sesi login-sebagai berakhir setelah 60 menit', async () => {
  seed();
  const call = async (claims) => {
    const res = mockRes(); let ok = false; const req = { headers: { authorization: 'Bearer ' + jwt(claims) } };
    await verifyToken(req, res, () => { ok = true; });
    return { res, ok, req };
  };
  const fresh = await call({ uid: 'usr-uid-0001', impersonatedBy: 'own-uid-0001', impersonatedAt: Date.now() - 5 * 60 * 1000 });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.req.user.impersonatedBy, 'own-uid-0001');
  const old = await call({ uid: 'usr-uid-0001', impersonatedBy: 'own-uid-0001', impersonatedAt: Date.now() - 61 * 60 * 1000 });
  assert.equal(old.ok, false);
  assert.equal(old.res.statusCode, 401);
  assert.equal(old.res.body.code, 'IMPERSONATE_EXPIRED');
});
