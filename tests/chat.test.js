const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 3)]);

let tgFiles = {};
const state = install({
  axiosGet: async (url) => {
    if (url.includes('/getStickerSet')) {
      return { data: { result: { title: 'Kucing', stickers: Array.from({ length: 11 }, (_, i) => ({ file_id: 'f' + i, file_unique_id: 'u' + i, is_animated: i === 10, thumbnail: i === 10 ? { file_id: 't10', file_unique_id: 'ut10' } : undefined })) } } };
    }
    if (url.includes('/getFile')) return { data: { result: { file_path: 'stickers/x.webp' } } };
    if (url.includes('api.telegram.org/file/')) return { data: WEBP };
    if (url.startsWith('https://sticker.ly/s/')) return { data: '<title>Pack Lucu - Sticker.ly</title><img src="https://stickerly.pstatic.net/sticker_pack/AA/ZZZ111/1/id-000.png"><img src="https://stickerly.pstatic.net/sticker_pack/AA/ZZZ111/1/id-001.png">' };
    if (tgFiles[url]) return { data: tgFiles[url] };
    throw new Error('tidak diharapkan: ' + url);
  },
});
const ctrl = require('../server/controllers/chatController');
const user = (uid, role = 'user') => ({ uid, role, name: 'Nama ' + uid });
const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };

function seed(extra = {}) {
  state.db = new FakeDb(Object.assign({
    users: { u1: { name: 'Hanz', username: 'hanz' }, u2: { name: 'Budi', username: 'budi' }, adm: { name: 'Admin', username: 'adm' } },
    usernames: { hanz: { uid: 'u1' }, budi: { uid: 'u2' }, adm: { uid: 'adm' } },
  }, extra));
}

test('chat: kirim pesan menyimpan identitas dari server (bukan dari klien) + reply ringkas', async () => {
  seed();
  const a = await call(ctrl.sendMessage, { user: user('u1', 'premium'), body: { text: '  halo <b>dunia</b> @budi  ', role: 'owner', name: 'PALSU' } });
  assert.equal(a.statusCode, 200);
  const msgs = state.db.root.chat.messages;
  const [id1] = Object.keys(msgs);
  assert.equal(msgs[id1].name, 'Hanz');
  assert.equal(msgs[id1].username, 'hanz');
  assert.equal(msgs[id1].role, 'premium', 'role dari token, klien tidak bisa memalsukan');
  assert.equal(msgs[id1].text, 'halo <b>dunia</b> @budi', 'teks apa adanya (klien memakai textContent)');

  await call(ctrl.sendMessage, { user: user('u2'), body: { text: 'balasan', reply: id1 } });
  const second = Object.values(state.db.root.chat.messages).find((m) => m.uid === 'u2');
  assert.deepEqual(second.reply, { id: id1, uid: 'u1', name: 'Hanz', text: 'halo <b>dunia</b> @budi' });
});

test('chat: pesan kosong, gambar milik orang lain, dan stiker yang tidak ada ditolak', async () => {
  seed({ chatMedia: { '0123456789abcdef': { d: 'x', m: 'image/jpeg', uid: 'u2' } } });
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { text: '   ' } })).statusCode, 400);
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { img: '0123456789abcdef' } })).statusCode, 400, 'bukan gambar u1');
  assert.equal((await call(ctrl.sendMessage, { user: user('u2'), body: { img: '0123456789abcdef' } })).statusCode, 200);
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { st: 'ffffffffffffffff' } })).statusCode, 400);
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { img: '../x' } })).statusCode, 400);
});

test('chat: hapus pesan — pemilik atau staff saja; media & pin ikut bersih', async () => {
  seed({
    chat: { messages: { m1: { uid: 'u1', text: 'a', ts: 1, img: 'aaaaaaaaaaaaaaaa' }, m2: { uid: 'u1', text: 'b', ts: 2 } }, pin: { msgId: 'm1', text: 'a' }, pins: { umum: { p1: { msgId: 'm1', text: 'a', ts: 1 }, p2: { msgId: 'm2', text: 'b', ts: 2 } } } },
    chatMedia: { aaaaaaaaaaaaaaaa: { d: 'x' } },
  });
  assert.equal((await call(ctrl.deleteMessage, { user: user('u2'), params: { id: 'm2' } })).statusCode, 403);
  assert.ok(state.db.root.chat.messages.m2);
  assert.equal((await call(ctrl.deleteMessage, { user: user('adm', 'admin'), params: { id: 'm1' } })).body.success, true);
  assert.equal(state.db.root.chat.messages.m1, undefined);
  assert.equal(state.db.root.chatMedia, undefined, 'gambar ikut terhapus');
  assert.equal(state.db.root.chat.pin, undefined, 'pin lama ke pesan itu ikut lepas');
  assert.equal(state.db.root.chat.pins.umum.p1, undefined, 'pin baru ke pesan itu ikut lepas');
  assert.ok(state.db.root.chat.pins.umum.p2, 'pin pesan lain tetap');
  assert.equal((await call(ctrl.deleteMessage, { user: user('u1'), params: { id: 'm2' } })).body.success, true, 'pemilik boleh');
});

test('chat: pin dari pesan (salin ringkas) atau teks bebas, lalu lepas satu per satu', async () => {
  seed({ chat: { messages: { m1: { uid: 'u1', name: 'Hanz', role: 'owner', text: 'cpu 80% auto stop', ts: 1 } } } });
  const r1 = await call(ctrl.setPin, { user: user('adm', 'admin'), body: { id: 'm1' } });
  const k1 = r1.body.data.id;
  assert.deepEqual({ ...state.db.root.chat.pins.umum[k1], ts: 0 }, { name: 'Hanz', role: 'owner', ts: 0, msgId: 'm1', text: 'cpu 80% auto stop' });
  assert.equal((await call(ctrl.setPin, { user: user('adm', 'admin'), body: { id: 'tidakada' } })).statusCode, 404);
  assert.equal((await call(ctrl.setPin, { user: user('adm', 'admin'), body: { id: 'm1' } })).statusCode, 409, 'pesan yang sama tidak bisa dipin dua kali');
  const r2 = await call(ctrl.setPin, { user: user('adm', 'admin'), body: { text: 'Server maintenance jam 2' } });
  const k2 = r2.body.data.id;
  assert.equal(state.db.root.chat.pins.umum[k2].text, 'Server maintenance jam 2');
  assert.equal(state.db.root.chat.pins.umum[k2].name, 'Admin');
  assert.equal(Object.keys(state.db.root.chat.pins.umum).length, 2);
  await call(ctrl.clearPin, { user: user('adm', 'admin'), query: { room: 'umum', id: k1 } });
  assert.deepEqual(Object.keys(state.db.root.chat.pins.umum), [k2]);
  await call(ctrl.clearPin, { user: user('adm', 'admin'), query: { room: 'umum', all: '1' } });
  assert.equal(state.db.root.chat.pins, undefined);
});

test('chat: pin maksimal 5 per room (room lain punya jatah sendiri)', async () => {
  seed({ chat: { messages: {} } });
  for (let i = 1; i <= 5; i++) assert.equal((await call(ctrl.setPin, { user: user('adm', 'admin'), body: { text: 'pin ' + i } })).body.success, true);
  const sixth = await call(ctrl.setPin, { user: user('adm', 'admin'), body: { text: 'pin 6' } });
  assert.equal(sixth.statusCode, 409); assert.match(sixth.body.message, /Maksimal 5/);
  assert.equal(Object.keys(state.db.root.chat.pins.umum).length, 5);
  const other = await call(ctrl.setPin, { user: user('adm', 'admin'), body: { room: 'bantuan', text: 'pin bantuan' } });
  assert.equal(other.body.success, true);
  assert.equal(Object.keys(state.db.root.chat.pins.bantuan).length, 1);
  assert.equal((await call(ctrl.setPin, { user: user('adm', 'admin'), body: { room: 'dm_x', text: 'x' } })).statusCode, 400, 'DM tidak bisa dipin');
});

test('chat: pin lama (satu pin global) dipindah ke Umum dan terhitung ke batas 5', async () => {
  seed({ chat: { messages: {}, pin: { name: 'Admin', role: 'admin', text: 'pin lama', ts: 5 } } });
  const st = await call(ctrl.getState, { user: user('u1'), query: { room: 'umum', since: '0' } });
  assert.equal(st.body.data.pins.length, 1); assert.equal(st.body.data.pins[0].id, 'legacy'); assert.equal(st.body.data.pins[0].text, 'pin lama');
  await call(ctrl.setPin, { user: user('adm', 'admin'), body: { text: 'pin baru' } });
  assert.equal(state.db.root.chat.pin, undefined, 'pin lama dipindah');
  const st2 = await call(ctrl.getState, { user: user('u1'), query: { room: 'umum', since: '0' } });
  assert.deepEqual(st2.body.data.pins.map((p) => p.text), ['pin baru', 'pin lama']);
  const st3 = await call(ctrl.getState, { user: user('u1'), query: { room: 'bantuan', since: '0' } });
  assert.deepEqual(st3.body.data.pins, [], 'room lain tidak ikut');
});

test('chat: unggah gambar hanya JPG/PNG/WebP asli; hasilnya bisa disajikan dengan cache panjang', async () => {
  seed();
  const bad = await call(ctrl.uploadImage, { user: user('u1'), body: { data: 'data:image/png;base64,' + Buffer.from('<svg/>'.padEnd(40)).toString('base64') } });
  assert.equal(bad.statusCode, 400);
  const ok = await call(ctrl.uploadImage, { user: user('u1'), body: { data: 'data:image/jpeg;base64,' + JPEG.toString('base64') } });
  assert.equal(ok.statusCode, 200);
  const id = ok.body.data.id;
  assert.equal(state.db.root.chatMedia[id].uid, 'u1');
  const out = await call(ctrl.serveMedia, { params: { id } });
  assert.equal(out.headers['Content-Type'], 'image/jpeg');
  assert.match(out.headers['Cache-Control'], /immutable/);
  assert.deepEqual(out.body, JPEG);
  assert.equal((await call(ctrl.serveMedia, { params: { id: '../../users' } })).statusCode, 404);
});

test('chat: pesan lama dibuang otomatis beserta gambarnya (sisa 400)', async () => {
  const messages = {};
  for (let i = 0; i < 430; i++) messages['m' + String(i).padStart(4, '0')] = { uid: 'u1', text: 'x', ts: i + 1, img: i === 0 ? 'bbbbbbbbbbbbbbbb' : undefined };
  seed({ chat: { messages }, chatMedia: { bbbbbbbbbbbbbbbb: { d: 'x' } } });
  const orig = Math.random; Math.random = () => 0;
  try { await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'baru' } }); await new Promise((r) => setTimeout(r, 20)); }
  finally { Math.random = orig; }
  const left = Object.keys(state.db.root.chat.messages).length;
  assert.equal(left, 400);
  assert.equal(state.db.root.chat.messages.m0000, undefined);
  assert.equal(state.db.root.chatMedia, undefined);
});

test('chat: impor stiker Telegram bertahap, animasi pakai pratinjau, duplikat dilewati, tanpa token ditolak', async () => {
  seed();
  delete process.env.TELEGRAM_BOT_TOKEN;
  assert.equal((await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://t.me/addstickers/Kucing' } })).statusCode, 400);
  process.env.TELEGRAM_BOT_TOKEN = '123:abc';

  const r1 = await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://t.me/addstickers/Kucing', offset: 0 } });
  assert.equal(r1.body.data.added, 8);
  assert.equal(r1.body.data.total, 11);
  assert.equal(r1.body.data.next, 8);
  assert.equal(r1.body.data.done, false);
  const r2 = await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://t.me/addstickers/Kucing', offset: 8 } });
  assert.equal(r2.body.data.added, 3, 'termasuk stiker animasi lewat pratinjau statis');
  assert.equal(r2.body.data.done, true);
  const stickers = Object.values(state.db.root.chat.stickers);
  assert.equal(stickers.length, 11);
  assert.equal(stickers[0].pack, 'Kucing');
  assert.equal(stickers[0].m, 'image/webp');
  assert.ok(Object.keys(state.db.root.chatSticker).length === 11);

  const again = await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://t.me/addstickers/Kucing', offset: 0 } });
  assert.equal(again.body.data.added, 0, 'impor ulang tidak menggandakan');
  assert.equal(again.body.data.skipped, 8);
  delete process.env.TELEGRAM_BOT_TOKEN;
});

test('chat: impor sticker.ly dan link gambar langsung; URL internal ditolak; hapus stiker & pack', async () => {
  seed();
  const sly = await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://sticker.ly/s/ZZZ111' } });
  assert.equal(sly.statusCode, 200);
  assert.equal(sly.body.data.pack, 'Pack Lucu');
  assert.equal(sly.body.data.total, 2);
  // gambar sticker.ly tidak ada isinya di mock -> dilewati, bukan error
  assert.equal(sly.body.data.added, 0);

  tgFiles['https://cdn.example.com/a.webp'] = WEBP;
  const direct = await call(ctrl.importStickers, { user: user('o', 'owner'), body: { urls: ['https://cdn.example.com/a.webp', 'http://127.0.0.1/x.png', 'https://10.0.0.1/y.png'], pack: 'Punyaku' } });
  assert.equal(direct.body.data.added, 1);
  assert.equal(direct.body.data.total, 1, 'URL internal sudah disaring sebelum diunduh');
  const [id] = Object.keys(state.db.root.chat.stickers);
  assert.equal(state.db.root.chat.stickers[id].pack, 'Punyaku');

  assert.equal((await call(ctrl.importStickers, { user: user('o', 'owner'), body: { link: 'https://evil.com/halaman' } })).statusCode, 400);

  const stk = await call(ctrl.serveSticker, { params: { id } });
  assert.equal(stk.headers['Content-Type'], 'image/webp');
  await call(ctrl.deletePack, { params: { pack: 'Punyaku' } });
  assert.equal(state.db.root.chat, undefined);
  assert.equal(state.db.root.chatSticker, undefined);
});

test('chat: state (cadangan polling) memberi pesan baru, pin, stiker, dan hitungan online', async () => {
  const now = Date.now();
  seed({
    chat: {
      messages: { m1: { uid: 'u1', text: 'lama', ts: now - 5000 }, m2: { uid: 'u2', text: 'baru', ts: now - 1000 } },
      pin: { text: 'p' }, stickers: { aaaaaaaaaaaaaaaa: { pack: 'P', m: 'image/png', ts: 1 } },
      presence: { u2: { name: 'Budi', ts: now - 10000 }, u3: { name: 'Lama', ts: now - 3600000 } },
    },
  });
  const res = await call(ctrl.getState, { user: user('u1'), query: { ping: '1', since: '0' } });
  assert.equal(res.body.data.messages.length, 2);
  assert.equal(res.body.data.pins[0].text, 'p');
  assert.ok(res.body.data.stickers.aaaaaaaaaaaaaaaa);
  assert.equal(res.body.data.online, 2, 'u1 baru ping + u2 aktif; u3 sudah lama');
});

test('chat: notifikasi hanya untuk yang di-tag; pesan biasa tidak membuat notifikasi', async () => {
  seed();
  await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'halo semuanya tanpa tag' } });
  assert.equal(state.db.root.chatMentions, undefined, 'pesan biasa: tidak ada notifikasi');
  await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'woi @budi dan @hanz cek ini' } });
  const m = state.db.root.chatMentions;
  assert.deepEqual(Object.keys(m), ['u2'], 'hanya budi; tag diri sendiri diabaikan');
  const rec = Object.values(m.u2)[0];
  assert.equal(rec.from, 'Hanz');
  assert.match(rec.text, /woi @budi/);
  const got = await call(ctrl.getMentions, { user: user('u2') });
  assert.equal(got.body.data.items.length, 1);
  assert.equal((await call(ctrl.getMentions, { user: user('adm') })).body.data.items.length, 0);
  await call(ctrl.clearMentions, { user: user('u2') });
  assert.equal((await call(ctrl.getMentions, { user: user('u2') })).body.data.items.length, 0, 'dibersihkan setelah chat dibuka');
});

test('chat: @semua hanya berlaku untuk owner', async () => {
  seed();
  await call(ctrl.sendMessage, { user: user('u2', 'admin'), body: { text: '@semua rapat' } });
  assert.equal(state.db.root.chat.allMention, undefined, 'admin biasa tidak bisa tag semua');
  await call(ctrl.sendMessage, { user: user('u1', 'owner'), body: { text: '@semua maintenance jam 9' } });
  assert.equal(state.db.root.chat.allMention.from, 'Hanz');
  const forBudi = await call(ctrl.getMentions, { user: user('u2') });
  assert.equal(forBudi.body.data.all.text, '@semua maintenance jam 9');
  const forOwner = await call(ctrl.getMentions, { user: user('u1', 'owner') });
  assert.equal(forOwner.body.data.all, null, 'pengirim tidak dinotifikasi');
});

test('chat: daftar anggota untuk popup @', async () => {
  seed(); ctrl._resetRoomCache();
  const r = await call(ctrl.getMembers, { user: user('u1') });
  assert.deepEqual(r.body.data.map((u) => u.username).sort(), ['adm', 'budi', 'hanz']);
  assert.ok(!('email' in r.body.data[0]));
});

test('chat: anggota — akun di luar 1500 pertama tetap ketemu lewat ?q=', async () => {
  const users = {};
  for (let i = 0; i < 1700; i++) users['uid' + String(i).padStart(5, '0')] = { name: 'User ' + i, username: 'usr' + i, role: 'user' };
  users.zzmanager01 = { name: 'Naam', username: 'naam0212', role: 'manager' };
  users.zznatt00001 = { name: 'Natt', username: 'natt_4u', role: 'user' };
  users.zzbanned001 = { name: 'Bad', username: 'naam_bad', role: 'user', status: 'banned' };
  seed({ users }); ctrl._resetRoomCache();
  const def = await call(ctrl.getMembers, { user: user('u1'), query: {} });
  assert.equal(def.body.data.length, 1500);
  assert.ok(!def.body.data.some((u) => u.username === 'naam0212'), 'tidak ada di daftar awal');
  const r = await call(ctrl.getMembers, { user: user('u1'), query: { q: 'naam' } });
  assert.deepEqual(r.body.data.map((u) => u.username), ['naam0212']);
  assert.equal((await call(ctrl.getMembers, { user: user('u1'), query: { q: 'natt_4' } })).body.data[0].username, 'natt_4u');
  assert.equal((await call(ctrl.getMembers, { user: user('u1'), query: { q: 'Natt' } })).body.data[0].username, 'natt_4u', 'cari lewat nama');
});

test('chat: teruskan lagu - hanya lagu yang ada di playlist, judul dari server', async () => {
  seed({ system: { backsoundPlaylist: [{ title: 'Lagu Sedih', url: '/api/public/song/0123456789abcdef', cat: 'SAD' }] } });
  const bad = await call(ctrl.sendMessage, { user: user('u2'), body: { song: { url: 'https://evil.example/x.mp3' } } });
  assert.equal(bad.statusCode, 400);
  const bad2 = await call(ctrl.sendMessage, { user: user('u2'), body: { song: { url: '/api/public/song/0123456789abcdef' }, img: 'a'.repeat(16) } });
  assert.equal(bad2.statusCode, 400);
  const ok = await call(ctrl.sendMessage, { user: user('u2'), body: { text: 'dengerin ini', song: { url: '/api/public/song/0123456789abcdef', title: 'PALSU', cat: 'X' } } });
  assert.equal(ok.statusCode || 200, 200);
  const msgs = Object.values(state.db.root.chat.messages);
  const m = msgs[msgs.length - 1];
  assert.deepEqual(m.song, { url: '/api/public/song/0123456789abcdef', title: 'Lagu Sedih', cat: 'SAD' });
  const only = await call(ctrl.sendMessage, { user: user('u2'), body: { song: { url: '/api/public/song/0123456789abcdef' } } });
  assert.ok(only.body.success, 'lagu tanpa teks boleh');
});

test('chat: reaksi emoji — toggle per user, hanya daftar yang diizinkan, pesan harus ada', async () => {
  seed({ chat: { messages: { m1: { uid: 'u2', name: 'Budi', text: 'hi', ts: 1 } } } });
  let r = await call(ctrl.reactMessage, { user: user('u1'), body: { id: 'm1', emoji: 'love' } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.on, true);
  assert.deepEqual(Object.keys(state.db.root.chat.messages.m1.reactions.love), ['u1']);
  await call(ctrl.reactMessage, { user: user('u2'), body: { id: 'm1', emoji: 'love' } });
  assert.equal(Object.keys(state.db.root.chat.messages.m1.reactions.love).length, 2);
  r = await call(ctrl.reactMessage, { user: user('u1'), body: { id: 'm1', emoji: 'love' } });
  assert.equal(r.body.on, false);
  assert.deepEqual(Object.keys(r.body.reactions.love), ['u2']);
  assert.equal((await call(ctrl.reactMessage, { user: user('u1'), body: { id: 'm1', emoji: '💩' } })).statusCode, 400);
  assert.equal((await call(ctrl.reactMessage, { user: user('u1'), body: { id: 'zzz', emoji: 'like' } })).statusCode, 404);
});

test('chat: room terpisah + DM tersimpan di jalur masing-masing, DM bernotifikasi & ada indeks', async () => {
  seed();
  await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'umum', room: 'umum' } });
  await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'jual', room: 'jualbeli' } });
  assert.equal(Object.keys(state.db.root.chat.messages).length, 1);
  assert.equal(Object.values(state.db.root.chat.rooms.jualbeli.messages)[0].text, 'jual');
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'x', room: 'ngawur' } })).statusCode, 400);
  const d = await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'halo bud', to: 'u2' } });
  assert.equal(d.statusCode, 200);
  const pair = 'u1:u2';
  assert.equal(Object.values(state.db.root.chat.dm[pair].messages)[0].text, 'halo bud');
  assert.equal(Object.keys(state.db.root.chatMentions.u2).length, 1);
  assert.equal(state.db.root.chatDm.u2.u1.unread, true);
  assert.equal(state.db.root.chatDm.u1.u2.name, 'Budi');
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'x', to: 'u1' } })).statusCode, 400, 'DM ke diri sendiri');
  assert.equal((await call(ctrl.sendMessage, { user: user('u1'), body: { text: 'x', to: 'tidakada' } })).statusCode, 404);
  // lawan bicara (walau staff) tidak bisa menghapus pesan DM orang lain
  const id = Object.keys(state.db.root.chat.dm[pair].messages)[0];
  const del = await call(ctrl.deleteMessage, { user: user('u2', 'admin'), params: { id }, query: { to: 'u1' }, body: {} });
  assert.equal(del.statusCode, 403);
  const dms = await call(ctrl.getDms, { user: user('u2') });
  assert.equal(dms.body.data[0].uid, 'u1');
  await call(ctrl.readDm, { user: user('u2'), body: { uid: 'u1' } });
  assert.equal(state.db.root.chatDm.u2.u1.unread, undefined);
});

test('chat: polling — owner membuat, user memilih (satu suara, ketuk lagi = batal)', async () => {
  seed();
  const c = await call(ctrl.createPoll, { user: user('adm', 'owner'), body: { q: 'Fitur apa?', opts: ['A', 'B', ' ', 'C'] } });
  assert.equal(c.statusCode, 200);
  const id = c.body.data.id;
  assert.deepEqual(state.db.root.chat.messages[id].poll.opts, ['A', 'B', 'C']);
  assert.equal((await call(ctrl.createPoll, { user: user('adm', 'owner'), body: { q: 'x', opts: ['A'] } })).statusCode, 400);
  let v = await call(ctrl.votePoll, { user: user('u1'), body: { id, opt: 1 } });
  assert.deepEqual(v.body.votes, { u1: 1 });
  v = await call(ctrl.votePoll, { user: user('u1'), body: { id, opt: 2 } });
  assert.deepEqual(v.body.votes, { u1: 2 });
  await call(ctrl.votePoll, { user: user('u2'), body: { id, opt: 2 } });
  v = await call(ctrl.votePoll, { user: user('u1'), body: { id, opt: 2 } });
  assert.deepEqual(v.body.votes, { u2: 2 });
  assert.equal((await call(ctrl.votePoll, { user: user('u1'), body: { id, opt: 9 } })).statusCode, 400);
  await call(ctrl.deleteMessage, { user: user('adm', 'owner'), params: { id }, query: {}, body: {} });
  assert.equal(state.db.root.chat?.polls, undefined, 'suara ikut terhapus');
});

test('chat: pesan suara — hanya audio asli, milik pengirim', async () => {
  seed();
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100, 5)]);
  const up = await call(ctrl.uploadVoice, { user: user('u1'), body: { data: 'data:audio/webm;codecs=opus;base64,' + webm.toString('base64') } });
  assert.equal(up.statusCode, 200);
  const id = up.body.data.id;
  assert.equal((await call(ctrl.uploadVoice, { user: user('u1'), body: { data: 'data:audio/webm;base64,' + Buffer.alloc(100, 1).toString('base64') } })).statusCode, 400, 'bukan audio asli');
  assert.equal((await call(ctrl.sendMessage, { user: user('u2'), body: { voice: id, dur: 5 } })).statusCode, 400, 'milik orang lain');
  const s = await call(ctrl.sendMessage, { user: user('u1'), body: { voice: id, dur: 5 } });
  assert.equal(s.statusCode, 200);
  assert.equal(Object.values(state.db.root.chat.messages)[0].dur, 5);
});
