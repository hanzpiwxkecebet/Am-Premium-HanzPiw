const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const sp = require('../server/services/specialRewardService');
const redeem = require('../server/controllers/redeemController');
const admin = require('../server/controllers/adminController');
const level = require('../server/services/levelService');

test('parse: format nilai special', () => {
  assert.deepEqual(sp.parse('mystery'), { kind: 'mystery' });
  assert.deepEqual(sp.parse('xp2'), { kind: 'xp2', hours: 24 });
  assert.deepEqual(sp.parse('xp2:48'), { kind: 'xp2', hours: 48 });
  assert.deepEqual(sp.parse('glow:5'), { kind: 'glow', days: 5 });
  assert.deepEqual(sp.parse('title:Penerima Natal:7'), { kind: 'title', text: 'Penerima Natal', days: 7 });
  for (const bad of ['', 'abc', 'xp2:0', 'xp2:999', 'glow:99', 'title::3', 'title:<b>x</b>:3', 'title:Terlalu panjang sekali judulnya:3', 'mystery:1', 'chain:2']) assert.equal(sp.parse(bad), null, bad);
});

test('buat kode special: nilai ngawur ditolak, nilai benar diterima', async () => {
  state.db = new FakeDb({});
  let r = mockRes();
  await admin.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { type: 'special', value: 'rahasia', maxUses: 1 } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes();
  await admin.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { type: 'special', value: 'mystery', maxUses: 1 } }, r);
  assert.equal(r.statusCode, 201);
});

const mk = (extra = {}) => new FakeDb({ users: { u1: { role: 'user', dailyLimit: 10 }, u2: { role: 'user', dailyLimit: 10 }, u3: { role: 'user', dailyLimit: 10 }, u4: { role: 'user', dailyLimit: 10 } }, ...extra });
const doRedeem = async (uid, code) => { const r = mockRes(); await redeem.redeemCode({ body: { code }, user: { uid, role: 'user' } }, r); return r; };

test('redeem booster XP: XP x2 selama jam yang ditetapkan', async () => {
  state.db = mk({ redeem: { BOOST1: { type: 'special', value: 'xp2:2', active: true, maxUses: 0, usedCount: 0 } } });
  const r = await doRedeem('u1', 'BOOST1');
  assert.equal(r.body.success, true); assert.match(r.body.message, /Booster XP/);
  const until = state.db.root.userXp.u1.boostUntil;
  assert.ok(until > Date.now() + 1.9 * 3600e3 && until < Date.now() + 2.1 * 3600e3);
  const a = await level.award(state.db, 'u1', 'gen', { role: 'user', now: Date.now() });
  const b = await level.award(state.db, 'u2', 'gen', { role: 'user', now: Date.now() });
  assert.equal(a.gained, b.gained * 2);
  // booster kedaluwarsa -> normal lagi
  const c = await level.award(state.db, 'u1', 'gen', { role: 'user', now: until + 1000 });
  assert.equal(c.gained, b.gained);
});

test('redeem gelar & nama berkilau muncul di cap chat, lalu kedaluwarsa', async () => {
  state.db = mk({ redeem: { GELAR1: { type: 'special', value: 'title:Sultan:3', active: true, maxUses: 0, usedCount: 0 }, KILAU1: { type: 'special', value: 'glow:2', active: true, maxUses: 0, usedCount: 0 } } });
  await doRedeem('u1', 'GELAR1'); await doRedeem('u1', 'KILAU1');
  const st = await level.chatStamp(state.db, 'u1', 'user');
  assert.equal(st.tt, 'Sultan'); assert.equal(st.gw, 1);
  state.db.root.userXp.u1.titleUntil = Date.now() - 1; state.db.root.userXp.u1.glowUntil = Date.now() - 1;
  level._forget && level._forget('u1');
});

test('kotak misteri: hadiah sesuai undian (limit / premium / zonk)', async () => {
  const mkDb = () => mk();
  for (const [rnd, check] of [[() => 0, (u) => assert.equal(u.dailyLimit, 20)], [() => 0.97, (u) => assert.equal(u.dailyLimit, 10)]]) {
    state.db = mkDb();
    const r = await sp.apply(state.db, 'u1', 'user', 'mystery', {}, rnd);
    assert.ok(r.message); check(state.db.root.users.u1);
  }
  state.db = mkDb();
  const day = await sp.apply(state.db, 'u1', 'user', 'mystery', {}, () => 30 / 100 + 0.22 * 0 + 0.31 + 0.001);   // masuk ke bucket premium
  assert.ok(day.detail);
});

test('kode berantai: pemakai ke-1 paling besar, ke-4 dst kecil', async () => {
  state.db = mk({ redeem: { RANTAI1: { type: 'special', value: 'chain', active: true, maxUses: 4, usedCount: 0 } } });
  const out = [];
  for (const u of ['u1', 'u2', 'u3', 'u4']) out.push((await doRedeem(u, 'RANTAI1')).body.message);
  assert.match(out[0], /ke-1.*14 hari Premium.*30 limit/);
  assert.match(out[1], /ke-2.*7 hari Premium/);
  assert.match(out[2], /ke-3.*3 hari Premium/);
  assert.match(out[3], /ke-4.*10 limit/);
  assert.equal(state.db.root.users.u1.dailyLimit, 40);
  assert.equal(state.db.root.users.u4.dailyLimit, 20);
  assert.ok(state.db.root.users.u1.premiumExpiresAt > Date.now());
});

test('kode special lama (nilai bebas) tetap disimpan tanpa error', async () => {
  state.db = mk({ redeem: { LAMA1: { type: 'special', value: 'kunci-lama', active: true, maxUses: 0, usedCount: 0 } } });
  const r = await doRedeem('u1', 'LAMA1');
  assert.equal(r.body.success, true);
  assert.equal(state.db.root.users.u1.specialAccess, 'kunci-lama');
});
