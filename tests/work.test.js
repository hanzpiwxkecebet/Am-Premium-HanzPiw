const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const work = require('../server/services/workService');
const admin = require('../server/controllers/adminController');
const wc = require('../server/controllers/workController');

const today = work.dayKey();
const seed = () => new FakeDb({
  users: {
    a1: { role: 'admin', name: 'Ani', username: 'ani' },
    a2: { role: 'moderator', name: 'Budi', username: 'budi' },
    a3: { role: 'admin', name: 'Cici', username: 'cici', status: 'suspended' },
    o1: { role: 'owner', name: 'Owner', username: 'own' },
    u1: { role: 'user', name: 'User', username: 'usr' },
  },
});
const reqOf = (uid, role, body = {}, params = {}) => ({ user: { uid, role }, body, params, query: {} });

test('target: default, simpan, dan validasi', async () => {
  state.db = seed();
  assert.deepEqual(await work.getTarget(), work.DEFAULT_TARGET);
  assert.ok((await work.setTarget({ email: -1, song: 1, request: 1 })).error);
  assert.ok((await work.setTarget({ email: 1.5, song: 1, request: 1 })).error);
  const r = await work.setTarget({ email: 10, song: 0, request: 4 });
  assert.deepEqual(r.target, { email: 10, song: 0, request: 4 });
  assert.deepEqual(await work.getTarget(), { email: 10, song: 0, request: 4 });
});

test('tambah email bulk dihitung ke admin (owner ikut dihitung, user biasa tidak), email dicap addedBy', async () => {
  state.db = seed();
  const res = mockRes();
  await admin.addEmail(reqOf('a1', 'admin', { emails: 'a@x.com\nb@x.com\nc@x.com\na@x.com' }), res);
  assert.equal(res.statusCode, 201);
  assert.equal(state.db.root.adminWork[today].a1.email, 3);
  assert.ok(Object.values(state.db.root.emails).every((e) => e.addedBy === 'a1'));
  await admin.addEmail(reqOf('o1', 'owner', { emails: 'o@x.com' }), mockRes());
  assert.equal(state.db.root.adminWork[today].o1.email, 1);
  await work.credit('u1', 'user', 'email', 5);
  assert.equal(state.db.root.adminWork[today].u1, undefined);
});

test('papan: persentase, peringkat, suspended tidak ikut, owner ikut', async () => {
  state.db = seed();
  await work.setTarget({ email: 10, song: 2, request: 0 });
  await work.credit('a1', 'admin', 'email', 10);
  await work.credit('a1', 'admin', 'song', 1);
  await work.credit('a2', 'moderator', 'email', 5);
  const b = await work.board('a2', 'moderator');
  assert.deepEqual(b.board.map((r) => r.uid), ['a1', 'a2', 'o1']);
  assert.equal(b.board[0].pct, 75); // (10/10 + 1/2) / 2
  assert.equal(b.board[1].pct, 25); // (5/10 + 0/2) / 2
  assert.equal(b.me.rank, 2);
  assert.equal(b.me.today.email, 5);
  assert.equal(b.canTarget, false);
  assert.equal((await work.board('o1', 'owner')).canTarget, true);
});

test('antrean: request lagu digabung kalau sama, ambil -> selesai dihitung ke yang menyelesaikan', async () => {
  state.db = seed();
  const a = await work.enqueue({ type: 'song', title: 'Lagu A', uid: 'u1', username: 'usr', key: 'song:lagu a|' });
  const b = await work.enqueue({ type: 'song', title: 'Lagu A', uid: 'u1', username: 'usr', key: 'song:lagu a|' });
  assert.equal(b.merged, true);
  assert.equal(state.db.root.workQueue[a.id].count, 2);
  const actor1 = { uid: 'a1', role: 'admin', name: 'Ani' }, actor2 = { uid: 'a2', role: 'moderator', name: 'Budi' };
  assert.ok((await work.take(a.id, actor1)).ok);
  assert.equal((await work.take(a.id, actor2)).code, 409);          // sudah diambil orang lain
  assert.equal((await work.finish(a.id, actor2)).code, 403);        // moderator tidak boleh menyelesaikan punya orang
  assert.equal((await work.release(a.id, actor2)).code, 403);
  assert.ok((await work.finish(a.id, actor1)).ok);
  assert.equal(state.db.root.adminWork[today].a1.request, 1);
  assert.equal((await work.finish(a.id, actor1)).code, 409);        // tidak bisa dua kali
  // item selesai boleh dibuat lagi sebagai antrean baru
  const c = await work.enqueue({ type: 'song', title: 'Lagu A', uid: 'u1', username: 'usr', key: 'song:lagu a|' });
  assert.equal(c.merged, false);
});

test('laporan email: selesai + nonaktifkan mengubah status email', async () => {
  state.db = seed();
  state.db.root.emails = { e1: { email: 'bad@x.com', status: 'in_use', authorized: true, lockedBy: 'u1' } };
  const q = await work.enqueue({ type: 'email', title: 'bad@x.com', uid: 'u1', username: 'usr', key: 'email:e1', emailId: 'e1' });
  const actor = { uid: 'a1', role: 'admin', name: 'Ani' };
  const r = await work.finish(q.id, actor, { disableEmail: true });
  assert.equal(r.disabled, true);
  assert.equal(state.db.root.emails.e1.status, 'disabled');
  assert.ok(!state.db.root.emails.e1.lockedBy);
});

test('controller: ambil, selesai, target (hanya lewat service) dan board', async () => {
  state.db = seed();
  const q = await work.enqueue({ type: 'song', title: 'X', uid: 'u1', username: 'usr', key: 'song:x|' });
  let res = mockRes();
  await wc.take(reqOf('a1', 'admin', {}, { id: q.id }), res);
  assert.equal(res.body.success, true);
  res = mockRes();
  await wc.take(reqOf('a2', 'moderator', {}, { id: q.id }), res);
  assert.equal(res.statusCode, 409);
  res = mockRes();
  await wc.done(reqOf('a1', 'admin', {}, { id: q.id }), res);
  assert.equal(res.body.success, true);
  res = mockRes();
  await wc.get(reqOf('a1', 'admin'), res);
  assert.equal(res.body.data.me.today.request, 1);
  res = mockRes();
  await wc.putTarget(reqOf('o1', 'owner', { email: 5, song: 5, request: 5 }), res);
  assert.equal(res.body.success, true);
  res = mockRes();
  await wc.putTarget(reqOf('o1', 'owner', { email: 'x', song: 5, request: 5 }), res);
  assert.equal(res.statusCode, 400);
});

test('akses: Papan Kerja terbuka untuk semua staf (juga yang menu-nya diatur manual), user biasa tidak', () => {
  const access = require('../server/services/accessService');
  assert.equal(access.effective('moderator').work, true);
  assert.equal(access.effective('admin', { emails: true }).work, true);
  assert.equal(access.effective('admin', { emails: true, work: false }).work, false);
  assert.equal(access.effective('user').work, false);
  assert.equal(access.effective('righthand').work, true);
});

test('lapor email dari riwayat: masuk antrean, tidak bisa dua kali, status success ditolak', async () => {
  state.db = seed();
  state.db.root.emails = { e1: { email: 'bad@x.com', status: 'in_use', authorized: true } };
  state.db.root.usage = { u1: {
    'req-001': { status: 'failed', sysEmailId: 'e1', createdAt: 1 },
    'req-002': { status: 'success', sysEmailId: 'e1', createdAt: 2 },
    'req-003': { status: 'failed', createdAt: 3 },
  } };
  const handler = require('../server/controllers/generatorController').reportEmail;
  const call = async (id) => { const res = mockRes(); await handler({ user: { uid: 'u1', role: 'user' }, body: { id } }, res); return res; };
  let r = await call('req-001');
  assert.equal(r.body.success, true);
  const items = Object.values(state.db.root.workQueue);
  assert.equal(items.length, 1);
  assert.equal(items[0].type, 'email'); assert.equal(items[0].emailId, 'e1'); assert.equal(items[0].title, 'bad@x.com');
  assert.equal((await call('req-001')).statusCode, 409);
  assert.equal((await call('req-002')).statusCode, 400);
  assert.equal((await call('req-003')).statusCode, 404);
  assert.equal((await call('zz')).statusCode, 400);
});

test('request lagu: masuk antrean, owner dikabari lewat Telegram & push', async () => {
  state.db = seed();
  const tg = require('../server/services/telegramService');
  const push = require('../server/services/pushService');
  const calls = { tg: [], push: [] };
  const o = { notify: tg.notify, configured: push.configured, sendToUser: push.sendToUser };
  tg.notify = async (kind, text) => { calls.tg.push({ kind, text }); return true; };
  push.configured = () => true;
  push.sendToUser = async (uid, p) => { calls.push.push({ uid, p }); return 1; };
  try {
    const { requestSong } = require('../server/controllers/songExtrasController');
    const res = mockRes();
    await requestSong({ user: { uid: 'u1', role: 'user' }, body: { title: 'Lagu Baru', artist: 'Penyanyi' } }, res);
    assert.equal(res.body.success, true);
    const q = Object.values(state.db.root.workQueue);
    assert.equal(q.length, 1); assert.equal(q[0].type, 'song'); assert.equal(q[0].title, 'Lagu Baru — Penyanyi');
    assert.equal(calls.tg.length, 1); assert.equal(calls.tg[0].kind, 'songRequest'); assert.match(calls.tg[0].text, /Lagu Baru — Penyanyi/);
    assert.deepEqual(calls.push.map((c) => c.uid), ['o1']);
    assert.equal(calls.push[0].p.url, '/work');
  } finally { Object.assign(tg, { notify: o.notify }); Object.assign(push, { configured: o.configured, sendToUser: o.sendToUser }); }
});

test('lagu baru di playlist (upload atau URL) dihitung ke admin yang menyimpan; lagu lama / hapus tidak', async () => {
  const song = require('../server/controllers/songController');
  assert.ok(song && !/workService/.test(String(song.finishUpload)));          // tidak dihitung ganda saat upload selesai
  const A = 'https://x.test/a.mp3', B = '/api/public/song/bbbb000000000002', C = 'https://x.test/c.mp3';
  state.db = seed();
  state.db.root.system = { backsoundPlaylist: [{ title: 'A', url: A }] };
  const save = async (list, uid = 'a1', role = 'righthand') => { const r = mockRes(); await admin.updateSystemSettings({ user: { uid, role }, body: { backsoundPlaylist: list } }, r); return r; };
  const owner = (list) => save(list, 'o1', 'owner');
  let r = await owner([{ title: 'A', url: A }, { title: 'B', url: B }, { title: 'C', url: C }]);
  assert.equal(r.body.success, true, JSON.stringify(r.body));
  assert.equal(state.db.root.adminWork[today].o1.song, 2);                      // owner ikut dihitung (B dan C baru)
  assert.equal(state.db.root.adminWork[today].r1, undefined);
  state.db.root.users.r1 = { role: 'righthand', name: 'Kanan', username: 'kanan' };
  const before = [{ title: 'A', url: A }, { title: 'B', url: B }, { title: 'C', url: C }];
  r = await save(before.concat([{ title: 'D', url: 'https://x.test/d.mp3' }, { title: 'E', url: 'https://x.test/e.mp3' }]), 'r1', 'righthand');
  assert.equal(r.statusCode, 200);
  assert.equal(state.db.root.adminWork[today].r1.song, 2);
  await save(before.concat([{ title: 'D', url: 'https://x.test/d.mp3' }]), 'r1', 'righthand');   // hanya mengurangi
  assert.equal(state.db.root.adminWork[today].r1.song, 2);
});
