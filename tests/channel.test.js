const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');
const state = install();
const svc = require('../server/services/channelService');
const T0 = Date.parse('2027-03-01T05:00:00Z');   // 12.00 WIB
const D = 864e5;

const fresh = () => { state.db = new FakeDb({ users: { u1: { role: 'user', name: 'Ani' }, u2: { role: 'user', name: 'Budi' } } }); return state.db; };

test('kode saluran: owner membuat kode, user klaim sekali per kode, hadiah masuk', async () => {
  const db = fresh();
  assert.equal((await svc.status(db, 'u1', T0)).active, false);
  await assert.rejects(() => svc.claim(db, 'u1', 'user', 'AM-XXXXX', T0), /Belum ada kode aktif/);
  const a = await svc.adminPut(db, { code: ' am-7k2q ', coins: 40, xp: 8, hours: 6 }, T0);
  assert.equal(a.code, 'AM-7K2Q'); assert.equal(a.active, true); assert.equal(a.until, T0 + 6 * 3600e3);
  let st = await svc.status(db, 'u1', T0 + 1000);
  assert.equal(st.active, true); assert.equal(st.claimed, false); assert.equal(st.coins, 40); assert.ok(!JSON.stringify(st).includes('7K2Q'), 'kode tidak boleh bocor ke user');
  await assert.rejects(() => svc.claim(db, 'u1', 'user', 'salah', T0 + 2000), /Kode salah/);
  await assert.rejects(() => svc.claim(db, 'u1', 'user', '', T0 + 2000), /Kode salah/);
  const r = await svc.claim(db, 'u1', 'user', 'am 7k2q', T0 + 3000);   // huruf besar/kecil, spasi, tanda hubung diabaikan
  assert.equal(r.coins, 40); assert.equal(r.streak, 1); assert.equal(r.badge, true);
  const gstats = (await db.ref('gameStats/u1').once('value')).val();
  assert.equal(gstats.coins, 40);
  await assert.rejects(() => svc.claim(db, 'u1', 'user', 'AM-7K2Q', T0 + 4000), /sudah diklaim/);
  st = await svc.status(db, 'u1', T0 + 5000); assert.equal(st.claimed, true); assert.equal(st.badge, true); assert.equal(st.total, 1);
  const r2 = await svc.claim(db, 'u2', 'user', 'AM-7K2Q', T0 + 6000); assert.equal(r2.coins, 40);   // akun lain tetap bisa
  assert.equal((await svc.adminGet(db, T0 + 7000)).claims, 2);
});

test('kode saluran: kedaluwarsa, streak harian beruntun, lencana', async () => {
  const db = fresh();
  await svc.adminPut(db, { code: 'HARI1', coins: 10, xp: 0, hours: 2 }, T0);
  await assert.rejects(() => svc.claim(db, 'u1', 'user', 'HARI1', T0 + 3 * 3600e3), /Belum ada kode aktif/);   // lewat 2 jam
  let r = await svc.claim(db, 'u1', 'user', 'HARI1', T0 + 3600e3); assert.equal(r.streak, 1); assert.equal(r.coins, 10);
  await svc.adminPut(db, { code: 'HARI2', coins: 10, xp: 0, hours: 24 }, T0 + D);
  r = await svc.claim(db, 'u1', 'user', 'HARI2', T0 + D + 3600e3); assert.equal(r.streak, 2); assert.equal(r.coins, 15);   // +5 bonus streak
  await svc.adminPut(db, { code: 'HARI3', coins: 10, xp: 0, hours: 24 }, T0 + 2 * D);
  r = await svc.claim(db, 'u1', 'user', 'HARI3', T0 + 2 * D + 3600e3); assert.equal(r.streak, 3); assert.equal(r.coins, 20);
  // kode kedua di hari yang sama: tanpa bonus streak tambahan
  await svc.adminPut(db, { code: 'HARI3B', coins: 10, xp: 0, hours: 24 }, T0 + 2 * D + 7200e3);
  r = await svc.claim(db, 'u1', 'user', 'HARI3B', T0 + 2 * D + 8000e3); assert.equal(r.streak, 3); assert.equal(r.coins, 10);
  // bolos sehari -> streak mulai lagi; lencana mati setelah 7 hari tanpa klaim
  await svc.adminPut(db, { code: 'HARI5', coins: 10, xp: 0, hours: 24 }, T0 + 4 * D);
  r = await svc.claim(db, 'u1', 'user', 'HARI5', T0 + 4 * D + 3600e3); assert.equal(r.streak, 1); assert.equal(r.coins, 10);
  assert.equal((await svc.status(db, 'u1', T0 + 4 * D + 5e6)).streak, 1);
  assert.equal((await svc.status(db, 'u1', T0 + 6 * D)).streak, 0);
  assert.equal((await svc.status(db, 'u1', T0 + 11 * D)).badge, true);
  assert.equal((await svc.status(db, 'u1', T0 + 13 * D)).badge, false);
});

test('kode saluran: validasi pengaturan, kode otomatis, nonaktifkan', async () => {
  const db = fresh();
  for (const bad of [{ code: 'AB' }, { code: 'X'.repeat(30) }, { coins: -1 }, { coins: 501 }, { xp: 101 }, { hours: 0 }, { hours: 73 }]) {
    await assert.rejects(() => svc.adminPut(db, Object.assign({ code: 'ABCDEF' }, bad), T0), (e) => e.status === 400, JSON.stringify(bad));
  }
  const g = await svc.adminPut(db, { generate: true }, T0);
  assert.match(g.code, /^AM-[A-HJ-NP-Z2-9]{5}$/); assert.equal(g.coins, 50); assert.equal(g.xp, 10);
  await svc.claim(db, 'u1', 'user', g.code, T0 + 1000);
  const c = await svc.adminPut(db, { clear: true }, T0 + 2000); assert.equal(c.active, false);
  await assert.rejects(() => svc.claim(db, 'u2', 'user', g.code, T0 + 3000), /Belum ada kode aktif/);
});

test('kode saluran: route hanya untuk owner/Tangan Kanan, klaim dibatasi laju', () => {
  const fs = require('fs'), path = require('path');
  const adm = fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8');
  assert.match(adm, /'\/channel-code', verifyToken, requireMinRole\('righthand'\)/g);
  const ch = fs.readFileSync(path.join(__dirname, '../server/routes/channel.js'), 'utf8');
  assert.match(ch, /verifyToken, claimLimit, c\.claim/);
});
