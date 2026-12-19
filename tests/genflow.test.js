const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let verifyBehavior = () => ({ status: 200, data: { success: true } });
let verifyCalls = 0;
const state = install({
  axiosGet: async (url) => {
    if (/\/send$/.test(url)) return { status: 200, data: { ok: true } };
    if (/\/verify$/.test(url)) { verifyCalls++; return verifyBehavior(verifyCalls); }
    return { status: 200, data: {} };
  },
});
const api = require('../server/services/apiService');
const gen = require('../server/controllers/generatorController');
const load = require('../server/services/genLoadService');

const axiosErr = (status, code, message) => Object.assign(new Error(message || 'x'), status ? { response: { status, data: { message: 'pesan ' + status } } } : { code });

test('failureKind: pembagian jenis kegagalan', () => {
  assert.equal(api.failureKind(axiosErr(0, 'ECONNREFUSED')), 'transient');
  assert.equal(api.failureKind(axiosErr(503)), 'transient');
  assert.equal(api.failureKind(axiosErr(429)), 'transient');
  assert.equal(api.failureKind(axiosErr(500)), 'server');
  assert.equal(api.failureKind(axiosErr(400)), 'client');
  assert.equal(api.failureKind(axiosErr(0, 'ECONNABORTED', 'timeout of 40000ms exceeded')), 'timeout');
});

test('verifyLink: diulang otomatis hanya untuk kegagalan sebelum diproses (503), lalu berhasil', async () => {
  verifyCalls = 0;
  verifyBehavior = (n) => { if (n < 3) throw axiosErr(503); return { status: 200, data: { success: true } }; };
  const r = await api.verifyLink('a@b.com', 'https://x/y');
  assert.equal(r.success, true); assert.equal(r.attempt, 3); assert.equal(verifyCalls, 3);
});

test('verifyLink: timeout TIDAK diulang (link bisa sudah terpakai) dan ditandai gangguan sistem', async () => {
  verifyCalls = 0;
  verifyBehavior = () => { throw axiosErr(0, 'ECONNABORTED', 'timeout of 40000ms exceeded'); };
  await assert.rejects(() => api.verifyLink('a@b.com', 'https://x/y'), (e) => e.system === true && e.kind === 'timeout');
  assert.equal(verifyCalls, 1);
});

test('verifyLink: 400 dari provider = salah user, tidak diulang, bukan gangguan sistem', async () => {
  verifyCalls = 0;
  verifyBehavior = () => { throw axiosErr(400); };
  await assert.rejects(() => api.verifyLink('a@b.com', 'https://x/y'), (e) => e.system === false && /pesan 400/.test(e.message));
  assert.equal(verifyCalls, 1);
});

const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const seedUsage = (limit = 4) => {
  state.db = new FakeDb({
    users: { u1: { name: 'A', username: 'a', role: 'user', dailyLimit: 5 } },
    usage: { u1: { reqid0001: { status: 'waiting_verification', method: 'custom', email_masked: 'ab***@x.com', createdAt: Date.now() } } },
    limits: { u1: { date: new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10), used: 1 } },
    system: { stats: { totalProcess: 1 } },
  });
};
const verifyReq = () => ({ user: { uid: 'u1', role: 'user' }, body: { email: 'abc@x.com', link: 'https://x/y', requestId: 'reqid0001', method: 'custom' } });

test('submitVerify: gangguan sistem -> limit dikembalikan, status failed_system, tidak dihitung gagal user', async () => {
  seedUsage();
  verifyBehavior = () => { throw axiosErr(503); };
  const r = await call(gen.submitVerify, verifyReq());
  assert.equal(r.statusCode, 502); assert.equal(r.body.refunded, true); assert.match(r.body.message, /dikembalikan/);
  const u = state.db.root.usage.u1.reqid0001;
  assert.equal(u.status, 'failed_system'); assert.equal(u.refunded, true);
});

test('submitVerify: link salah (400) -> tetap failed, limit tidak dikembalikan', async () => {
  seedUsage();
  verifyBehavior = () => { throw axiosErr(400); };
  const r = await call(gen.submitVerify, verifyReq());
  assert.equal(r.statusCode, 502); assert.ok(!r.body.refunded);
  assert.equal(state.db.root.usage.u1.reqid0001.status, 'failed');
  const day = Object.values(state.db.root.statsDaily || {})[0] || {};
  assert.equal(day.fail, 1);
});

test('genLoad: level stok, beban, estimasi, dan EMA waktu kirim', async () => {
  load._reset();
  const emails = {}; for (let i = 0; i < 12; i++) emails['a' + i] = { email: i + '@x.com', status: 'available', authorized: true };
  emails.x1 = { email: 'u@x.com', status: 'available', authorized: false };
  emails.y1 = { email: 'y@x.com', status: 'in_use', authorized: true };
  const now = Date.now();
  state.db = new FakeDb({ emails, pendingRequests: { p1: { t: now }, p2: { t: now }, p3: { t: now }, old: { t: now - 120000 } }, system: { genLoad: { avgSendMs: 6000 } } });
  const s = await load.getStatus(state.db, { force: true });
  assert.equal(s.available, 12); assert.equal(s.inUse, 1); assert.equal(s.pending, 3);
  assert.equal(s.level, 'banyak'); assert.equal(s.load, 'ramai'); assert.equal(s.estSec, Math.round(6 * (1 + 3 / 4)));
  assert.equal(load.levelOf(0), 'habis'); assert.equal(load.levelOf(5), 'sedikit');
  await load.recordSend(state.db, 16000);
  assert.equal(state.db.root.system.genLoad.avgSendMs, Math.round(6000 * 0.8 + 16000 * 0.2));
});
