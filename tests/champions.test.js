const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install } = require('./helpers');

const state = install({});
const level = require('../server/services/levelService');
const wp = require('../server/services/weeklyPrizeService');
const limit = require('../server/services/limitService');
const D = 86400000;

function seed(extra = {}) {
  const wk = level.weekInfo();
  const users = {
    a: { name: 'Aa', username: 'aa', role: 'user', dailyLimit: 20 }, b: { name: 'Bb', username: 'bb', role: 'user' },
    c: { name: 'Cc', username: 'cc', role: 'user' }, d: { name: 'Dd', username: 'dd', role: 'premium', premiumExpiresAt: Date.now() + 2 * D },
    e: { name: 'Ee', username: 'ee', role: 'user' }, o: { name: 'Ow', username: 'ow', role: 'owner' }, x: { name: 'Xx', username: 'xx', role: 'user', status: 'banned' },
  };
  return { wk, db: new FakeDb(Object.assign({ users, weeklyXp: { [wk.prevKey]: { o: 900, x: 800, a: 500, b: 400, c: 300, d: 200, e: 100 } } }, extra)) };
}

test('hadiah juara 1-4: owner & banned dilewati, hadiah sesuai peringkat, tidak dibayar dua kali', async () => {
  const { wk, db } = seed(); state.db = db;
  const r = await wp.settle(db, wk.prevKey);
  assert.deepEqual(r.map((x) => x.uid), ['a', 'b', 'c', 'd']);
  const u = db.root.users;
  assert.equal(u.a.role, 'premium'); assert.ok(u.a.premiumExpiresAt > Date.now() + 13 * D);
  assert.ok(u.a.unlimitedUntil > Date.now() + 2.9 * D);
  assert.ok(u.a.dailyLimit >= 50);                      // 20 + 30 (+ kotak jika limit)
  assert.equal(u.a.cw, 1);
  assert.equal(u.b.dailyLimit >= 20 + 10 - 10, true);
  assert.ok(u.c.premiumExpiresAt > Date.now() + 6 * D);
  assert.ok(u.d.premiumExpiresAt > Date.now() + 4.9 * D);   // sisa 2 hari + 3
  assert.equal(await wp.settle(db, wk.prevKey), null);
  assert.equal(db.root.system.hallOfFame[wk.prevKey][1].uid, 'a');
  assert.equal(db.root.system.champions.current.ranks.length, 4);
});

test('juara aktif: frame khusus, frame raja ditolak non-juara, kedaluwarsa otomatis', async () => {
  const { wk, db } = seed(); state.db = db;
  await wp.settle(db, wk.prevKey); level.forgetChampions(); level._resetCache();
  assert.equal(await level.championRank(db, 'a'), 1);
  assert.equal(await level.championRank(db, 'e'), 0);
  const st = await level.chatStamp(db, 'a', 'premium');
  assert.equal(st.ch, 1);
  const c = await level.setCosmetics(db, 'a', 'premium', { frame: 'raja' });
  assert.equal(c.frame, 'raja');
  await assert.rejects(() => level.setCosmetics(db, 'e', 'user', { frame: 'raja' }));
  await db.ref('system/champions/current/until').set(Date.now() - 1000); level.forgetChampions();
  assert.equal(await level.championRank(db, 'a'), 0);
});

test('Raja: pesan 1 kalimat, lagu harus dari playlist, siaran sekali + pin 24 jam; non-Raja ditolak', async () => {
  const { wk, db } = seed({ system: { backsoundPlaylist: [{ title: 'Lagu A', url: '/api/public/song/aaaaaaaaaaaaaaaa', cat: '' }] } }); state.db = db;
  await wp.settle(db, wk.prevKey); level.forgetChampions();
  assert.equal(await wp.setKingMessage(db, 'a', '  halo\n\n dunia  '), 'halo dunia');
  await assert.rejects(() => wp.setKingMessage(db, 'b', 'x'), /Raja/);
  await assert.rejects(() => wp.setKingSong(db, 'a', '/x.mp3'), /playlist/);
  const s = await wp.setKingSong(db, 'a', '/api/public/song/aaaaaaaaaaaaaaaa');
  assert.equal(s.title, 'Lagu A');
  await wp.kingBroadcast(db, 'a', 'Selamat pagi semua');
  await assert.rejects(() => wp.kingBroadcast(db, 'a', 'lagi'), /sudah dipakai/);
  const pin = db.root.chat.pins.umum.champ;
  assert.ok(pin.exp > Date.now() + 23 * 3600e3);
  const ov = await wp.overview(db);
  assert.equal(ov.current.message, 'halo dunia'); assert.equal(ov.hall.length, 1);
});

test('juara bertahan, gelar kemenangan, dan kotak misterius', async () => {
  assert.equal(wp.streakBonus(1), 0); assert.equal(wp.streakBonus(2), 7); assert.equal(wp.streakBonus(3), 14); assert.equal(wp.streakBonus(9), 21);
  assert.deepEqual(wp.pickBox('big', () => 0), { limit: 50 });
  assert.deepEqual(wp.pickBox('big', () => 0.99), { unl: 7 });
  const { wk, db } = seed({ system: { champStreak: { uid: 'a', n: 1, week: new Date(Date.parse(level.weekInfo().prevKey) - 7 * D).toISOString().slice(0, 10) } } });
  state.db = db;
  await db.ref('users/a/cw').set(9);
  await wp.settle(db, wk.prevKey);
  assert.equal(db.root.system.champStreak.n, 2);
  assert.equal(db.root.users.a.cw, 10);
  assert.ok(db.root.users.a.premiumExpiresAt > Date.now() + 360 * D);   // Legenda 10x: +1 tahun
  assert.equal(level.winTier(10), 10); assert.equal(level.winTier(4), 3); assert.equal(level.winTier(2), 0);
});

test('Limit Tak Terbatas sementara berlaku lalu habis; Jam Emas Minggu 21-24 WIB x1.5', async () => {
  assert.ok(limit.isUnlimited({ role: 'user', unlimitedUntil: Date.now() + 1000 }));
  assert.ok(!limit.isUnlimited({ role: 'user', unlimitedUntil: Date.now() - 1000 }));
  const sun22 = Date.parse('2026-12-27T15:00:00Z');      // Minggu 22:00 WIB
  const sun20 = Date.parse('2026-12-27T13:00:00Z');
  assert.ok(level.goldenHour(sun22)); assert.ok(!level.goldenHour(sun20));
  assert.ok(!level.goldenHour(Date.parse('2026-12-28T15:00:00Z')));
  state.db = new FakeDb({ users: { u: { role: 'user' } } });
  const a = await level.award(state.db, 'u', 'gen', { role: 'user', now: sun22 });
  const b = await level.award(state.db, 'u', 'visit', { role: 'user', now: sun20 });
  assert.equal(a.gained, 23);   // 15 x 1.5 dibulatkan
  assert.ok(b.gained > 0);
});

test('jackpot Juara 1: peluang menumpuk 5% per minggu, kena = hadiah besar & reset', async () => {
  let { wk, db } = seed(); state.db = db;
  let r = await wp.settle(db, wk.prevKey, Date.now(), () => 0.99);       // tidak kena
  assert.equal(r[0].jackpot, false);
  assert.equal(db.root.system.jackpot.chance, 10);
  ({ wk, db } = seed({ system: { jackpot: { chance: 10 } } })); state.db = db;
  r = await wp.settle(db, wk.prevKey, Date.now(), () => 0.05);           // 5 < 10 -> kena
  assert.equal(r[0].jackpot, true);
  assert.ok(db.root.users.a.premiumExpiresAt > Date.now() + 70 * D);
  assert.ok(db.root.users.a.unlimitedUntil > Date.now() + 32 * D);
  assert.equal(db.root.system.jackpot.chance, 5);
  assert.equal(db.root.system.jackpot.lastWin.uid, 'a');
  ({ wk, db } = seed({ system: { jackpot: { chance: 50 } } })); state.db = db;
  await wp.settle(db, wk.prevKey, Date.now(), () => 0.99);
  assert.equal(db.root.system.jackpot.chance, 50);                        // maksimal 50%
});

test('bot leaderboard: top 10 minggu ini tanpa data sensitif', async () => {
  const wk = level.weekInfo();
  const db = new FakeDb({ users: { a: { name: 'Aa', username: 'aa', role: 'user' }, b: { name: 'Bb', username: 'bb', role: 'user' } }, weeklyXp: { [wk.key]: { a: 50, b: 80 } } });
  state.db = db; level._resetCache && level._resetCache();
  const res = require('./helpers').mockRes();
  await require('../server/controllers/botController').leaderboard({}, res);
  const d = res.body.data;
  assert.equal(d.week, wk.key);
  assert.deepEqual(d.top.map((r) => [r.rank, r.username, r.xp]), [[1, 'bb', 80], [2, 'aa', 50]]);
  assert.deepEqual(Object.keys(d.top[0]).sort(), ['level', 'name', 'rank', 'username', 'xp']);
});
