const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let geminiText = null;
const state = install({
  axiosPost: async () => (geminiText === null ? { status: 500, data: {} } : { status: 200, data: { candidates: [{ content: { parts: [{ text: geminiText }] } }] } }),
});
const level = require('../server/services/levelService');
const comm = require('../server/services/communityService');
const cc = require('../server/controllers/communityController');
const chatCtrl = require('../server/controllers/chatController');

const fresh = (extra) => {
  state.db = new FakeDb(Object.assign({ users: { u1: { name: 'Hanz', username: 'hanz', role: 'owner' }, u2: { name: 'Budi', username: 'budi', role: 'user' }, u3: { name: 'Siti', username: 'siti', role: 'admin' }, u4: { name: 'Rio', username: 'rio', role: 'user' } }, usernames: { hanz: { uid: 'u1' }, budi: { uid: 'u2' }, siti: { uid: 'u3' }, rio: { uid: 'u4' } } }, extra));
  level._resetCache();
  return state.db;
};
const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };
const U = (uid, role = 'user') => ({ uid, role, name: uid });

test('level: kurva XP, batas MAX, progres', () => {
  assert.equal(level.xpFor(1), 0); assert.equal(level.xpFor(2), 25); assert.equal(level.levelOfXp(0), 1); assert.equal(level.levelOfXp(24), 1); assert.equal(level.levelOfXp(25), 2);
  assert.equal(level.levelOfXp(1e9), 100);
  const p = level.progress(40); assert.equal(p.level, 2); assert.equal(p.cur, 15); assert.equal(p.need, 75); assert.equal(p.pct, 20);
  assert.equal(level.progress(level.xpFor(100)).max, true);
  assert.equal(level.effectiveLevel('owner', 0), 100); assert.equal(level.effectiveLevel('user', 25), 2);
});

test('award: chat cooldown 30 dtk + batas harian; gen & visit; bonus tak dibatasi', async () => {
  const db = fresh();
  let r = await level.award(db, 'u2', 'chat'); assert.equal(r.gained, 2);
  r = await level.award(db, 'u2', 'chat'); assert.equal(r.gained, 0, 'cooldown');
  db.root.userXp.u2.ct = 0;
  for (let i = 0; i < 60; i++) { db.root.userXp.u2.ct = 0; await level.award(db, 'u2', 'chat'); }
  assert.equal(db.root.userXp.u2.dc, 100, 'batas chat 100/hari');
  r = await level.award(db, 'u2', 'visit'); assert.equal(r.gained, 10);
  r = await level.award(db, 'u2', 'visit'); assert.equal(r.gained, 0, 'visit sekali sehari');
  for (let i = 0; i < 12; i++) await level.award(db, 'u2', 'gen');
  assert.equal(db.root.userXp.u2.dg, 150, 'batas gen 150/hari');
  r = await level.award(db, 'u2', 'bonus', { amount: 40 }); assert.equal(r.gained, 40);
  r = await level.award(db, 'u2', 'bonus', { amount: 99999 }); assert.equal(r.gained, 500, 'bonus maks 500');
  assert.equal((await level.award(db, 'u2', 'xxx')).gained, 0);
  const wk = level.weekInfo().key;
  assert.equal(db.root.weeklyXp[wk].u2, db.root.userXp.u2.xp, 'XP mingguan ikut bertambah');
});

test('award: pergantian hari mereset batas harian; owner tidak masuk peringkat mingguan', async () => {
  const db = fresh({ userXp: { u2: { xp: 10, day: '2000-01-01', dc: 100, dg: 150, dv: 10, ct: 0 } } });
  assert.equal((await level.award(db, 'u2', 'chat')).gained, 2);
  assert.equal(db.root.userXp.u2.day, level.dayKey());
  await level.award(db, 'u1', 'visit', { role: 'owner' });
  assert.ok(db.root.userXp.u1.xp > 0);
  assert.equal(((db.root.weeklyXp || {})[level.weekInfo().key] || {}).u1, undefined, 'owner tidak dihitung di peringkat');
});

test('award: naik level terdeteksi', async () => {
  const db = fresh({ userXp: { u2: { xp: 24 } } });
  const r = await level.award(db, 'u2', 'bonus', { amount: 5 });
  assert.equal(r.level, 2); assert.equal(r.leveled, true);
});

test('minggu: berganti Senin 00:00 WIB', () => {
  const w = level.weekInfo(Date.UTC(2026, 11, 6, 20, 0)); // Minggu 6 Des 2026 20:00 UTC = Senin 7 Des 03:00 WIB
  assert.equal(w.key, '2026-12-07');
  const w2 = level.weekInfo(Date.UTC(2026, 11, 6, 16, 59)); // Minggu 23:59 WIB
  assert.equal(w2.key, '2026-11-30');
  assert.equal(w2.endsAt, Date.UTC(2026, 11, 6, 17, 0));
});

test('setLevel oleh owner; owner target ditolak; owner selalu MAX', async () => {
  const db = fresh();
  let r = await call(cc.setUserLevel, { user: U('u1', 'owner'), body: { username: 'budi', level: 50 } });
  assert.equal(r.body.success, true); assert.equal(db.root.userXp.u2.xp, level.xpFor(50));
  assert.equal((await level.getStats(db, 'u2', 'user')).level, 50);
  r = await call(cc.setUserLevel, { user: U('u1', 'owner'), body: { username: 'budi', level: 101 } }); assert.equal(r.statusCode, 400);
  r = await call(cc.setUserLevel, { user: U('u1', 'owner'), body: { username: 'hanz', level: 5 } }); assert.equal(r.statusCode, 400);
  r = await call(cc.setUserLevel, { user: U('u1', 'owner'), body: { username: 'tidakada', level: 5 } }); assert.equal(r.statusCode, 404);
  assert.equal((await level.getStats(db, 'u1', 'owner')).level, 100);
  r = await call(cc.lookupLevel, { user: U('u1', 'owner'), query: { q: '@budi' } }); assert.equal(r.body.data.stats.level, 50);
});

test('frame & tema: terkunci sesuai level, level turun = kembali ke default', async () => {
  const db = fresh({ userXp: { u2: { xp: level.xpFor(10) } } });
  await level.setCosmetics(db, 'u2', 'user', { frame: 'mint', theme: 'sunset' });
  assert.equal((await level.getStats(db, 'u2', 'user')).frame, 'mint');
  await assert.rejects(level.setCosmetics(db, 'u2', 'user', { frame: 'gold' }), /Level 25/);
  await assert.rejects(level.setCosmetics(db, 'u2', 'user', { frame: 'nope' }), /tidak dikenal/);
  await assert.rejects(level.setCosmetics(db, 'u2', 'user', {}), /Tidak ada/);
  await level.setLevel(db, 'u2', 2);
  const s = await level.getStats(db, 'u2', 'user'); assert.equal(s.frame, 'none'); assert.equal(s.theme, 'default');
  await level.setCosmetics(db, 'u1', 'owner', { frame: 'fire', theme: 'inferno' });
  assert.equal((await level.getStats(db, 'u1', 'owner')).frame, 'fire');
});

test('leaderboard: urut XP, posisi sendiri, juara minggu lalu', async () => {
  const wk = level.weekInfo();
  const db = fresh({ weeklyXp: { [wk.key]: { u2: 30, u3: 90, u4: 60 }, [wk.prevKey]: { u4: 500, u2: 100 } }, userXp: { u3: { xp: level.xpFor(25), frame: 'gold' } } });
  const r = await call(cc.getLeaderboard, { user: U('u2'), query: {} });
  const d = r.body.data;
  assert.deepEqual(d.top.map((x) => x.uid), ['u3', 'u4', 'u2']);
  assert.equal(d.me.rank, 3); assert.equal(d.me.xp, 30);
  assert.equal(d.top[0].frame, 'gold'); assert.equal(d.top[0].level, 25);
  assert.deepEqual(d.lastWeek.map((x) => x.uid), ['u4', 'u2']);
  const none = await level.leaderboard(db, 'u1');
  assert.equal(none.me.rank, null);
});

test('chat: pesan dicap level & frame, XP bertambah; owner = MAX', async () => {
  const db = fresh({ userXp: { u2: { xp: level.xpFor(12), frame: 'rose' } } });
  let r = await call(chatCtrl.sendMessage, { user: U('u2'), body: { text: 'halo semua', room: 'umum' }, query: {}, headers: {} });
  assert.equal(r.body.success, true);
  const msgs = Object.values(db.root.chat.messages);
  assert.equal(msgs[0].lv, 12); assert.equal(msgs[0].fr, 'rose');
  assert.equal(r.body.data.xp.gained, 2);
  r = await call(chatCtrl.sendMessage, { user: U('u1', 'owner'), body: { text: 'owner di sini', room: 'umum' }, query: {}, headers: {} });
  assert.equal(Object.values(db.root.chat.messages).find((m) => m.uid === 'u1').lv, 100);
});

// ─── Giveaway ───
const T = { room: 'umum' };
const mk = async (db, over) => (await call(cc.createGiveaway, { user: U('u3', 'admin'), body: Object.assign({ room: 'umum', prize: 'Premium 7 hari', winners: 2, minutes: 10, minLv: 0 }, over) }));

test('giveaway: hanya admin+, validasi isian', async () => {
  const db = fresh();
  assert.equal((await call(cc.createGiveaway, { user: U('u2'), body: { room: 'umum', prize: 'x', winners: 1, minutes: 5 } })).statusCode, 403);
  assert.equal((await mk(db, { prize: '' })).statusCode, 400);
  assert.equal((await mk(db, { winners: 11 })).statusCode, 400);
  assert.equal((await mk(db, { minutes: 0 })).statusCode, 400);
  assert.equal((await mk(db, { minutes: 1441 })).statusCode, 400);
  assert.equal((await mk(db, { minLv: 101 })).statusCode, 400);
  const r = await mk(db); assert.equal(r.body.success, true);
  const m = db.root.chat.messages[r.body.data.id]; assert.equal(m.gv.w, 2); assert.equal(m.gv.n, 0);
});

test('giveaway: ikut sekali, level minimal, pembuat tidak ikut, setelah waktu habis ditolak', async () => {
  const db = fresh({ userXp: { u4: { xp: level.xpFor(5) } } });
  const id = (await mk(db, { minLv: 3 })).body.data.id;
  const join = (uid, role = 'user') => call(cc.joinGiveaway, { user: U(uid, role), body: { id, room: 'umum' } });
  assert.equal((await join('u2')).statusCode, 403, 'level 1 < 3');
  assert.equal((await join('u4')).body.data.joined, true);
  assert.equal((await join('u4')).body.data.already, true);
  assert.equal(db.root.chat.messages[id].gv.n, 1, 'hitungan tidak ganda');
  assert.equal((await join('u3', 'admin')).statusCode, 403, 'pembuat');
  assert.equal((await join('u1', 'owner')).body.data.joined, true, 'owner tidak terkena level minimal');
  db.root.chat.messages[id].gv.endsAt = Date.now() - 1;
  assert.equal((await join('u4')).statusCode, 409);
  assert.equal((await call(cc.joinGiveaway, { user: U('u2'), body: { id, room: 'umum' } })).statusCode, 409);
  assert.ok(db.root.chatMine.u4[id], 'tercatat di chatMine');
});

test('giveaway: finish hanya setelah selesai, pemenang unik sesuai jumlah, XP & notif, tidak bisa dua kali', async () => {
  const db = fresh();
  const id = (await mk(db, { winners: 2 })).body.data.id;
  for (const u of ['u1', 'u2', 'u4']) await call(cc.joinGiveaway, { user: U(u, u === 'u1' ? 'owner' : 'user'), body: { id, room: 'umum' } });
  const fin = (user, extra) => call(cc.finishGiveaway, { user, body: Object.assign({ id, room: 'umum' }, extra) });
  assert.equal((await fin(U('u2'))).statusCode, 409, 'belum berakhir');
  assert.equal((await fin(U('u2'), { force: true })).statusCode, 403, 'bukan pembuat/owner');
  db.root.chat.messages[id].gv.endsAt = Date.now() - 1;
  const r = await fin(U('u2'));
  const won = r.body.data.won;
  assert.equal(won.length, 2); assert.equal(new Set(won.map((w) => w.uid)).size, 2);
  won.forEach((w) => { assert.ok(db.root.userXp[w.uid].xp >= comm.GV_WIN_XP); assert.ok(Object.values(db.root.chatMentions[w.uid])[0].text.includes('Premium 7 hari')); });
  assert.equal(db.root.chat.messages[id].gv.done, true);
  const again = await fin(U('u4')); assert.equal(again.body.data.already, true);
  assert.equal(Object.values(db.root.chatMentions).flatMap((x) => Object.keys(x)).length, 2, 'notifikasi tidak ganda');
});

test('giveaway: pemenang tidak lebih banyak dari peserta; tanpa peserta = tanpa pemenang; batal oleh owner', async () => {
  const db = fresh();
  const id1 = (await mk(db, { winners: 5 })).body.data.id;
  await call(cc.joinGiveaway, { user: U('u2'), body: { id: id1, room: 'umum' } });
  db.root.chat.messages[id1].gv.endsAt = 1;
  assert.equal((await call(cc.finishGiveaway, { user: U('u2'), body: { id: id1, room: 'umum' } })).body.data.won.length, 1);
  const id2 = (await mk(db)).body.data.id; db.root.chat.messages[id2].gv.endsAt = 1;
  assert.deepEqual((await call(cc.finishGiveaway, { user: U('u2'), body: { id: id2, room: 'umum' } })).body.data.won, []);
  const id3 = (await mk(db)).body.data.id;
  assert.equal((await call(cc.finishGiveaway, { user: U('u1', 'owner'), body: { id: id3, room: 'umum', cancel: true } })).body.data.cancel, true);
  assert.equal((await call(cc.joinGiveaway, { user: U('u2'), body: { id: id3, room: 'umum' } })).statusCode, 409);
});

// ─── Kuis ───
const goodJson = JSON.stringify({ q: 'Ibukota Prancis?', opts: ['Paris', 'Roma', 'Madrid', 'Berlin'], a: 0, e: 'Paris.' });

test('kuis: parse JSON AI (pagar kode, nama field lain) dan tolak yang rusak', () => {
  assert.equal(comm.parseQuizJson('```json\n' + goodJson + '\n```').a, 0);
  assert.equal(comm.parseQuizJson('Berikut: ' + goodJson).q, 'Ibukota Prancis?');
  assert.equal(comm.parseQuizJson(JSON.stringify({ question: 'Q?', options: ['a', 'b', 'c', 'd'], answer: 2, explanation: 'x' })).a, 2);
  for (const bad of ['', 'bukan json', JSON.stringify({ q: 'x', opts: ['a', 'b', 'c'], a: 0 }), JSON.stringify({ q: 'x', opts: ['a', 'a', 'b', 'c'], a: 0 }), JSON.stringify({ q: 'x', opts: ['a', 'b', 'c', 'd'], a: 4 }), JSON.stringify({ q: '', opts: ['a', 'b', 'c', 'd'], a: 1 })]) assert.equal(comm.parseQuizJson(bad), null, bad);
});

test('kuis: pengaturan dibersihkan; kuis harian terkirim sekali, jam diperhatikan, kunci tak ada di pesan', async () => {
  const db = fresh({ system: { quiz: { enabled: true, hour: 0, room: 'umum', reward: 25, useAi: true } } });
  process.env.GEMINI_API_KEY = 'k'; geminiText = goodJson;
  const r1 = await call(cc.tick, { user: U('u2') }); assert.equal(r1.body.data.posted, true); assert.equal(r1.body.data.src, 'ai');
  const m = Object.values(db.root.chat.messages)[0];
  assert.equal(m.qz.q, 'Ibukota Prancis?'); assert.equal(m.qz.r, 25); assert.equal(m.qz.a, undefined, 'jawaban tidak dikirim ke klien');
  assert.ok(db.root.chatQuizKey[Object.keys(db.root.chat.messages)[0]]);
  assert.equal(m.role, 'ai');
  const again = await comm.maybePostDaily(db, { http: { post: async () => ({ status: 500, data: {} }) }, key: 'k', model: 'm', aiIdent: { name: 'Kuis AM', username: 'asisten' } });
  assert.equal(again.reason, 'done');
  const early = fresh({ system: { quiz: { enabled: true, hour: 23 } } });
  const e = await comm.maybePostDaily(early, { http: null, aiIdent: { name: 'K', username: 'k' }, now: Date.UTC(2026, 11, 7, 2, 0) });
  assert.equal(e.reason, 'early');
  const off = fresh({ system: { quiz: { enabled: false } } });
  assert.equal((await comm.maybePostDaily(off, {})).reason, 'off');
  delete process.env.GEMINI_API_KEY;
});

test('kuis: AI gagal / duplikat -> pakai bank soal; riwayat mencegah pengulangan', async () => {
  const db = fresh();
  geminiText = null;
  const s = comm.quizSettings({ enabled: true, useAi: true });
  const q1 = await comm.makeQuestion(db, s, { http: require('axios'), key: 'k', model: 'm' });
  assert.equal(q1.src, 'bank'); assert.ok(comm.validQuestion(q1));
  geminiText = goodJson;
  await db.ref(`system/quizHistory/${comm.qHash('Ibukota Prancis?')}`).set(1);
  const q2 = await comm.makeQuestion(db, s, { http: require('axios'), key: 'k', model: 'm' });
  assert.equal(q2.src, 'bank', 'duplikat ditolak');
  const noai = await comm.makeQuestion(db, comm.quizSettings({ useAi: false }), { http: require('axios'), key: 'k', model: 'm' });
  assert.equal(noai.src, 'bank');
});

test('kuis: jawab sekali, benar dapat XP, salah tidak; hitung & mine; jendela 24 jam', async () => {
  const db = fresh({ system: { quiz: { enabled: true, hour: 0, reward: 20 } } });
  process.env.GEMINI_API_KEY = 'k'; geminiText = goodJson;
  await cc.runDaily(); delete process.env.GEMINI_API_KEY;
  const id = Object.keys(db.root.chat.messages)[0];
  const ans = (uid, opt) => call(cc.answerQuiz, { user: U(uid), body: { id, room: 'umum', opt } });
  let r = await ans('u2', 0); assert.equal(r.body.data.ok, true); assert.equal(r.body.data.xp, 20); assert.equal(r.body.data.correct, 0);
  assert.equal((await ans('u2', 1)).statusCode, 409, 'tidak bisa dua kali');
  r = await ans('u4', 2); assert.equal(r.body.data.ok, false); assert.equal(r.body.data.xp, 0); assert.equal(r.body.data.correct, 0);
  assert.equal(db.root.chat.messages[id].qz.n, 2); assert.equal(db.root.chat.messages[id].qz.c, 1);
  assert.equal((await ans('u1', 9)).statusCode, 400);
  const mine = (await call(cc.getMine, { user: U('u4') })).body.data;
  assert.equal(mine[id].t, 'qz'); assert.equal(mine[id].ok, false); assert.equal(mine[id].c, 0);
  db.root.chat.messages[id].ts = Date.now() - 25 * 3600 * 1000;
  assert.equal((await ans('u3', 0)).statusCode, 409, 'sudah ditutup');
});

test('owner: pengaturan kuis tersimpan & dibersihkan; kirim manual boleh berkali-kali', async () => {
  const db = fresh();
  let r = await call(cc.putQuiz, { user: U('u1', 'owner'), body: { enabled: true, hour: 99, room: 'ngawur', reward: -5, topic: '  teknologi  ', useAi: false } });
  assert.deepEqual(r.body.data, { enabled: true, hour: 23, room: 'umum', reward: 0, useAi: false, topic: 'teknologi' });
  const q1 = await call(cc.quizNow, { user: U('u1', 'owner') }); assert.equal(q1.body.data.posted, true);
  const q2 = await call(cc.quizNow, { user: U('u1', 'owner') }); assert.equal(q2.body.data.posted, true);
  assert.equal(Object.keys(db.root.chat.messages).length, 2);
  assert.equal(db.root.system.quizState.day, undefined, 'manual tidak memakai jatah harian');
  r = await call(cc.getCommunity, { user: U('u1', 'owner') });
  assert.equal(r.body.data.quiz.enabled, true); assert.ok(r.body.data.rooms.includes('umum'));
});
