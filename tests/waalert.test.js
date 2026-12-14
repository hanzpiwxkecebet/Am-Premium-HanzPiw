const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let botStatus = 200;
const state = install({ axiosPost: async () => ({ status: botStatus, data: botStatus === 200 ? { ok: true } : { message: 'mati' } }) });
const wa = require('../server/services/waAlertService');
const ctrl = require('../server/controllers/waAlertController');

const emails = (n, extra = {}) => { const o = {}; for (let i = 0; i < n; i++) o['e' + i] = { email: `a${i}@x.com`, status: 'available', authorized: true }; return Object.assign(o, extra); };
const seed = (n, waSettings, st) => {
  process.env.WA_NOTIFY_URL = 'https://bot.example/notify'; process.env.WA_NOTIFY_KEY = 'kunci-rahasia';
  state.db = new FakeDb({ emails: emails(n), system: { waAlert: waSettings === null ? undefined : Object.assign({ enabled: true, numbers: ['6281234567890'], threshold: 10, reminderMin: 180, notifyRecovery: true }, waSettings), waAlertState: st } });
  state.axiosCalls.length = 0; botStatus = 200; wa._reset();
};
const sent = () => state.axiosCalls.filter((c) => c.url === 'https://bot.example/notify');

test('normalizeNumber: format Indonesia', () => {
  assert.equal(wa.normalizeNumber('0812-3456-7890'), '6281234567890');
  assert.equal(wa.normalizeNumber('+62 812 3456 7890'), '6281234567890');
  assert.equal(wa.normalizeNumber('81234567890'), '6281234567890');
  assert.equal(wa.normalizeNumber('12345'), null);
  assert.equal(wa.normalizeNumber('abc'), null);
});

test('clean: batas nilai, nomor unik maks 5, nomor salah dibuang', () => {
  const c = wa.clean({ enabled: true, numbers: '0812345678901\n+62812345678901, 08111111111, 0822222222222, 0833333333333, 0844444444444, 0855555555555, xx', threshold: 99999, reminderMin: 1 }, {});
  assert.equal(c.numbers.length, 5);
  assert.equal(new Set(c.numbers).size, 5);
  assert.equal(c.threshold, 1000);
  assert.equal(c.reminderMin, 15);
});

test('stok menipis: kirim sekali ke tiap nomor, lalu tidak mengulang sebelum interval', async () => {
  seed(3, { numbers: ['6281234567890', '6289876543210'] });
  const r = await wa.check();
  assert.equal(r.sent, true); assert.equal(sent().length, 2);
  assert.equal(sent()[0].opts.headers['x-api-key'], 'kunci-rahasia');
  assert.match(sent()[0].body.message, /menipis/); assert.equal(sent()[0].body.to, '6281234567890');
  assert.equal((await wa.check()).sent, false); assert.equal(sent().length, 2, 'tidak diulang');
});

test('stok menipis: diulang setelah interval pengingat', async () => {
  seed(3, {}, { low: true, lastSent: Date.now() - 4 * 3600 * 1000, n: 3 });
  assert.equal((await wa.check()).sent, true);
  seed(3, {}, { low: true, lastSent: Date.now() - 60 * 1000, n: 3 });
  assert.equal((await wa.check()).sent, false);
});

test('stok pulih: kabar sekali, dan bisa dimatikan', async () => {
  seed(25, {}, { low: true, lastSent: Date.now() - 1000, n: 3 });
  const r = await wa.check(); assert.equal(r.sent, true); assert.match(sent()[0].body.message, /pulih/);
  assert.equal(state.db.root.system.waAlertState.low, false);
  seed(25, { notifyRecovery: false }, { low: true, lastSent: Date.now() - 1000, n: 3 });
  assert.equal((await wa.check()).sent, false); assert.equal(sent().length, 0);
  assert.equal(state.db.root.system.waAlertState.low, false);
});

test('stok aman atau fitur mati/env kosong: tidak mengirim apa-apa', async () => {
  seed(50); await wa.check(); assert.equal(sent().length, 0);
  seed(3, { enabled: false }); await wa.check(); assert.equal(sent().length, 0);
  seed(3, { numbers: [] }); await wa.check(); assert.equal(sent().length, 0);
  seed(3); delete process.env.WA_NOTIFY_KEY; await wa.check(); assert.equal(sent().length, 0);
});

test('bot mati: tidak melempar error, dicatat, dan ditahan sementara (backoff)', async () => {
  seed(3); botStatus = 502;
  const r = await wa.check();
  assert.equal(r.sent, false);
  const stt = state.db.root.system.waAlertStatus; assert.equal(stt.ok, false); assert.match(stt.error, /502/);
  assert.ok(state.db.root.system.waAlertState.failTs);
  const n = sent().length; await wa.check(); assert.equal(sent().length, n, 'backoff: tidak menghajar bot yang mati');
  botStatus = 200; assert.equal((await wa.check({ force: true })).sent, true, 'tes manual/force tetap mencoba');
});

test('auto: dibatasi frekuensinya', async () => {
  seed(3, {}, { low: false });
  assert.notEqual((await wa.check({ auto: true })).skipped, 'throttle');
  assert.equal((await wa.check({ auto: true })).skipped, 'throttle');
});

test('controller: simpan pengaturan, tolak nomor salah, tolak aktif tanpa nomor, tes kirim', async () => {
  seed(3, null);
  const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };
  const owner = { uid: 'o', role: 'owner' };
  assert.equal((await call(ctrl.adminPut, { user: owner, body: { enabled: true, numbers: '' } })).statusCode, 400);
  assert.equal((await call(ctrl.adminPut, { user: owner, body: { enabled: true, numbers: '123' } })).statusCode, 400);
  const ok = await call(ctrl.adminPut, { user: owner, body: { enabled: true, numbers: '08123456789012', threshold: 7 } });
  assert.equal(ok.statusCode, 200); assert.equal(state.db.root.system.waAlert.threshold, 7);
  const g = await call(ctrl.adminGet, { user: owner });
  assert.equal(g.body.data.configured, true); assert.equal(g.body.data.available, 3);
  const t = await call(ctrl.adminTest, { user: owner, body: {} });
  assert.equal(t.statusCode, 200); assert.match(sent().pop().body.message, /Tes/);
  botStatus = 500;
  assert.equal((await call(ctrl.adminTest, { user: owner, body: {} })).statusCode, 502);
});

test('peringatan bertahap: turun melewati level 10, 5, habis tetap dikabari tanpa menunggu pengingat', async () => {
  assert.deepEqual(wa.levelsOf(15), [15, 10, 5, 1]);
  assert.deepEqual(wa.levelsOf(8), [8, 5, 1]);
  seed(14, { threshold: 15 }, { low: true, lvl: 1, lastSent: Date.now() - 60000, n: 14 });
  assert.equal((await wa.check({ count: 14 })).sent, false, 'level sama, belum waktunya');
  const r1 = await wa.check({ count: 9 }); assert.equal(r1.sent, true);
  seed(9, { threshold: 15 }, { low: true, lvl: 2, lastSent: Date.now() - 60000, n: 9 });
  const r2 = await wa.check({ count: 4 }); assert.equal(r2.sent, true); assert.match(sent()[0].body.message, /hampir habis/);
  seed(4, { threshold: 15 }, { low: true, lvl: 3, lastSent: Date.now() - 60000, n: 4 });
  const r3 = await wa.check({ count: 0 }); assert.equal(r3.sent, true); assert.match(sent()[0].body.message, /HABIS/);
});

test('stok naik tapi masih menipis lalu turun lagi: dikabari lagi', async () => {
  seed(12, { threshold: 15 }, { low: true, lvl: 3, lastSent: Date.now() - 60000, n: 4 });
  assert.equal((await wa.check({ count: 12 })).sent, false);
  await new Promise((r) => setTimeout(r, 10));
  wa._reset();
  assert.equal((await wa.check({ count: 9 })).sent, true);
});

test('request lagu: dikirim ke nomor peringatan dengan judul & pengirim, teks dibersihkan', async () => {
  const x = require('../server/controllers/songExtrasController');
  seed(30, {}, undefined);
  state.db = new FakeDb({ users: { u1: { username: 'hanz' } }, emails: emails(30), system: { waAlert: { enabled: false, numbers: ['6281234567890'] } } });
  let r = mockRes();
  await x.requestSong({ user: { uid: 'u1' }, body: { title: ' *Lathi* https://x.com/a ', artist: 'Weird Genius' } }, r);
  assert.equal(r.body.success, true); assert.equal(r.body.data.sent, true);
  const m = sent()[0].body.message;
  assert.match(m, /Request Lagu/); assert.match(m, /Judul: \*Lathi\*/); assert.match(m, /Artis: Weird Genius/); assert.match(m, /Dari: hanz/);
  assert.doesNotMatch(m, /https/);
  r = mockRes(); await x.requestSong({ user: { uid: 'u1' }, body: { title: ' ' } }, r);
  assert.equal(r.statusCode, 400);
});
