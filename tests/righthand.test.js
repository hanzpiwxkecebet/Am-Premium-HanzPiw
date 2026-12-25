const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const access = require('../server/services/accessService');
const acct = require('../server/controllers/accountController');
const adminCtl = require('../server/controllers/adminController');
const colors = require('../server/controllers/roleColorController');
const act = require('../server/services/adminActivityService');
const bot = require('../server/controllers/botController');

test('tangan kanan: semua menu kecuali Danger Zone, tidak bisa dikurangi lewat menuAccess', () => {
  const e = access.effective('righthand', { overview: false });
  assert.equal(e.danger, false);
  assert.ok(access.MENU_IDS.filter((id) => id !== 'danger').every((id) => e[id] === true));
  assert.equal(access.effective('owner').danger, true);
  assert.ok(access.isStaffRole('righthand'));
  assert.ok(access.LEVEL.righthand > access.LEVEL.manager && access.LEVEL.righthand < access.LEVEL.owner);
});

test('tangan kanan: hanya owner yang bisa mengangkat; tangan kanan tidak bisa mengangkat sesama / owner', async () => {
  state.db = new FakeDb({ users: { t1abcdef: { username: 'tt', role: 'user' }, m1abcdef: { username: 'mm', role: 'manager' } } });
  let r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 't1abcdef' }, body: { role: 'righthand' }, user: { uid: 'o1abcdef', role: 'owner' } }, r);
  assert.equal(r.statusCode, 200); assert.equal(state.db.root.users.t1abcdef.role, 'righthand');
  r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 'm1abcdef' }, body: { role: 'righthand' }, user: { uid: 't1abcdef', role: 'righthand' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes();
  await adminCtl.updateUserRole({ params: { uid: 'm1abcdef' }, body: { role: 'admin' }, user: { uid: 't1abcdef', role: 'righthand' } }, r);
  assert.equal(r.statusCode, 200); // boleh mengelola role di bawahnya
});

test('warna role: simpan hex valid, tolak yang salah, kosong = bawaan; hanya owner/tangan kanan', async () => {
  state.db = new FakeDb({});
  let r = mockRes();
  await colors.put({ user: { uid: 'x', role: 'admin' }, body: { owner: '#112233' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'owner' }, body: { owner: 'merah' } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'owner' }, body: { owner: '#FF8800', righthand: '#00AAFF' } }, r);
  assert.deepEqual(r.body.data, { owner: '#ff8800', righthand: '#00aaff' });
  r = mockRes(); await colors.getPublic({}, Object.assign(r, { set() {} }));
  assert.equal(r.body.data.righthand, '#00aaff');
  r = mockRes(); await colors.put({ user: { uid: 'o', role: 'righthand' }, body: { owner: '' } }, r);
  assert.deepEqual(r.body.data, { righthand: '#00aaff' });
});

test('top admin: skor aksi x3 + pesan + hari login x5, hanya staf, periode', async () => {
  const today = act.dayKey(), old = act.dayKey(Date.now() - 20 * 86400000);
  state.db = new FakeDb({
    users: { a1abcdef: { name: 'Ani', username: 'ani', role: 'admin' }, b1abcdef: { name: 'Budi', username: 'budi', role: 'moderator' }, c1abcdef: { name: 'Cici', username: 'cici', role: 'user' } },
    adminActivity: {
      [today]: { a1abcdef: { act: 4, chat: 10, login: 1 }, b1abcdef: { act: 1, chat: 2, login: 1 }, c1abcdef: { act: 99 } },
      [old]: { b1abcdef: { act: 50, chat: 0, login: 1 } },
    },
  });
  let list = await act.ranking('week');
  assert.deepEqual(list.map((x) => x.username), ['ani', 'budi']); // cici bukan staf
  assert.equal(list[0].score, 4 * 3 + 10 + 5);
  assert.equal(list[1].score, 1 * 3 + 2 + 5);
  list = await act.ranking('month');
  assert.equal(list[0].username, 'budi'); // 51 aksi + 2 pesan + 2 hari login
  assert.equal(list[0].score, 51 * 3 + 2 + 10);
  // bump menghitung hanya staf, bot/system diabaikan
  await act.bump('a1abcdef', 'admin', 'act'); await act.bump('c1abcdef', 'user', 'act'); await act.bump('bot', 'owner', 'act');
  assert.equal(state.db.root.adminActivity[today].a1abcdef.act, 5);
  assert.equal(state.db.root.adminActivity[today].c1abcdef.act, 99);
  assert.ok(!state.db.root.adminActivity[today].bot);
});

test('top admin WA: bot kirim daftar, dibersihkan & disimpan', async () => {
  state.db = new FakeDb({});
  const r = mockRes();
  await bot.putWaAdmins({ body: { list: [{ name: 'Rina\u0000', tag: '+62•••123', n: '40', groups: 3 }, { name: 'X', n: 0 }] } }, r);
  assert.equal(r.body.data.saved, 1);
  assert.equal(state.db.root.system.waAdminTop.list[0].name, 'Rina');
  assert.equal(state.db.root.system.waAdminTop.list[0].tag, '62•••123');
});

test('1 HP 1 akun: akun ke-2 muncul -> SEMUA akun (termasuk yang lama) disuspend; owner/izin manual dikecualikan', async () => {
  const did = 'abcdef0123456789abcd';
  state.db = new FakeDb({ users: {
    a1abcdef: { name: 'A', username: 'a', role: 'user' }, b1abcdef: { name: 'B', username: 'b', role: 'user' },
    c1abcdef: { name: 'C', username: 'c', role: 'user', multiAllowed: true }, o1abcdef: { name: 'O', username: 'o', role: 'owner' },
    r1abcdef: { name: 'R', username: 'r', role: 'righthand' },
  } });
  const sync = async (uid, role) => { const r = mockRes(); await acct.postDevice({ user: { uid, role }, body: { did }, headers: {}, ip: '1.1.1.1' }, r); return r; };
  await sync('o1abcdef', 'owner'); // owner tidak memakai jatah
  await sync('a1abcdef', 'user');
  assert.ok(!state.db.root.users.a1abcdef.multiBlocked);
  assert.ok(!state.db.root.users.a1abcdef.status || state.db.root.users.a1abcdef.status === 'active');
  await sync('b1abcdef', 'user');
  for (const u of ['a1abcdef', 'b1abcdef']) {
    assert.equal(state.db.root.users[u].multiBlocked, true);
    assert.equal(state.db.root.users[u].status, 'suspended');
    assert.equal(state.db.root.users[u].suspendedBy, 'dupe');
  }
  await sync('c1abcdef', 'user'); // diizinkan manual
  assert.ok(!state.db.root.users.c1abcdef.multiBlocked);
  await sync('r1abcdef', 'righthand'); // tangan kanan dikecualikan
  assert.ok(!state.db.root.users.r1abcdef.multiBlocked);
  await sync('o1abcdef', 'owner');
  assert.ok(!state.db.root.users.o1abcdef.multiBlocked);
  // owner mematikan batas (0) -> tidak ada yang baru disuspend
  state.db.root.system = { maxAccountsPerDevice: 0 };
  state.db.root.users.d1abcdef = { name: 'D', username: 'd', role: 'user' };
  await sync('d1abcdef', 'user');
  assert.ok(!state.db.root.users.d1abcdef.multiBlocked);
});

test('akun kembar: pencarian di daftar, sweep akun lama, aktifkan manual = diizinkan, suspend manual tidak ikut', async () => {
  const ops = require('../server/controllers/adminOpsController');
  const admin = require('../server/controllers/adminController');
  state.db = new FakeDb({
    users: {
      old1: { name: 'Budi Lama', username: 'budilama', role: 'user' }, new1: { name: 'Budi Baru', username: 'budibaru', role: 'user' },
      man1: { name: 'Manual', username: 'manual', role: 'user', status: 'suspended' }, solo: { name: 'Solo', username: 'solo', role: 'user' },
      x1: { name: 'Xa', username: 'xa', role: 'user' }, x2: { name: 'Xb', username: 'xb', role: 'user' }, o1: { name: 'Own', username: 'own', role: 'owner' },
    },
    deviceLinks: { d1: { old1: 1, new1: 2 }, d2: { man1: 1, solo: 2 }, d3: { x1: 1, x2: 2, o1: 3 } },
    ipLinks: {},
  });
  // pencarian
  let r = mockRes(); await ops.getDupes({ query: { q: 'budibaru' } }, r);
  assert.equal(r.body.data.length, 1); assert.deepEqual(r.body.data[0].users.map((u) => u.username), ['budilama', 'budibaru']);
  r = mockRes(); await ops.getDupes({ query: { q: '@NOPE' } }, r); assert.equal(r.body.data.length, 0);
  r = mockRes(); await ops.getDupes({ query: {} }, r); assert.equal(r.body.data.length, 3);
  // sweep: akun lama & baru disuspend; suspend manual (man1) tidak membuat 'solo' ikut disuspend; owner aman
  r = mockRes(); await ops.sweepDupes({ user: { uid: 'o1', role: 'owner' }, body: {} }, r);
  assert.equal(r.body.data.count, 4);
  const U = state.db.root.users;
  assert.equal(U.old1.status, 'suspended'); assert.equal(U.new1.status, 'suspended');
  assert.equal(U.x1.status, 'suspended'); assert.equal(U.x2.status, 'suspended');
  assert.equal(U.solo.status, undefined); assert.equal(U.man1.suspendedBy, undefined); assert.equal(U.o1.status, undefined);
  r = mockRes(); await ops.getDupes({ query: { q: 'budilama' } }, r);
  assert.ok(r.body.data[0].users.every((u) => u.suspended && u.blocked));
  // admin mengaktifkan akun kembar -> aktif + diizinkan (tidak diblokir lagi)
  r = mockRes(); await admin.activateUser({ params: { uid: 'old1' }, user: { uid: 'o1', role: 'owner' } }, r);
  assert.equal(U.old1.status, 'active'); assert.equal(U.old1.multiAllowed, true); assert.ok(!U.old1.multiBlocked);
  // sweep ulang tidak menyuspend ulang akun yang diizinkan
  r = mockRes(); await ops.sweepDupes({ user: { uid: 'o1', role: 'owner' }, body: {} }, r);
  assert.equal(U.old1.status, 'active');
});

test('hadiah redeem teks: hanya owner/tangan kanan, tidak mengubah akun, teks tampil ke user', async () => {
  const redeem = require('../server/controllers/redeemController');
  state.db = new FakeDb({ users: { u1abcdef: { username: 'uu', role: 'user', dailyLimit: 5 } } });
  let r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'm1abcdef', role: 'manager' }, body: { type: 'text', value: 'Kena prank 🗿' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 'o1abcdef', role: 'owner' }, body: { type: 'text', value: 'x'.repeat(301) } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes();
  await adminCtl.createRedeemCode({ user: { uid: 't1abcdef', role: 'righthand' }, body: { code: 'PRANK1', type: 'text', value: 'Kena prank 🗿', maxUses: 0 } }, r);
  assert.equal(r.statusCode, 201);
  r = mockRes();
  await redeem.redeemCode({ user: { uid: 'u1abcdef', role: 'user' }, body: { code: 'PRANK1' } }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.data.type, 'text');
  assert.equal(r.body.data.value, 'Kena prank 🗿');
  assert.equal(state.db.root.users.u1abcdef.dailyLimit, 5);
  assert.equal(state.db.root.users.u1abcdef.role, 'user');
  assert.ok(Object.values(state.db.root.users.u1abcdef.redeemHistory)[0].value === 'Kena prank 🗿');
});

test('bot akun kembar: cek daftar, blokir & buka (izin manual), owner/tangan kanan ditolak', async () => {
  const did = 'abcdef0123456789abcd';
  state.db = new FakeDb({
    usernames: { aaa: { uid: 'a1abcdef' }, bbb: { uid: 'b1abcdef' }, oww: { uid: 'o1abcdef' } },
    users: { a1abcdef: { name: 'A', username: 'aaa', role: 'user', multiBlocked: true }, b1abcdef: { name: 'B', username: 'bbb', role: 'user' }, o1abcdef: { name: 'O', username: 'oww', role: 'owner' } },
    userMeta: { a1abcdef: { did, ip: 'h1' }, b1abcdef: { did, ip: 'h1' } },
    deviceLinks: { [did]: { a1abcdef: 100, b1abcdef: 200 } },
  });
  let r = mockRes(); await bot.twinsList({ params: { username: 'aaa' } }, r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body.data.accounts.map((x) => x.username), ['aaa', 'bbb']);
  assert.equal(r.body.data.accounts[0].blocked, true);
  r = mockRes(); await bot.twinsSet({ params: { username: 'bbb' }, body: { blocked: true } }, r);
  assert.equal(state.db.root.users.b1abcdef.multiBlocked, true); assert.equal(state.db.root.users.b1abcdef.status, 'suspended');
  r = mockRes(); await bot.twinsSet({ params: { username: 'aaa' }, body: { blocked: false } }, r);
  assert.ok(!state.db.root.users.a1abcdef.multiBlocked);
  assert.equal(state.db.root.users.a1abcdef.multiAllowed, true);
  r = mockRes(); await bot.twinsSet({ params: { username: 'oww' }, body: { blocked: true } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await bot.twinsList({ params: { username: 'nope' } }, r);
  assert.equal(r.statusCode, 404);
});

test('bot upload lagu: start -> chunk -> finish masuk playlist + lirik, playlist penuh ditolak', async () => {
  state.db = new FakeDb({});
  const buf = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(3000, 1)]);
  let r = mockRes(); await bot.audioPlaylists({}, r);
  assert.equal(r.body.data.total, 0);
  r = mockRes(); await bot.audioStart({ body: { name: 'a.mp3', size: buf.length } }, r);
  assert.equal(r.statusCode, 200);
  const id = r.body.data.id;
  r = mockRes(); await bot.audioChunk({ body: { id, index: 0, data: buf.toString('base64') } }, r);
  assert.equal(r.statusCode, 200);
  r = mockRes(); await bot.audioFinish({ body: { id, title: 'Lagu Tes', cat: 'santai ', lyrics: 'baris 1\r\nbaris 2' } }, r);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const pl = state.db.root.system.backsoundPlaylist;
  assert.equal(pl.length, 1);
  assert.equal(pl[0].title, 'Lagu Tes'); assert.equal(pl[0].cat, 'SANTAI');
  assert.match(pl[0].url, /^\/api\/public\/song\/[a-f0-9]{16}$/);
  assert.equal(Object.values(state.db.root.songLyrics)[0].text, 'baris 1\nbaris 2');
  r = mockRes(); await bot.audioPlaylists({}, r);
  assert.deepEqual(r.body.data.cats, [{ name: 'SANTAI', count: 1 }]);
  // bukan audio -> ditolak
  r = mockRes(); await bot.audioStart({ body: { name: 'x.mp3', size: 2048 } }, r);
  const id2 = r.body.data.id;
  r = mockRes(); await bot.audioChunk({ body: { id: id2, index: 0, data: Buffer.alloc(2048, 65).toString('base64') } }, r);
  r = mockRes(); await bot.audioFinish({ body: { id: id2, title: 'x' } }, r);
  assert.equal(r.statusCode, 400);
  assert.equal(state.db.root.system.backsoundPlaylist.length, 1);
});

test('bot upload lagu atas nama akun website: poin aksi admin bertambah', async () => {
  state.db = new FakeDb({
    usernames: { adminx: { uid: 'a9abcdef' } },
    users: { a9abcdef: { name: 'AdminX', username: 'adminx', role: 'admin' } },
  });
  let r = mockRes(); await bot.userInfo({ params: { username: 'adminx' } }, r);
  assert.deepEqual(r.body.data, { username: 'adminx', role: 'admin', staff: true });
  r = mockRes(); await bot.userInfo({ params: { username: 'tidakada' } }, r);
  assert.equal(r.statusCode, 404);
  const buf = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(3000, 1)]);
  r = mockRes(); await bot.audioStart({ body: { name: 'a.mp3', size: buf.length } }, r);
  const id = r.body.data.id;
  r = mockRes(); await bot.audioChunk({ body: { id, index: 0, data: buf.toString('base64') } }, r);
  r = mockRes(); await bot.audioFinish({ body: { id, title: 'Lagu', by: 'adminx' } }, r);
  assert.equal(r.statusCode, 200);
  await new Promise((ok) => setTimeout(ok, 30));
  const act = Object.values(state.db.root.adminActivity || {})[0];
  assert.equal(act.a9abcdef.act, 1);
  const wd = Object.values(state.db.root.adminWork || {})[0];
  assert.equal(wd.a9abcdef.song, 1);   // juga masuk Papan Kerja akun yang dipetakan
});

test('bot hapus lagu: masuk tempat sampah, bisa dipulihkan, urls kosong ditolak', async () => {
  const pl = [{ title: 'A', url: '/api/public/song/aaaaaaaaaaaaaaaa', cat: 'SANTAI' }, { title: 'B', url: '/api/public/song/bbbbbbbbbbbbbbbb', cat: 'SANTAI' }, { title: 'C', url: 'https://x.test/c.mp3', cat: '' }];
  state.db = new FakeDb({ system: { backsoundPlaylist: pl } });
  let r = mockRes(); await bot.audioList({}, r);
  assert.equal(r.body.data.total, 3);
  r = mockRes(); await bot.audioDelete({ body: { urls: [] } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await bot.audioDelete({ body: { urls: [pl[0].url, pl[1].url] } }, r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.data.removed, 2);
  assert.equal(state.db.root.system.backsoundPlaylist.length, 1);
  assert.equal(Object.keys(state.db.root.audioTrash).length, 2);
  r = mockRes(); await bot.audioDelete({ body: { urls: [pl[2].url] } }, r);
  assert.ok(!(state.db.root.system && state.db.root.system.backsoundPlaylist));
  r = mockRes(); await bot.audioDelete({ body: { urls: ['/nggak/ada'] } }, r);
  assert.equal(r.body.data.removed, 0);
});

test('rating wajib: pending setelah sukses, blokir generate, kirim rating, post ke saluran', async () => {
  const rating = require('../server/controllers/ratingController');
  const gen = require('../server/controllers/generatorController');
  assert.equal(rating.cleanText('bagus https://x.com/a banget www.spam.id ok'), 'bagus banget ok');
  assert.equal(rating.cleanText('a'.repeat(500)).length, 200);
  assert.match(rating.buildMessage({ stars: 4, text: 'mantap', username: 'hanz' }), /⭐⭐⭐⭐ \(4\/5\)\n"mantap"\n— hanz$/);

  state.db = new FakeDb({ users: { rr1abcdef: { username: 'hanz', role: 'user', ratingPending: 'req12345' } } });
  const sent = { get length() { return state.axiosCalls.filter((c) => c.body && c.body.to).length; }, 0: null };
  process.env.WA_NOTIFY_URL = 'http://x/notify'; process.env.WA_NOTIFY_KEY = 'k';
  try {
    let r = mockRes();
    await gen.sendVerify({ body: { email: 'a@b.co' }, headers: {}, user: { uid: 'rr1abcdef', role: 'user' } }, r);
    assert.equal(r.statusCode, 403); assert.equal(r.body.code, 'RATING_REQUIRED');

    r = mockRes(); await rating.pending({ user: { uid: 'rr1abcdef' } }, r);
    assert.equal(r.body.data.pending, true);
    r = mockRes(); await rating.submit({ user: { uid: 'rr1abcdef' }, body: { stars: 9 } }, r);
    assert.equal(r.statusCode, 400);
    r = mockRes(); await rating.submit({ user: { uid: 'rr1abcdef' }, body: { stars: 5, text: 'keren' } }, r);
    assert.equal(r.statusCode, 200);
    assert.equal(sent.length, 1);
    const call = state.axiosCalls.find((c) => c.body && c.body.to).body;
    assert.equal(call.to, 'https://whatsapp.com/channel/0029Vb9cOSV11ulXw8v4Q522');
    assert.match(call.message, /⭐⭐⭐⭐⭐ \(5\/5\)\n"keren"\n— hanz/);
    const saved = Object.values(state.db.root.ratings)[0];
    assert.equal(saved.stars, 5); assert.equal(saved.posted, true);
    assert.ok(!(state.db.root.users.rr1abcdef.ratingPending));
    r = mockRes(); await rating.submit({ user: { uid: 'rr1abcdef' }, body: { stars: 5 } }, r);
    assert.equal(r.statusCode, 400);

    // bot mati -> masuk antrean, rating tetap tersimpan
    state.db.root.users.rr1abcdef.ratingPending = 'req2';
    delete process.env.WA_NOTIFY_URL;
    r = mockRes(); await rating.submit({ user: { uid: 'rr1abcdef' }, body: { stars: 3 } }, r);
    assert.equal(r.statusCode, 200);
    assert.equal(Object.keys(state.db.root.system.ratingOutbox).length, 1);
  } finally { delete process.env.WA_NOTIFY_KEY; }
});

test('rata-rata rating: counter naik, tampil di pesan & bot endpoint', async () => {
  const rating = require('../server/controllers/ratingController');
  state.db = new FakeDb({});
  await rating.bumpStats(state.db, 5); await rating.bumpStats(state.db, 4); await rating.bumpStats(state.db, 4);
  const st = await rating.getStats(state.db);
  assert.equal(st.count, 3); assert.equal(st.avg, 4.3); assert.deepEqual(st.dist, [0, 0, 0, 2, 1]);
  assert.match(rating.buildMessage({ stars: 5, text: '', username: 'x' }, st), /Rata-rata: ⭐ 4\.3 dari 3 ulasan$/);
  const r = mockRes(); await bot.rating({}, r);
  assert.equal(r.body.data.count, 3);
});

test('warna Liquid Glass: hanya owner (tangan kanan ditolak), hex valid, kosong = bawaan', async () => {
  const ui = require('../server/controllers/uiConfigController');
  state.db = new FakeDb({});
  let r = mockRes();
  await ui.put({ user: { uid: 'x', role: 'righthand' }, body: { glassColor: '#112233' } }, r);
  assert.equal(r.statusCode, 403);
  r = mockRes(); await ui.put({ user: { uid: 'o', role: 'owner' }, body: { glassColor: 'biru' } }, r);
  assert.equal(r.statusCode, 400);
  r = mockRes(); await ui.put({ user: { uid: 'o', role: 'owner' }, body: { glassColor: '#3366FF' } }, r);
  assert.equal(r.statusCode, 200);
  r = mockRes(); await ui.getPublic({}, Object.assign(r, { set() {} }));
  assert.equal(r.body.data.glassColor, '#3366ff');
  r = mockRes(); await ui.put({ user: { uid: 'o', role: 'owner' }, body: { glassColor: '' } }, r);
  r = mockRes(); await ui.getPublic({}, Object.assign(r, { set() {} }));
  assert.equal(r.body.data.glassColor, null);
});

test('rating tertunda: rata-rata diperbarui ke angka terbaru', () => {
  const { refreshAvg } = require('../server/controllers/ratingController');
  const old = '*Ulasan AM Premium*\n⭐⭐⭐⭐⭐ (5/5)\n— a\n\nRata-rata: ⭐ 4.7 dari 124 ulasan';
  assert.match(refreshAvg(old, { avg: 4.7, count: 173 }), /dari 173 ulasan/);
  assert.equal(refreshAvg(old, null), old);
});

test('hari login staf dihitung dari aktivitas pertama hari itu (sesi lama tanpa login ulang), user biasa tidak', async () => {
  state.db = new FakeDb({ users: {} });
  const today = act.dayKey();
  await act.seen('s1abcdef', 'admin'); await act.seen('s1abcdef', 'admin'); await act.seen('u1abcdef', 'user');
  assert.equal(state.db.root.adminActivity[today].s1abcdef.login, 1);
  assert.equal(state.db.root.adminActivity[today].u1abcdef, undefined);
});
