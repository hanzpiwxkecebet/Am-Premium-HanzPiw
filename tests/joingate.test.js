const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install({});
const jg = require('../server/services/joinGateService');

const G1 = 'https://chat.whatsapp.com/ABCdef123456';
const G2 = 'https://chat.whatsapp.com/ZZZyyy987654';
const C1 = 'https://whatsapp.com/channel/0029VaXYZ';
let botResp; let otpResp; let otpSent; let poolNums = [];
const orig = { c: jg.svc.checkViaBot, o: jg.svc.sendOtpMessage };
const seed = (items, users) => {
  state.db = new FakeDb({ system: { joinGate: { items } }, users: users || {} });
  poolNums = []; botResp = { ok: true, results: {}, resolved: {} }; otpResp = { ok: true }; otpSent = [];
  jg.svc.checkViaBot = async () => botResp;
  jg.svc.joinNumbers = async () => poolNums;
  jg.svc.sendOtpMessage = async (to, code) => { otpSent.push({ to, code }); return otpResp; };
};
const items3 = () => jg.cleanItems([
  { name: 'Grup A', link: G1, type: 'group', required: true },
  { name: 'Grup B', link: G2, type: 'group', required: true },
  { name: 'Channel', link: C1, type: 'channel', required: true },
], []);

test('cleanItems: validasi link, maks 10, channel selalu opsional', () => {
  const r = items3();
  assert.equal(r.length, 3);
  assert.equal(r[2].required, false);
  assert.equal(r[2].type, 'channel');
  assert.throws(() => jg.cleanItems([{ name: 'x', link: 'https://evil.com/a', type: 'group' }], []));
  const many = Array.from({ length: 11 }, (_, i) => ({ name: 'g' + i, link: 'https://chat.whatsapp.com/CODE' + String(i).padStart(8, 'a'), type: 'group', required: true }));
  assert.equal(jg.cleanItems(many, []).length, 10, 'dipotong maks 10');
  assert.equal(jg.cleanItems(many.slice(0, 10), []).length, 10);
});

test('evaluate: tanpa item = nonaktif; owner bebas; tanpa nomor = phase phone', async () => {
  seed([]);
  assert.equal((await jg.evaluate(state.db, 'u1', {})).enabled, false);
  seed(items3());
  assert.equal((await jg.evaluate(state.db, 'o', { role: 'owner' })).ok, true);
  const r = await jg.evaluate(state.db, 'u1', { role: 'user' });
  assert.equal(r.ok, false); assert.equal(r.phase, 'phone');
});

test('evaluate: grup wajib belum join = terkunci; grup tak terbaca = terkunci (error); channel opsional', async () => {
  const its = items3(); seed(its, { u1: {} });
  const user = { role: 'user', joinPhone: '6281234567890' };
  botResp = { ok: true, results: { [its[0].id]: true, [its[1].id]: false, [its[2].id]: false }, resolved: {} };
  let r = await jg.evaluate(state.db, 'u1', user, { force: true });
  assert.equal(r.ok, false);
  assert.equal(r.items[2].member, null);
  botResp = { ok: true, results: { [its[0].id]: true, [its[1].id]: null }, resolved: {} };
  r = await jg.evaluate(state.db, 'u1', user, { force: true });
  assert.equal(r.ok, false, 'grup wajib tak terbaca tidak boleh meloloskan');
  assert.match(r.error, /membaca grup/);
  assert.equal(r.items[1].member, null);
});

test('evaluate: bot mati = terkunci dengan error', async () => {
  const its = items3(); seed(its, { u1: {} });
  botResp = { ok: false, error: 'Bot tidak bisa dihubungi' };
  const r = await jg.evaluate(state.db, 'u1', { role: 'user', joinPhone: '6281234567890' }, { force: true });
  assert.equal(r.ok, false); assert.ok(r.error);
});

test('klaim terbalik: kode, bot klaim, nomor unik, batas ganti 30 hari', async () => {
  seed(items3(), { u1: {}, u2: {} });
  let r = await jg.startClaim(state.db, 'u1', {});
  assert.equal(r.status, 503, 'nomor bot belum diatur');
  await jg.writeBotNumber(state.db, '0812-1111-2222');
  r = await jg.startClaim(state.db, 'u1', {});
  assert.equal(r.status, 200); assert.match(r.data.code, jg.CODE_RE);
  assert.match(r.data.link, /wa\.me\/62812111122\d*\?text=HANZLUVNALT-/);
  const code = r.data.code;
  assert.equal((await jg.startClaim(state.db, 'u1', {})).data.code, code, 'kode dipakai ulang');
  assert.equal((await jg.claimByBot(state.db, 'HANZ-XXXXX', '6281234567890')).message, 'Kode salah');
  assert.equal((await jg.claimByBot(state.db, code, 'abc')).status, 400);
  r = await jg.claimByBot(state.db, code.toLowerCase(), '+62 812-3456-7890');
  assert.equal(r.status, 200);
  const u1 = (await state.db.ref('users/u1').once('value')).val();
  assert.equal(u1.joinPhone, '6281234567890');
  assert.equal((await jg.claimByBot(state.db, code, '6281234567890')).status, 200, 'kirim ulang kode yang sama boleh');
  await jg.finishClaim(state.db, 'u1', code);
  assert.equal((await jg.claimByBot(state.db, code, '6281234567890')).message, 'Kode salah', 'kode hangus setelah selesai');
  // akun lain tidak boleh klaim nomor sama
  await jg.startClaim(state.db, 'u2', {});
  const c2 = (await state.db.ref('joinClaimUid/u2').once('value')).val();
  r = await jg.claimByBot(state.db, c2, '6281234567890');
  assert.equal(r.status, 409);
  // ganti nomor < 30 hari ditolak
  r = await jg.startClaim(state.db, 'u1', u1);
  assert.equal(r.status, 429); assert.match(r.message, /hari/);
});

test('klaim: nomor luar negeri didukung & format kode HANZLUVNALT-XXXXX', async () => {
  seed(items3(), { u9: {} });
  await jg.writeBotNumber(state.db, '628121111222');
  const c = (await jg.startClaim(state.db, 'u9', {})).data.code;
  assert.match(c, /^HANZLUVNALT-[A-Z0-9]{5}$/);
  assert.equal((await jg.claimByBot(state.db, c, '60123456789')).status, 200);
  assert.equal((await state.db.ref('users/u9').once('value')).val().joinPhone, '60123456789');
});

test('klaim: kode kedaluwarsa; simpan item tidak menghapus nomor bot', async () => {
  seed(items3(), { u1: {} });
  await jg.writeBotNumber(state.db, '628121111222');
  const c = (await jg.startClaim(state.db, 'u1', {})).data.code;
  await state.db.ref(`joinClaim/${c}/exp`).set(Date.now() - 1);
  assert.equal((await jg.claimByBot(state.db, c, '6281234567890')).message, 'Kode kedaluwarsa');
  await jg.writeItems(state.db, items3());
  assert.equal(await jg.readBotNumber(state.db), '628121111222');
});

test('requireJoin: 403 JOIN_REQUIRED bila belum, lolos bila owner / sudah join', async () => {
  const its = items3(); seed(its, { u1: { joinPhone: '6281234567890' } });
  botResp = { ok: true, results: { [its[0].id]: false, [its[1].id]: true }, resolved: {} };
  let res = mockRes(); let nexted = false;
  await jg.requireJoin({ user: { uid: 'u1', role: 'user' } }, res, () => { nexted = true; });
  assert.equal(nexted, false); assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'JOIN_REQUIRED');
  nexted = false;
  await jg.requireJoin({ user: { uid: 'x', role: 'owner' } }, mockRes(), () => { nexted = true; });
  assert.equal(nexted, true);
  botResp = { ok: true, results: { [its[0].id]: true, [its[1].id]: true }, resolved: {} };
  nexted = false;
  await jg.requireJoin({ user: { uid: 'u1', role: 'user' } }, mockRes(), () => { nexted = true; });
  assert.equal(nexted, true);
  // bot mati => fail-closed
  seed(its, { u1: { joinPhone: '6281234567890' } }); botResp = { ok: false, error: 'mati' };
  res = mockRes(); nexted = false;
  await jg.requireJoin({ user: { uid: 'u1', role: 'user' } }, res, () => { nexted = true; });
  assert.equal(nexted, false); assert.equal(res.statusCode, 403);
});

test('nonaktif: evaluate & requireJoin tidak mengunci walau ada grup wajib', async () => {
  const its = items3(); seed(its, { u1: {} });
  await jg.writeEnabled(state.db, false);
  assert.equal(await jg.readEnabled(state.db), false);
  const r = await jg.evaluate(state.db, 'u1', { role: 'user' });
  assert.equal(r.enabled, false); assert.equal(r.ok, true);
  let nexted = false;
  await jg.requireJoin({ user: { uid: 'u1', role: 'user' } }, mockRes(), () => { nexted = true; });
  assert.equal(nexted, true);
  await jg.writeEnabled(state.db, true);
  assert.equal((await jg.evaluate(state.db, 'u1', { role: 'user' })).ok, false);
  await jg.writeItems(state.db, its);
  assert.equal(await jg.readEnabled(state.db), true, 'simpan item tidak mengubah status');
});

test('kolam nomor: kode diterima di salah satu nomor aktif (acak), cadangan ke nomor owner', async () => {
  seed(items3(), { u1: {} });
  await jg.writeBotNumber(state.db, '628121111222');
  poolNums = ['6281000000001', '6281000000002', '6281000000003'];
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    await state.db.ref('users/u1').update({ joinPhone: null, joinPhoneAt: null });
    const r = await jg.startClaim(state.db, 'u1', {});
    assert.equal(r.status, 200); seen.add(r.data.botNumber);
  }
  assert.ok(seen.size >= 2, 'nomor diacak');
  for (const n of seen) assert.ok(poolNums.includes(n), 'hanya nomor kolam');
  poolNums = [];
  assert.equal((await jg.startClaim(state.db, 'u1', {})).data.botNumber, '628121111222');
});

test('owner: cari & reset nomor terverifikasi', async () => {
  const ctl = require('../server/controllers/joinGateController');
  seed(items3(), { u1: { name: 'Budi', email: 'budi@x.com', joinPhone: '6281234567890', joinPhoneAt: 1 }, u2: { name: 'Sari', email: 's@x.com' } });
  await state.db.ref('joinPhones/6281234567890').set('u1');
  const call = async (fn, req) => { const res = mockRes(); await fn(Object.assign({ user: { uid: 'o', role: 'owner' }, query: {}, body: {} }, req), res); return res; };
  let r = await call(ctl.adminPhones, { query: { q: '12345' } });
  assert.equal(r.body.data.list.length, 1); assert.equal(r.body.data.list[0].uid, 'u1');
  r = await call(ctl.adminPhones, { query: { q: 'budi' } });
  assert.equal(r.body.data.list.length, 1);
  r = await call(ctl.adminPhones, { query: { q: 'zzz' } });
  assert.equal(r.body.data.list.length, 0);
  r = await call(ctl.adminResetPhone, { body: { uid: 'u1', phone: '6281234567890' } });
  assert.equal(r.body.success, true);
  assert.equal((await state.db.ref('joinPhones/6281234567890').once('value')).val(), null);
  const u1 = (await state.db.ref('users/u1').once('value')).val();
  assert.ok(!u1.joinPhone);
  // nomor bisa dipakai akun lain setelah reset
  await jg.writeBotNumber(state.db, '628121111222');
  const c = (await jg.startClaim(state.db, 'u2', {})).data.code;
  assert.equal((await jg.claimByBot(state.db, c, '6281234567890')).status, 200);
});

test('tiktok: cleanItems menerima link TikTok (opsional) dan menolak link lain', () => {
  const r = jg.cleanItems([{ name: 'TT', type: 'tiktok', link: 'https://www.tiktok.com/@hanz', required: true }]);
  assert.equal(r[0].type, 'tiktok'); assert.equal(r[0].required, false);
  assert.throws(() => jg.cleanItems([{ type: 'tiktok', link: 'https://evil.com/tiktok.com/x' }]));
});

test('resetAll menghapus nomor, klaim, dan data user', async () => {
  const db = new FakeDb({ joinPhones: { '6281': 'u1', '6282': 'u2' }, joinClaimUid: { u1: 'HANZ-AAAAA' }, joinClaim: { 'HANZ-AAAAA': { uid: 'u1' } }, users: { u1: { joinPhone: '6281', joinPhoneAt: 1, joinCheck: { ok: true } }, u2: { joinPhone: '6282' } } });
  const r = await jg.resetAll(db);
  assert.equal(r.phones, 2);
  assert.equal((await db.ref('joinPhones').once('value')).val(), null);
  const u1 = (await db.ref('users/u1').once('value')).val() || {};
  assert.equal(u1.joinPhone, undefined); assert.equal(u1.joinCheck, undefined);
  assert.equal((await db.ref('joinClaim').once('value')).val(), null);
});

test('joinLog: logClaim menyimpan terbaru dulu, maksimal 8, dan dihapus resetAll', async () => {
  const db = new FakeDb({});
  for (let i = 0; i < 10; i++) await jg.logClaim(db, 'u1', i % 2 ? 'err' : 'ok', 'pesan ' + i);
  const log = await jg.readLog(db, 'u1');
  assert.equal(log.length, 8); assert.equal(log[0].m, 'pesan 9');
  await jg.logClaim(db, null, 'ok', 'abaikan');
  await jg.resetAll(db);
  assert.deepEqual(await jg.readLog(db, 'u1'), []);
});

test('penalti keluar grup: -2 per grup, pulih saat join lagi, pelanggaran jika terlalu sering', async () => {
  const pen = require('../server/services/joinPenaltyService');
  const { effLimit } = require('../server/services/limitService');
  const its = items3(); seed(its, { u1: {} });
  const req = its.filter((i) => i.required && i.type === 'group');
  const allOk = Object.fromEntries(its.map((i) => [i.id, true]));
  const db = state.db;
  let user = { joinPhone: '6281', role: 'user' };
  // lolos pertama kali -> terverifikasi
  await pen.apply(db, 'u1', user, its, allOk, true);
  user = (await db.ref('users/u1').once('value')).val();
  assert.ok(user.joinVerifiedAt);
  // keluar dari 1 grup -> kurang 2
  const out1 = { ...allOk, [req[0].id]: false };
  let r = await pen.apply(db, 'u1', user, its, out1, false);
  assert.equal(r.cut, 2);
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 18);
  // keluar dari 2 grup -> kurang 4
  const out2 = { ...allOk, [req[0].id]: false, [req[1].id]: false };
  r = await pen.apply(db, 'u1', user, its, out2, false);
  assert.equal(r.cut, 4);
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 16);
  // join lagi -> pulih
  r = await pen.apply(db, 'u1', user, its, allOk, true);
  assert.equal(r.cut, 0);
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 20);
  // keluar lagi (leave ke-3 dalam 24 jam) -> pelanggaran, limit 1, join lagi tidak menambah
  r = await pen.apply(db, 'u1', user, its, out1, false);
  assert.ok(r.violationUntil > Date.now());
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 1);
  r = await pen.apply(db, 'u1', user, its, allOk, true);
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 1);
  assert.equal(effLimit({ joinPen: { cut: 30 } }, 5), 1, 'minimal 1');
  assert.equal(effLimit({ joinPen: { cut: 30 } }, 0), 0);
  // owner membuka -> normal kembali
  await pen.clearViolation(db, 'u1');
  user = (await db.ref('users/u1').once('value')).val();
  assert.equal(effLimit(user, 20), 20);
});

test('link donasi: hanya https, boleh kosong', async () => {
  const db = new FakeDb({});
  assert.equal(await jg.writeDonate(db, 'https://saweria.co/hanz'), 'https://saweria.co/hanz');
  assert.equal(await jg.readDonate(db), 'https://saweria.co/hanz');
  await assert.rejects(jg.writeDonate(db, 'http://x.com'));
  await assert.rejects(jg.writeDonate(db, 'javascript:alert(1)'));
  await jg.writeDonate(db, '');
  assert.equal(await jg.readDonate(db), '');
});

test('kode lama (HANZ-XXXXX, JOIN-XXXXXX) masih diterima, format asal ditolak', async () => {
  const ok = ['HANZ-AAAAA', 'JOIN-AAAAAA', 'HANZ-VERIF-AAAAA', 'HANZNECA-AAAAA', 'HANZLUVNALT-AAAAA'];
  for (const c of ok) await state.db.ref(`joinClaim/${c}`).set({ uid: 'u1', exp: 1 }); // kedaluwarsa = format lolos
  for (const c of ok) assert.equal((await jg.claimByBot(state.db, c, '6281234567890')).message, 'Kode kedaluwarsa', c);
  for (const c of ['HANZNECA-AAAA', 'HANZ-NECA-AAAAA', 'NECA-AAAAA', 'HANZVERIF-AAAAA']) assert.equal((await jg.claimByBot(state.db, c, '6281234567890')).message, 'Kode salah', c);
});
