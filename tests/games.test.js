const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install } = require('./helpers');
const state = install({});
const gs = require('../server/services/gamesService');
const G2048 = require('../public/assets/js/games/g-2048.js');
const Snake = require('../public/assets/js/games/g-snake.js');
const WS = require('../public/assets/js/games/g-watersort.js');
const BB = require('../public/assets/js/games/g-blockblast.js');
const T0 = Date.UTC(2026, 5, 10, 5, 0, 0);
const seq = (arr) => { let i = 0; return () => arr[i++ % arr.length]; };

test('2048: geser & gabung', () => {
  assert.deepEqual(G2048.slideRow([2, 2, 2, 2]).row, [4, 4, 0, 0]);
  assert.deepEqual(G2048.slideRow([2, 2, 4, 0]).row, [4, 4, 0, 0]);
  assert.equal(G2048.slideRow([2, 2, 2, 0]).score, 4);
  const b = [[2, 0, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const r = G2048.move(b, 2);
  assert.deepEqual(r.board[0], [0, 0, 0, 4]); assert.equal(r.moved, true);
  assert.equal(G2048.move(r.board, 2).moved, false);
  const full = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
  assert.equal(G2048.canMove(full), false);
});

test('Snake: gerak, makan, tabrak', () => {
  const s = Snake.newState(() => 0);
  const f = [s.snake[0][0] + 1, s.snake[0][1]]; s.food = f;
  Snake.step(s, () => 0);
  assert.equal(s.score, 1); assert.equal(s.snake.length, 4);
  Snake.turn(s, 3); assert.equal(s.next, 1);   // tidak boleh putar balik
  const w = Snake.newState(() => 0); w.snake = [[Snake.COLS - 1, 0], [Snake.COLS - 2, 0]]; w.dir = w.next = 1;
  Snake.step(w, () => 0); assert.equal(w.dead, true);
});

test('Water Sort: generator bisa diselesaikan & aturan tuang', () => {
  for (const lv of [1, 3, 6, 12]) {
    const t = WS.gen(lv, Math.random);
    assert.equal(t.length, WS.colorsFor(lv) + 2);
    const sol = WS.solve(t, 60000); assert.ok(sol, 'level ' + lv);
    let cur = t; for (const [a, b] of sol) cur = WS.pour(cur, a, b).tubes;
    assert.equal(WS.isDone(cur), true);
  }
  assert.equal(WS.canPour([[1, 2], [3]], 0, 1), false);
  assert.equal(WS.pour([[1, 2, 2], [2]], 0, 1).tubes[1].length, 3);
});

test('Block Blast: tempat, hapus baris, kalah', () => {
  let g = BB.emptyGrid();
  for (let c = 0; c < 7; c++) g[0][c] = 1;
  assert.equal(BB.canPlace(g, [[0, 0]], 0, 7), true);
  const r = BB.place(g, [[0, 0]], 0, 7, 2);
  assert.equal(r.lines, 1); assert.ok(r.grid[0].every((v) => v === 0));
  assert.equal(BB.canPlace(g, [[0, 0]], 0, 0), false);
  const full = BB.emptyGrid().map((row, y) => row.map((_, x) => ((x + y) % 2 ? 1 : 0) || 1));
  full[3][3] = 0; assert.equal(BB.anyFit(full, [[[0, 0], [0, 1]]]), false);
  assert.equal(BB.anyFit(full, [[[0, 0]]]), true);
});

async function setup() {
  const db = state.db = new FakeDb({ users: { u1: { role: 'user' } } });
  return db;
}
const playOnce = async (db, game, score, secs, extra = {}, t = T0) => {
  const { sid } = await gs.start(db, 'u1', game, t);
  return gs.submit(db, 'u1', 'user', 'Tester', Object.assign({ sid, score }, extra), t + secs * 1000);
};

test('submit: hadiah XP/Coins, sesi hanya sekali, papan skor', async () => {
  const db = await setup();
  const { sid } = await gs.start(db, 'u1', 'snake', T0);
  const r = await gs.submit(db, 'u1', 'user', 'Tester', { sid, score: 10 }, T0 + 60000);
  assert.ok(r.xp > 0 && r.coins > 0); assert.equal(r.newBest, true);
  await assert.rejects(gs.submit(db, 'u1', 'user', 'Tester', { sid, score: 10 }, T0 + 61000), /Sesi/);
  const b = await gs.board(db, 'snake', 'u1');
  assert.equal(b.rows[0].score, 10); assert.equal(b.me.rank, 1);
  assert.ok(db._get('userXp/u1').xp >= r.xp);
});

test('submit: terlalu cepat tidak dapat hadiah, skor tak wajar dipangkas', async () => {
  const db = await setup();
  let r = await playOnce(db, 'snake', 5, 3);
  assert.equal(r.xp, 0); assert.equal(r.coins, 0);
  r = await playOnce(db, 'snake', 99999, 30);
  assert.equal(r.clipped, true); assert.ok(r.score <= 6 * 30 + 3);
  await assert.rejects(gs.submit(db, 'u1', 'user', 'T', { sid: 'salah', score: 1 }, T0), /Sesi/);
});

test('batas harian: permainan berhadiah & XP', async () => {
  const db = await setup();
  let xp = 0;
  for (let i = 0; i < gs.REWARDED_PLAYS + 3; i++) { const r = await playOnce(db, '2048', 3000, 60, {}, T0 + i * 100000); xp += r.xp; }
  assert.ok(xp <= gs.DAY_XP_CAP);
  const s = await gs.getStats(db, 'u1', T0);
  assert.equal(s.daily.plays['2048'], gs.REWARDED_PLAYS);
  // hari berikutnya reset
  const r = await playOnce(db, '2048', 3000, 60, {}, T0 + 86400000);
  assert.ok(r.xp > 0);
});

test('admin menonaktifkan game & atur hadiah', async () => {
  const db = await setup();
  db.ref('system/games/snake').set({ enabled: false });
  await assert.rejects(gs.start(db, 'u1', 'snake', T0), /dinonaktifkan/);
  db.ref('system/games/snake').set({ enabled: true, xp: 1, coins: 2 });
  const r = await playOnce(db, 'snake', 25, 60);
  assert.ok(r.xp <= 1 && r.coins <= 2);
});

test('misi, login harian, toko', async () => {
  const db = await setup();
  const l = await gs.claimLogin(db, 'u1', 'user', T0); assert.equal(l.coins, gs.LOGIN_REWARD.coins);
  await assert.rejects(gs.claimLogin(db, 'u1', 'user', T0), /sudah/);
  await assert.rejects(gs.claimMission(db, 'u1', 'user', 'play3', T0), /belum/);
  for (let i = 0; i < 3; i++) await playOnce(db, i ? 'snake' : '2048', 5, 20, {}, T0 + i * 50000);
  const m = await gs.claimMission(db, 'u1', 'user', 'play3', T0 + 200000); assert.ok(m.coins > 0);
  await assert.rejects(gs.claimMission(db, 'u1', 'user', 'play3', T0 + 200000), /sudah/);
  await assert.rejects(gs.buy(db, 'u1', 'snk_gold', T0), /Coins/);
  db.ref('gameStats/u1/coins').set(1000);
  const b = await gs.buy(db, 'u1', 'snk_neon', T0); assert.equal(b.coins, 800);
  await assert.rejects(gs.buy(db, 'u1', 'snk_neon', T0), /dimiliki/);
  await gs.equip(db, 'u1', 'snk_classic', T0);
  await assert.rejects(gs.equip(db, 'u1', 'snk_gold', T0), /belum/);
  const o = await gs.overview(db, 'u1', 'user', T0);
  assert.equal(o.eq.snake, 'snk_classic'); assert.ok(o.history.length >= 3);
});

test('simpan progres dibatasi', async () => {
  const db = await setup();
  await gs.saveProgress(db, 'u1', 'blockblast', { a: 1 });
  assert.equal(JSON.parse(await gs.loadProgress(db, 'u1', 'blockblast')).a, 1);
  await assert.rejects(gs.saveProgress(db, 'u1', 'blockblast', 'x'.repeat(7000)), /besar/);
  await assert.rejects(gs.saveProgress(db, 'u1', 'nope', {}), /tidak valid/);
});

const BP = require('../public/assets/js/games/g-bubblepop.js');
const CA = require('../public/assets/js/games/g-caring.js');
test('Bubble Pop: kelompok 3 pecah, bola menggantung jatuh', () => {
  const g = BP.empty();
  g[0][0] = 1; g[0][1] = 2; g[1][0] = 2; g[2][0] = 2; g[5][5] = 3;   // g[5][5] menggantung
  g[0][2] = 2;
  const r = BP.resolve(g, 1, 0);
  assert.equal(r.popped, 4);
  assert.equal(r.dropped >= 1, true);
  assert.equal(g[5][5], 0);
  assert.equal(BP.gain(3, 1), 50);
  const h = BP.empty(); h[0][0] = 1; h[0][1] = 1; h[1][0] = 2;
  assert.equal(BP.resolve(h, 0, 1).popped, 0);
  const l = BP.empty(); l[BP.LOSE_ROW][2] = 1; assert.equal(BP.lost(l), true);
  const s = BP.snap(BP.empty(), 10, 10, 10); assert.equal(s.r, 0);
});
test('Bubble Pop: tambah baris menggeser grid', () => {
  const g = BP.empty(); g[0][0] = 4;
  BP.addRows(g, 2, () => 0.1); assert.equal(g[2][0], 4); assert.equal(g.length, BP.ROWS);
});
test('Caring Animals: aturan', () => {
  assert.equal(CA.resolve('eat', 'eat'), 'ok'); assert.equal(CA.resolve('eat', 'play'), 'miss');
  assert.ok(CA.timeLimit(0) > CA.timeLimit(200)); assert.ok(CA.timeLimit(9999) >= 1400);
  assert.equal(CA.stageOf(0), 'Anak'); assert.equal(CA.stageOf(1500), 'Dewasa');
  assert.ok(CA.NEEDS.includes(CA.nextNeed(() => 0.5, null)));
});
test('game tahap 2 terdaftar & dihargai', async () => {
  const db = await setup();
  const o = await gs.overview(db, 'u1', 'user', T0);
  assert.ok(o.games.find((g) => g.id === 'bubblepop') && o.games.find((g) => g.id === 'caring'));
  const r = await playOnce(db, 'caring', 60, 40); assert.ok(r.xp > 0);
  const r2 = await playOnce(db, 'bubblepop', 600, 60, {}, T0 + 90000); assert.ok(r2.xp > 0);
});

const idle = require('../server/services/gamesIdle');
test('Tycoon: stasiun tanpa manajer menyimpan, dikumpulkan lewat ketukan; manajer otomatis', async () => {
  const db = await setup();
  let st = await idle.get(db, 'u1', 'miner', T0, 'T');
  assert.equal(st.stations[0].level, 1); assert.equal(st.rate, 0);
  st = await idle.get(db, 'u1', 'miner', T0 + 60000);
  assert.ok(Math.abs(st.stations[0].stored - 20) < 0.01);      // dibatasi 20 detik produksi
  st = await idle.collect(db, 'u1', 'miner', 0, T0 + 60000);
  assert.ok(Math.abs(st.res - 20) < 0.01); assert.equal(st.stations[0].stored, 0);
  await assert.rejects(idle.hire(db, 'u1', 'miner', 0, T0 + 60000), /belum cukup/);
  db.ref('gameTycoon/u1/miner/res').set(1000);
  st = await idle.hire(db, 'u1', 'miner', 0, T0 + 60000);
  assert.equal(st.stations[0].manager, true); assert.ok(Math.abs(st.rate - 1) < 1e-9);
  await assert.rejects(idle.collect(db, 'u1', 'miner', 0, T0 + 60000), /otomatis/);
  st = await idle.get(db, 'u1', 'miner', T0 + 60000 + 100 * 3600 * 1000);   // offline dibatasi 8 jam
  assert.ok(Math.abs(st.res - (940 + 8 * 3600)) < 1);
});
test('Tycoon: naik level, buka stasiun, milestone x2, boost', async () => {
  const db = await setup();
  db.ref('gameTycoon/u1/factory').set({ res: 1e6, total: 0, t: T0, st: { 0: { l: 1, m: 1, s: 0 } } });
  let st = await idle.upgrade(db, 'u1', 'factory', 0, 10, T0);
  assert.equal(st.stations[0].level, 11);
  assert.equal(st.stations[0].income, 11 * 2);                  // milestone level 10: x2
  await assert.rejects(idle.unlock(db, 'u1', 'factory', 2, T0), /sebelumnya/);
  st = await idle.unlock(db, 'u1', 'factory', 1, T0);
  assert.equal(st.stations[1].level, 1); assert.equal(st.stations.length, 3);
  const before = st.rate;
  st = await idle.boost(db, 'u1', 'factory', T0);
  assert.ok(Math.abs(st.rate - before * 2) < 1e-9);
  await assert.rejects(idle.boost(db, 'u1', 'factory', T0 + 1000), /belum siap/);
  st = await idle.upgrade(db, 'u1', 'factory', 0, 'max', T0);
  assert.ok(st.stations[0].level > 11);
});
test('Tycoon: tukar Coins & batas harian dari admin', async () => {
  const db = await setup();
  db.ref('gameTycoon/u1/miner').set({ res: 50000, total: 50000, t: T0, st: { 0: { l: 1, m: 1, s: 0 } } });
  const c = await idle.cashout(db, 'u1', 'user', 'miner', T0);
  assert.equal(c.paid.coins, 150); assert.ok(c.paid.xp > 0);
  assert.equal((await gs.getStats(db, 'u1', T0)).coins, 150);
  await assert.rejects(idle.cashout(db, 'u1', 'user', 'miner', T0), /Batas tukar/);
  await assert.rejects(gs.start(db, 'u1', 'miner', T0), /tidak ditemukan/);
});

test('Mining: hasil dibatasi elevator & gudang, manajer x2, bisa ditingkatkan', async () => {
  const db = await setup();
  // 1 tambang level 50 (+milestone x8 = 400/s) dengan manajer; elevator & gudang level 1 -> hasil dibatasi
  db.ref('gameTycoon/u1/miner').set({ res: 1e9, total: 0, t: T0, st: { 0: { l: 50, m: 1, s: 0 } } });
  let st = await idle.get(db, 'u1', 'miner', T0);
  assert.equal(st.mine.P, 400); assert.equal(st.mine.E, 6); assert.ok(Math.abs(st.mine.W - 5.1) < 1e-9);
  assert.equal(st.mine.limit, 'wa'); assert.ok(Math.abs(st.rate - 5.1) < 1e-9);
  st = await idle.hire(db, 'u1', 'miner', 'w', T0);
  assert.ok(Math.abs(st.mine.W - 10.2) < 1e-9); assert.equal(st.mine.ware.manager, true);
  st = await idle.upgrade(db, 'u1', 'miner', 'w', 10, T0);
  assert.equal(st.mine.ware.level, 11);
  st = await idle.upgrade(db, 'u1', 'miner', 'e', 'max', T0);
  assert.ok(st.mine.elev.level > 1);
  await assert.rejects(idle.upgrade(db, 'u1', 'factory', 'e', 1, T0), /Tidak tersedia/);
  // offline mengikuti throughput terbatas
  const t2 = T0 + 1000;
  const a = await idle.get(db, 'u1', 'miner', T0 + 1000 * 3600);
  assert.ok(a.res > st.res); assert.ok(a.res - st.res <= Math.min(a.mine.P, a.mine.E, a.mine.W) * 3600 + 1);
});

test('mine-art: modul animasi termuat dan fungsi gambar tersedia', () => {
  global.self = global; global.document = undefined;
  const calls = [];
  const g = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : typeof k === 'string' ? (...a) => { calls.push(k); } : undefined), set: () => true });
  delete require.cache[require.resolve('../public/assets/js/games/mine-art.js')];
  require('../public/assets/js/games/mine-art.js');
  const M = global.MineArt;
  assert.ok(M && typeof M.drawShaft === 'function');
  for (const t of [0, 0.7, 1.9, 3.3]) { M.drawShaft(g, t, { k: 3, level: 120, manager: true, stored: 0.5, boost: true, active: true }); M.drawSurface(g, t, { elev: 5, ware: 90, flow: 1, boost: false, limit: 'wa' }); }
  for (const t of [0, 1.1, 2.7]) M.drawStation(g, t, { k: 5, level: 90, manager: true, stored: 0.7, boost: false, active: true });
  for (const t of [0, 1.3, 4.2]) { M.mineShaft(g, t, { k: 2, idx: 1, nRows: 3, level: 60, manager: true, stored: 0.4, boost: false, active: true }); M.mineSurface(g, t, { elev: 4, ware: 50, flow: 1, boost: true, limit: 'el', nRows: 3 }); M.mineLift(g, t, { sc: 1, h: 500, stops: [84, 190, 294, 398], boost: false }); }
  // jadwal lift: mulai di permukaan, turun ke lapisan terdalam, memuat di tiap lapisan, kembali ke permukaan dan membongkar
  const seen = new Set(); let maxPos = -2, unload = false, loadMax = 0;
  for (let t = 0; t < 40; t += 0.05) { const ls = M.liftState(t, 3, 1); seen.add(ls.kind); maxPos = Math.max(maxPos, ls.pos); loadMax = Math.max(loadMax, ls.load); if (ls.kind === 'unload') { unload = true; assert.equal(ls.pos, -1); } assert.ok(ls.pos >= -1 && ls.pos <= 2); }
  assert.ok(unload && maxPos === 2 && loadMax >= 2.9 && seen.has('load'));
  assert.ok(typeof M.drawStation === 'function' && calls.length > 200);
});

test('peringkat idle: total produksi masuk papan miner & factory', async () => {
  const db = new FakeDb({ gameBoard: { miner: { a: { s: 500, n: 'A', t: 0 }, b: { s: 900, n: 'B', t: 0 } }, factory: { a: { s: 70, n: 'A' } } } });
  const r = await gs.board(db, 'miner', 'a');
  assert.deepEqual(r.rows.map((x) => x.name), ['B', 'A']);
  assert.equal(r.me.rank, 2);
  assert.equal((await gs.board(db, 'factory', 'a')).rows[0].score, 70);
});

test('roda kabel lift: turun searah jarum jam, naik berlawanan, diam saat lift berhenti', () => {
  global.self = global; global.document = undefined;
  delete require.cache[require.resolve('../public/assets/js/games/mine-art.js')];
  require('../public/assets/js/games/mine-art.js');
  const M = global.MineArt;
  const ang = (t) => { let a = null; const g = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'rotate' ? (r) => { if (a === null) a = r; } : () => {}), set: () => true });
    // roda adalah rotate() pertama pada mineSurface setelah translate(31, 36)
    let first = null; const g2 = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'translate' ? (x, y) => { first = x === 31 && y === 36; } : k === 'rotate' ? (r) => { if (first) { a = r; first = false; } } : () => {}), set: () => true });
    M.mineSurface(g2, t, { elev: 4, ware: 50, flow: 1, boost: false, limit: null, nRows: 3 }); return a; };
  const P = 40; let down = 0, up = 0, still = 0, prevA = null, prev = null;
  for (let t = 0; t < P; t += 0.05) {
    const ls = M.liftState(t, 3, 1), a = ang(t);
    if (prev) { const dA = a - prevA, dP = ls.pos - prev.pos; if (dP > 1e-6) { assert.ok(dA > 0); down++; } else if (dP < -1e-6) { assert.ok(dA < 0); up++; } else { assert.ok(Math.abs(dA) < 1e-9); still++; } }
    prevA = a; prev = ls;
  }
  assert.ok(down > 5 && up > 5 && still > 5);
});

test('format angka tycoon: nol di belakang bilangan bulat tidak ikut terhapus (220M bukan 22M)', () => {
  const fs = require('fs');
  for (const f of ['g-mine.js', 'g-idle.js']) {
    const src = fs.readFileSync(require('path').join(__dirname, '../public/assets/js/games', f), 'utf8');
    const a = src.indexOf('  function fmt(n) {'), b = src.indexOf('\n  }\n', a) + 5;
    const fmt = new Function(src.slice(a, b) + '; return fmt;')();
    const cases = [[0, '0'], [5, '5'], [9.5, '9.5'], [10, '10'], [100, '100'], [999, '999'], [1000, '1K'], [1500, '1.5K'], [200000, '200K'], [220e6, '220M'], [150e6, '150M'], [100e6, '100M'], [27.8e6, '27.8M'], [1.67e9, '1.67B'], [4.09e9, '4.09B'], [10e9, '10B'], [187e6, '187M'], [999.7e3, '1M'], [4e12, '4T']];
    for (const [n, e] of cases) assert.equal(fmt(n), e, f + ' ' + n);
  }
});

test('mine-art: save/restore seimbang dan tidak ada rotate yang bocor ke gambar lain', () => {
  global.self = global; global.document = undefined;
  delete require.cache[require.resolve('../public/assets/js/games/mine-art.js')];
  require('../public/assets/js/games/mine-art.js');
  const M = global.MineArt;
  for (const [name, fn, o] of [['mineSurface', M.mineSurface, { elev: 4, ware: 50, flow: 1, boost: true, limit: 'el', nRows: 3 }], ['mineShaft', M.mineShaft, { k: 2, idx: 1, nRows: 3, level: 60, manager: true, stored: 0.4, boost: false, active: true }], ['mineLift', M.mineLift, { sc: 1, h: 500, stops: [84, 190, 294, 398], boost: false }]]) {
    for (const t of [0, 0.9, 2.5, 5.1, 8.3]) {
      let depth = 0, rot = 0, min = 0;
      const g = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'save' ? () => { depth++; } : k === 'restore' ? () => { depth--; min = Math.min(min, depth); } : k === 'rotate' ? () => { if (depth === 0) rot++; } : () => {}), set: () => true });
      fn(g, t, o);
      assert.equal(depth, 0, name + ' save/restore tidak seimbang pada t=' + t);
      assert.equal(rot, 0, name + ' rotate di luar save/restore');
    }
  }
});

test('Caring Animals v2: koleksi hewan, warna, nama, permintaan emas, poin', () => {
  assert.ok(CA.unlocked('cat', 0) && CA.unlocked('rabbit', 0));
  assert.ok(!CA.unlocked('duck', 299) && CA.unlocked('duck', 300));
  assert.ok(!CA.unlocked('hamster', 1199) && CA.unlocked('hamster', 1200));
  assert.ok(!CA.unlocked('naga', 99999));
  assert.ok(CA.colorUnlocked(0, 0) && !CA.colorUnlocked(1, 149) && CA.colorUnlocked(1, 150) && CA.colorUnlocked(2, 600) && !CA.colorUnlocked(3, 9999));
  assert.equal(CA.cleanName('  <b>Bobi</b>  ', 'cat'), 'bBobi/b');
  assert.ok(!/[<>&"'`]/.test(CA.cleanName('<script>"x"</script>', 'cat')));
  assert.equal(CA.cleanName('', 'duck'), 'Bebek'); assert.equal(CA.cleanName('x'.repeat(40), 'cat').length, 12);
  assert.equal(CA.isGolden(0), false); assert.equal(CA.isGolden(7), false); assert.equal(CA.isGolden(8), true); assert.equal(CA.isGolden(16), true);
  assert.equal(CA.points(1, true), CA.points(1, false) * 3);
  assert.equal(CA.stageIdx(0), 0); assert.equal(CA.stageIdx(300), 1); assert.equal(CA.stageIdx(4000), 3);
  const p = CA.progress(150); assert.equal(p.idx, 0); assert.equal(p.next, 300); assert.equal(p.frac, 0.5);
  assert.equal(CA.progress(9999).next, null);
});

test('caring-art: gambar tanpa error untuk semua hewan/pose, save/restore seimbang', () => {
  global.self = global; global.document = undefined;
  delete require.cache[require.resolve('../public/assets/js/games/caring-art.js')];
  const A = require('../public/assets/js/games/caring-art.js');
  let calls = 0;
  for (const animal of ['cat', 'dog', 'rabbit', 'duck', 'hamster']) for (const color of [0, 1, 2]) for (const stage of [0, 3]) for (const pose of ['idle', 'happy', 'miss', 'eat', 'play', 'wash', 'sleep']) {
    let depth = 0;
    const g = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'save' ? () => { depth++; } : k === 'restore' ? () => { depth--; } : () => { calls++; }), set: () => true });
    A.draw(g, 3.7, { animal, color, stage, pose, k: 0.3, need: pose === 'idle' ? 'eat' : null, frac: 0.4, golden: stage === 3, hour: stage ? 22 : 12, streak: 7, urgency: 0.8, mood: 'sad' });
    assert.equal(depth, 0, animal + '/' + pose);
  }
  assert.ok(calls > 5000);
});
