const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let sendFailFor = new Set();
let verifyOk = true;
const state = install({
  axiosGet: async (url, opts) => {
    if (/\/send/.test(url)) {
      const q = JSON.stringify(opts || {}) + url;
      for (const m of sendFailFor) if (q.includes(m)) { const e = new Error('boom'); e.response = { status: 400, data: { message: 'ditolak' } }; throw e; }
      return { status: 200, data: { ok: true } };
    }
    if (/\/verify/.test(url)) return { status: 200, data: { success: verifyOk } };
    return { status: 200, data: {} };
  },
});
const level = require('../server/services/levelService');
const streak = require('../server/services/streakService');
const perks = require('../server/services/perks');
const gen = require('../server/controllers/generatorController');

const D = 86400000;
const t0 = Date.parse('2026-12-01T05:00:00Z');   // 12:00 WIB

test('perks: premium & staff dapat keistimewaan, user biasa tidak', () => {
  assert.ok(perks.isPerk('premium') && perks.isPerk('admin') && perks.isPerk('owner'));
  assert.ok(!perks.isPerk('user') && !perks.isPerk(undefined));
});

test('XP Premium x2 (termasuk batas harian) dan masuk papan Premium; user biasa x1', async () => {
  state.db = new FakeDb({ users: { p1: { role: 'premium' }, u1: { role: 'user' } } });
  const a = await level.award(state.db, 'p1', 'gen', { role: 'premium' });
  const b = await level.award(state.db, 'u1', 'gen', { role: 'user' });
  assert.equal(a.gained, 30); assert.equal(b.gained, 15);
  const wk = level.weekInfo().key;
  assert.equal(state.db.root.weeklyXpP[wk].p1, 30);
  assert.equal(state.db.root.weeklyXpP[wk].u1, undefined);
  assert.equal(state.db.root.weeklyXp[wk].u1, 15);
  const st = await level.getStats(state.db, 'p1', 'premium');
  assert.equal(st.caps.gen, 300); assert.equal(st.mult, 2);
});

test('frame Premium: hanya untuk premium/staff, hilang otomatis saat premium habis', async () => {
  state.db = new FakeDb({ users: { p1: { role: 'premium' } }, userXp: { p1: { xp: 0, frame: 'vip' }, u1: { xp: 0, frame: 'vip' } } });
  assert.equal((await level.chatStamp(state.db, 'p1', 'premium')).fr, 'vip');
  level._resetCache();
  assert.equal((await level.chatStamp(state.db, 'u1', 'user')).fr, 'none');
  await assert.rejects(() => level.setCosmetics(state.db, 'u1', 'user', { frame: 'vipgold' }), /Premium/);
  const ok = await level.setCosmetics(state.db, 'p1', 'premium', { frame: 'vipgold' });
  assert.equal(ok.frame, 'vipgold');
});

test('papan Premium: hadiah juara 3/2/1 hari dibayar sekali, hanya untuk yang masih premium', async () => {
  const wk = level.weekInfo();
  const exp = Date.now() + 5 * D;
  state.db = new FakeDb({
    users: { a: { role: 'premium', premiumExpiresAt: exp }, b: { role: 'premium', premiumExpiresAt: exp }, c: { role: 'user' } },
    weeklyXpP: { [wk.prevKey]: { a: 100, b: 50, c: 10 } },
  });
  const r = await level.payPremiumWeek(state.db, wk.prevKey);
  assert.deepEqual(r.map((x) => [x.uid, x.days]), [['a', 3], ['b', 2]]);   // c bukan premium lagi
  assert.equal(state.db.root.users.a.premiumExpiresAt, exp + 3 * D);
  assert.equal(await level.payPremiumWeek(state.db, wk.prevKey), null);     // tidak dibayar dua kali
  assert.equal(state.db.root.users.a.premiumExpiresAt, exp + 3 * D);
  const lb = await level.premiumLeaderboard(state.db, 'a');
  assert.equal(lb.top.length, 0);   // minggu ini masih kosong
});

test('streak: butuh kedua pihak tiap hari; tier 3 membuat hadiah sekali; putus = mulai lagi', async () => {
  state.db = new FakeDb({ users: { A: { role: 'user' }, B: { role: 'user' } } });
  const pair = 'A_B';
  let r = await streak.touch(state.db, pair, 'A', t0);
  assert.equal(r.count, 0); assert.equal(r.done, false);
  r = await streak.touch(state.db, pair, 'A', t0 + 1000);          // satu pihak berkali-kali tidak menambah
  assert.equal(r.count, 0);
  r = await streak.touch(state.db, pair, 'B', t0 + 2000);
  assert.equal(r.count, 1); assert.equal(r.done, true);
  r = await streak.touch(state.db, pair, 'B', t0 + 3000);          // sudah selesai hari ini
  assert.equal(r.count, 1); assert.equal(r.done, false);
  for (let d = 1; d <= 2; d++) { await streak.touch(state.db, pair, 'A', t0 + d * D); r = await streak.touch(state.db, pair, 'B', t0 + d * D + 5); }
  assert.equal(r.count, 3); assert.deepEqual(r.rewards, [3]); assert.equal(r.tier, 3);
  const paid = await streak.payAll(state.db, ['A', 'B'], r.rewards);
  assert.equal(paid[0].per.A.xp, 30);
  assert.equal(state.db.root.userXp.A.xp, 30); assert.equal(state.db.root.userXp.B.xp, 30);
  // putus 2 hari -> mulai dari 1, tier 3 tidak dibayar ulang
  await streak.touch(state.db, pair, 'A', t0 + 5 * D); r = await streak.touch(state.db, pair, 'B', t0 + 5 * D + 5);
  assert.equal(r.count, 1);
  for (let d = 6; d <= 7; d++) { await streak.touch(state.db, pair, 'A', t0 + d * D); r = await streak.touch(state.db, pair, 'B', t0 + d * D + 5); }
  assert.equal(r.count, 3); assert.deepEqual(r.rewards, []);
});

test('streak: lompat ke tier 5 membayar limit & tier; hari Premium tidak mengubah staff', async () => {
  state.db = new FakeDb({ users: { A: { role: 'user', dailyLimit: 10 }, S: { role: 'admin', dailyLimit: 10 } } });
  const pair = 'A_S';
  let r;
  for (let d = 0; d < 5; d++) { await streak.touch(state.db, pair, 'A', t0 + d * D); r = await streak.touch(state.db, pair, 'S', t0 + d * D + 5); if (r.rewards.length) await streak.payAll(state.db, ['A', 'S'], r.rewards); }
  assert.equal(state.db.root.users.A.dailyLimit, 12); assert.equal(state.db.root.users.S.dailyLimit, 12);
  // tier 50 -> +1 hari premium untuk user, staff tetap admin
  const paid = await streak.pay(state.db, 'A', 50); assert.equal(paid.days, 1);
  assert.equal(state.db.root.users.A.role, 'premium');
  const paidS = await streak.pay(state.db, 'S', 50); assert.equal(paidS.days, undefined);
  assert.equal(state.db.root.users.S.role, 'admin');
});

test('streak: tier & hitungan hidup', () => {
  assert.equal(streak.tierOf(2), 0); assert.equal(streak.tierOf(3), 3); assert.equal(streak.tierOf(49), 10); assert.equal(streak.tierOf(2500), 1000);
  assert.deepEqual(streak.reachedTiers(3000), [3, 5, 10, 50, 100, 300, 500, 1000, 2000, 3000]);
  assert.equal(streak.aliveCount({ n: 7, last: '2026-12-01' }, '2026-12-02'), 7);
  assert.equal(streak.aliveCount({ n: 7, last: '2026-12-01' }, '2026-12-03'), 0);
});

test('StreakFx (klien): tier warna, hitungan hidup, pesan hadiah', () => {
  const fx = require('../public/assets/js/streak.js');
  assert.equal(fx.tierOf(4), 3); assert.equal(fx.tierOf(5), 5); assert.equal(fx.tierOf(99), 50); assert.equal(fx.tierOf(100000), 1000);
  const today = fx.dayStr(Date.now()), yest = fx.dayStr(Date.now() - D), old = fx.dayStr(Date.now() - 3 * D);
  assert.equal(fx.alive({ st: 9, sd: today }), 9); assert.equal(fx.alive({ st: 9, sd: yest }), 9); assert.equal(fx.alive({ st: 9, sd: old }), 0);
  assert.equal(fx.atRisk({ st: 9, sd: yest }), true); assert.equal(fx.atRisk({ st: 9, sd: today }), false);
  const m = fx.message({ count: 5, done: true, rewards: [{ tier: 5, mine: { xp: 60, limit: 2 } }] });
  assert.match(m.text, /5 hari/); assert.match(m.text, /\+60 XP, \+2 limit/);
});

// ─── Generator: email khusus Premium, ganti otomatis, garansi limit ───
const sendReq = (uid, role, email) => ({ user: { uid, role, name: 'x' }, headers: { 'x-request-id': 'rq-' + Math.random().toString(36).slice(2, 12) }, body: { email, method: 'system' } });
const seedEmails = () => new FakeDb({
  users: { u1: { role: 'user', dailyLimit: 5, name: 'U' }, p1: { role: 'premium', dailyLimit: 5, name: 'P' } },
  emails: {
    e1: { email: 'pub@x.com', status: 'available', authorized: true },
    e2: { email: 'vip@x.com', status: 'available', authorized: true, premiumOnly: true },
    e3: { email: 'vip2@x.com', status: 'available', authorized: true, premiumOnly: true },
  },
  system: { stats: { totalProcess: 0 } },
});

test('email khusus Premium ditolak untuk user biasa, boleh untuk premium', async () => {
  state.db = seedEmails(); sendFailFor = new Set();
  const r1 = mockRes(); await gen.sendVerify(sendReq('u1', 'user', 'vip@x.com'), r1);
  assert.equal(r1.statusCode, 403); assert.equal(r1.body.code, 'PREMIUM_ONLY');
  assert.equal(state.db.root.emails.e2.status, 'available');
  const r2 = mockRes(); await gen.sendVerify(sendReq('p1', 'premium', 'vip@x.com'), r2);
  assert.equal(r2.statusCode, 200, JSON.stringify(r2.body));
  assert.equal(state.db.root.emails.e2.status, 'in_use');
});

test('Premium: kirim verifikasi gagal -> email diganti otomatis, limit tidak terpotong dua kali; user biasa tidak', async () => {
  state.db = seedEmails(); sendFailFor = new Set(['pub@x.com']);
  const rp = mockRes(); await gen.sendVerify(sendReq('p1', 'premium', 'pub@x.com'), rp);
  assert.equal(rp.statusCode, 200, JSON.stringify(rp.body));
  assert.equal(rp.body.swapped, true);
  assert.ok(['vip@x.com', 'vip2@x.com'].includes(rp.body.email));
  assert.equal(state.db.root.emails.e1.status, 'available');            // email bermasalah dilepas
  assert.equal(state.db.root.users.p1.usedToday, 1);                    // limit hanya terpakai 1
  assert.ok(Object.values(state.db.root.workQueue || {}).some((q) => q.type === 'email'));   // masuk antrean Papan Kerja
  const usage = Object.values(state.db.root.usage.p1)[0];
  assert.equal(usage.status, 'waiting_verification');
  // user biasa: gagal apa adanya, limit dikembalikan
  const ru = mockRes(); await gen.sendVerify(sendReq('u1', 'user', 'pub@x.com'), ru);
  assert.equal(ru.statusCode, 502);
  assert.equal(state.db.root.users.u1.usedToday, 0);
});

test('Garansi limit Premium: verifikasi tidak berhasil -> limit kembali, maksimal 3 per hari', async () => {
  sendFailFor = new Set(); verifyOk = false;
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);
  const mk = (n) => ({ status: 'waiting_verification', method: 'custom', email_masked: 'ab***@x.com', createdAt: Date.now(), requestId: 'req-' + n });
  state.db = new FakeDb({
    users: { p1: { role: 'premium', dailyLimit: 10, usedToday: 4, lastResetDate: day }, u1: { role: 'user', dailyLimit: 10, usedToday: 4, lastResetDate: day } },
    usage: { p1: { 'req-00001': mk(1), 'req-00002': mk(2), 'req-00003': mk(3), 'req-00004': mk(4) }, u1: { 'req-00001': mk(1) } },
    system: { stats: { totalProcess: 9 } },
  });
  const vreq = (uid, role, id) => ({ user: { uid, role }, body: { email: 'abc@x.com', link: 'https://x/y', requestId: id, method: 'custom' } });
  const outs = [];
  for (let i = 1; i <= 4; i++) { const r = mockRes(); await gen.submitVerify(vreq('p1', 'premium', 'req-0000' + i), r); outs.push(r.body); }
  assert.deepEqual(outs.map((o) => !!o.refunded), [true, true, true, false]);
  assert.equal(state.db.root.users.p1.usedToday, 4 - 3);
  const ru = mockRes(); await gen.submitVerify(vreq('u1', 'user', 'req-00001'), ru);
  assert.ok(!ru.body.refunded); assert.equal(state.db.root.users.u1.usedToday, 4);
  verifyOk = true;
});
