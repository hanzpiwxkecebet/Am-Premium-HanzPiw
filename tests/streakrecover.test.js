const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install } = require('./helpers');
const state = install({});
const sk = require('../server/services/streakService');
const D = 86400000, t0 = Date.UTC(2026, 5, 10, 5, 0, 0);   // 10 Juni 2026 siang WIB

async function run(db, pair, days) { let r; for (const d of days) { await sk.touch(db, pair, 'A', t0 + d * D); r = await sk.touch(db, pair, 'B', t0 + d * D + 5); } return r; }

test('pulihkan: streak putus 1 hari dipulihkan, memakai jatah, lanjut +1', async () => {
  const db = state.db = new FakeDb({ users: { A: { role: 'user' }, B: { role: 'user' } } });
  let r = await run(db, 'A:B', [0, 1, 2, 3]);          // 4 hari
  assert.equal(r.count, 4);
  // hari 4 terlewat, hari 5 chat -> putus, mulai 1
  r = await run(db, 'A:B', [5]);
  assert.equal(r.count, 1);
  const out = await sk.recover(db, 'A:B', 'A', t0 + 5 * D + 100);
  assert.equal(out.ok, true); assert.equal(out.count, 5);   // 4 lama + 1 hari ini
  assert.equal(out.quota.left, 4);
  r = await run(db, 'A:B', [6]);
  assert.equal(r.count, 6);
  // sudah dipulihkan: tidak bisa dua kali
  assert.equal((await sk.recover(db, 'A:B', 'A', t0 + 6 * D + 100)).ok, false);
});

test('pulihkan: sebelum ada yang chat lagi, streak lama langsung hidup', async () => {
  const db = state.db = new FakeDb({ users: { A: {}, B: {} } });
  await run(db, 'A:B', [0, 1, 2]);
  const now = t0 + 4 * D;                                // hari 3 terlewat
  assert.equal(sk.aliveCount(db.root.dmStreak['A:B'], sk.dayOf(now)), 0);
  const out = await sk.recover(db, 'A:B', 'B', now);
  assert.equal(out.ok, true); assert.equal(out.count, 3);
  const r = await run(db, 'A:B', [4]);
  assert.equal(r.count, 4);
});

test('pulihkan: lewat 3 hari atau streak < 3 tidak bisa; jatah 5x per bulan', async () => {
  let db = state.db = new FakeDb({ users: { A: {}, B: {} } });
  await run(db, 'A:B', [0, 1, 2]);
  assert.equal((await sk.recover(db, 'A:B', 'A', t0 + 8 * D)).ok, false);   // terlalu lama
  db = state.db = new FakeDb({ users: { A: {}, B: {} } });
  await run(db, 'A:B', [0, 1]);
  assert.equal((await sk.recover(db, 'A:B', 'A', t0 + 4 * D)).ok, false);   // streak 2: belum menyala
  // jatah habis
  db = state.db = new FakeDb({ users: { A: { streakRecover: { [sk.monthOf(t0 + 4 * D)]: 5 } }, B: {} } });
  await run(db, 'A:B', [0, 1, 2]);
  const o = await sk.recover(db, 'A:B', 'A', t0 + 4 * D);
  assert.equal(o.ok, false); assert.equal(o.code, 'quota');
  assert.equal(db.root.dmStreak['A:B'].n, 3);                                 // tidak berubah
});

test('papan streak: hanya yang hidup, urut terbesar', async () => {
  sk.resetBoardCache();
  const db = state.db = new FakeDb({ users: { A: { username: 'a' }, B: { username: 'b' }, C: { username: 'c' }, D: { username: 'd' } } });
  await run(db, 'A:B', [0, 1, 2, 3]);
  for (const d of [2, 3]) { await sk.touch(db, 'C:D', 'C', t0 + d * D); await sk.touch(db, 'C:D', 'D', t0 + d * D + 5); }
  const b = await sk.board(db, t0 + 3 * D + 100);
  assert.equal(b.length, 2); assert.equal(b[0].n, 4); assert.equal(b[1].n, 2);
  assert.equal(b[0].users.length, 2);
  sk.resetBoardCache();
});

test('owner ikut event: default tidak masuk papan XP, ikut = masuk, keluar = dihapus', async () => {
  const lv = require('../server/services/levelService');
  const db = state.db = new FakeDb({ users: { O: { role: 'owner', username: 'o' } } });
  lv._resetCache && lv._resetCache();
  await lv.award(db, 'O', 'chat', { role: 'owner' });
  const wk = lv.weekInfo().key;
  assert.equal((db.root.weeklyXp || {})[wk], undefined);                 // belum ikut
  assert.equal(await lv.setEventJoin(db, 'O', true), true);
  await lv.award(db, 'O', 'bonus', { role: 'owner', amount: 40 });
  assert.ok(db.root.weeklyXp[wk].O > 0);                                  // ikut: dihitung
  assert.equal(await lv.isEventJoined(db, 'O'), true);
  await lv.setEventJoin(db, 'O', false);
  assert.equal((((db.root.weeklyXp || {})[wk]) || {}).O, undefined);                // keluar: hilang
  assert.equal(await lv.isEventJoined(db, 'O'), false);
});

test('owner tambah XP ke user lain: masuk XP total & mingguan, batas jumlah', async () => {
  const lv = require('../server/services/levelService');
  const db = state.db = new FakeDb({ users: { U: { role: 'user', username: 'u' } } });
  const r = await lv.addXp(db, 'U', 'user', 5000);
  assert.equal(r.gained, 5000); assert.equal(db.root.userXp.U.xp, 5000);
  assert.equal(db.root.weeklyXp[lv.weekInfo().key].U, 5000);
  await assert.rejects(() => lv.addXp(db, 'U', 'user', 0));
  await assert.rejects(() => lv.addXp(db, 'U', 'user', 2000000));
});

test('owner kurangi XP: total & mingguan turun, level mengikuti, minimal 0', async () => {
  const lv = require('../server/services/levelService');
  const db = state.db = new FakeDb({ users: { U: { role: 'user' } } });
  await lv.addXp(db, 'U', 'user', 5000);
  const lvBefore = db.root.userXp.U.lv;
  const r = await lv.subXp(db, 'U', 'user', 3000);
  assert.equal(r.removed, 3000); assert.equal(db.root.userXp.U.xp, 2000);
  assert.equal(db.root.weeklyXp[lv.weekInfo().key].U, 2000);
  assert.ok(db.root.userXp.U.lv <= lvBefore);
  const r2 = await lv.subXp(db, 'U', 'user', 99999);
  assert.equal(r2.removed, 2000); assert.equal(db.root.userXp.U.xp, 0);
  assert.equal(((db.root.weeklyXp || {})[lv.weekInfo().key] || {}).U, undefined);
  assert.equal((await lv.subXp(db, 'U', 'user', 10)).removed, 0);
});
