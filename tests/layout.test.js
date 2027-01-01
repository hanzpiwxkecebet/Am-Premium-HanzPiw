const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const admin = require('../server/controllers/adminController');

const seed = () => new FakeDb({ users: { o1: { role: 'owner', name: 'Owner', username: 'own' }, a1: { role: 'admin', name: 'Ani', username: 'ani' } } });
const put = async (uid, role, body) => { const r = mockRes(); await admin.updateSystemSettings({ user: { uid, role }, body }, r); return r; };
const get = async () => { const r = mockRes(); await admin.getSystemSettings({ user: { uid: 'o1', role: 'owner' }, query: {} }, r); return r.body.data; };

test('owner mengatur tata letak bawaan & tema musiman; nilai asing ditolak', async () => {
  state.db = seed();
  let d = await get();
  assert.equal(d.layoutDefault, 'v2'); assert.equal(d.season, 'auto');   // bawaan: tata letak baru + otomatis
  let r = await put('o1', 'owner', { layoutDefault: 'classic', season: 'ramadan' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  d = await get(); assert.equal(d.layoutDefault, 'classic'); assert.equal(d.season, 'ramadan');
  r = await put('o1', 'owner', { layoutDefault: 'neon' }); assert.equal(r.statusCode, 400);
  r = await put('o1', 'owner', { season: 'halloween' }); assert.equal(r.statusCode, 400);
  d = await get(); assert.equal(d.layoutDefault, 'classic'); assert.equal(d.season, 'ramadan');   // tidak berubah
  r = await put('o1', 'owner', { season: 'none', layoutDefault: 'v2' }); assert.equal(r.statusCode, 200);
  d = await get(); assert.equal(d.season, 'none'); assert.equal(d.layoutDefault, 'v2');
});

test('staf tanpa akses sistem tidak bisa mengubah tata letak bawaan', async () => {
  state.db = seed();
  await put('a1', 'admin', { layoutDefault: 'classic', season: 'eid' });
  const d = await get();
  assert.equal(d.layoutDefault, 'v2'); assert.equal(d.season, 'auto');
});

// ---- logika klien (dash-style.js): pilihan user menang, user lama ikut bawaan, musim mengikuti tanggal ----
function loadClient(store) {
  const attrs = {};
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const doc = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => attrs[k], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: { setProperty() {} } }, head: { appendChild() {} }, body: null, addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {} }), getElementById: () => null, readyState: 'complete' };
  const win = { document: doc, localStorage: ls, addEventListener() {}, fetch: () => new Promise(() => {}), setTimeout: () => 0, Intl };
  win.top = win; win.window = win;
  const src = fs.readFileSync(path.join(__dirname, '../public/assets/js/dash-style.js'), 'utf8');
  new Function('window', 'document', 'localStorage', 'fetch', 'setTimeout', src)(win, doc, ls, win.fetch, () => 0);
  return { win, attrs };
}

test('tata letak: user lama (belum memilih) ikut bawaan baru; pilihan sendiri & bawaan owner dihormati', () => {
  let c = loadClient({});
  assert.equal(c.win.AMLayout.get(), 'v2'); assert.equal(c.attrs['data-layout'], 'v2');         // tanpa data apa pun -> baru
  c = loadClient({ am_layout_def: 'classic' });
  assert.equal(c.win.AMLayout.get(), 'classic');                                                 // owner memilih klasik sebagai bawaan
  c = loadClient({ am_layout_def: 'classic', am_layout: 'v2' });
  assert.equal(c.win.AMLayout.get(), 'v2');                                                      // user memilih baru -> menang
  c = loadClient({ am_layout_def: 'v2', am_layout: 'classic' });
  assert.equal(c.win.AMLayout.get(), 'classic');
  c.win.AMLayout.set('default'); assert.equal(c.win.AMLayout.get(), 'v2'); assert.equal(c.win.AMLayout.mine(), 'default');
});

test('tema musiman otomatis: Natal, Tahun Baru, Ramadhan, Idulfitri mengikuti tanggal', () => {
  const S = loadClient({}).win.AMLayout.seasonAuto;
  const d = (y, m, day) => new Date(y, m - 1, day, 12);
  assert.equal(S(d(2026, 12, 19)), ''); assert.equal(S(d(2026, 12, 20)), 'christmas'); assert.equal(S(d(2026, 12, 25)), 'christmas');
  assert.equal(S(d(2026, 12, 26)), 'newyear'); assert.equal(S(d(2027, 1, 1)), 'newyear'); assert.equal(S(d(2027, 1, 5)), 'newyear'); assert.equal(S(d(2027, 1, 6)), '');
  assert.equal(S(d(2027, 1, 20)), '');
  assert.equal(S(d(2027, 2, 6)), 'ramadan'); assert.equal(S(d(2027, 2, 20)), 'ramadan'); assert.equal(S(d(2027, 3, 8)), 'ramadan');   // Ramadhan 1448 H ~ 8 Feb - 9 Mar 2027
  assert.equal(S(d(2027, 3, 11)), 'eid'); assert.equal(S(d(2027, 4, 20)), '');
  assert.equal(S(d(2027, 7, 10)), '');
});

test('override owner: mati / musim tertentu mengalahkan tanggal', () => {
  let c = loadClient({ am_season_ov: 'none' }); assert.equal(c.win.AMLayout.season(new Date(2027, 0, 1)), '');
  c = loadClient({ am_season_ov: 'eid' }); assert.equal(c.win.AMLayout.season(new Date(2027, 6, 10)), 'eid');
  c = loadClient({ am_season_ov: 'auto' }); assert.equal(c.win.AMLayout.season(new Date(2027, 0, 1)), 'newyear');
  c = loadClient({ am_decor: '0' }); assert.equal(c.attrs['data-decor'], 'off'); assert.equal(c.win.AMLayout.decor(), false);
});

test('ulang tahun: owner/Tangan Kanan mengatur daftar, data divalidasi, tampil di /status', async () => {
  const svc = require('../server/services/birthdayService');
  state.db = seed();
  let r = mockRes(); await admin.getBirthdays({ user: { uid: 'o1', role: 'owner' } }, r);
  assert.deepEqual(r.body.data.map((b) => [b.name, b.role, b.day, b.month]), [['Hanz', 'Owner', 7, 7]]);   // bawaan tertanam
  r = mockRes(); await admin.putBirthdays({ user: { uid: 'o1', role: 'owner' }, body: { list: [{ name: '  Hanz ', role: ' Binik Owner ', day: 7, month: 7 }, { name: 'Lea', day: 29, month: 2 }] } }, r);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  r = mockRes(); await admin.getBirthdays({ user: { uid: 'o1', role: 'owner' } }, r);
  assert.deepEqual(r.body.data.map((b) => [b.name, b.role, b.day, b.month]), [['Hanz', 'Binik Owner', 7, 7], ['Lea', '', 29, 2]]);
  for (const bad of [[{ name: '', day: 1, month: 1 }], [{ name: 'X', day: 31, month: 4 }], [{ name: 'X', day: 30, month: 2 }], [{ name: 'X', day: 1, month: 13 }], 'x', new Array(41).fill({ name: 'A', day: 1, month: 1 })]) {
    r = mockRes(); await admin.putBirthdays({ user: { uid: 'o1', role: 'owner' }, body: { list: bad } }, r); assert.equal(r.statusCode, 400);
  }
  r = mockRes(); await admin.getBirthdays({ user: { uid: 'o1', role: 'owner' } }, r); assert.equal(r.body.data.length, 2);   // gagal = tidak mengubah
  assert.equal(svc.cleanName('<b>Hanz</b>'), 'bHanz/b');
  r = mockRes(); await admin.putBirthdays({ user: { uid: 'o1', role: 'owner' }, body: { list: [] } }, r); assert.equal(r.statusCode, 200);
  r = mockRes(); await admin.getBirthdays({ user: { uid: 'o1', role: 'owner' } }, r); assert.equal(r.body.data.length, 0);
  // hak akses di route: minimal Tangan Kanan
  const src = fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8');
  assert.match(src, /'\/birthdays', verifyToken, requireMinRole\('righthand'\)/g);
  r = mockRes(); await admin.updateSystemSettings({ user: { uid: 'o1', role: 'owner' }, body: { season: 'birthday' } }, r); assert.equal(r.statusCode, 200);
});

test('ulang tahun (klien): tampil 2 hari sebelum s/d 7 hari sesudah, 29 Feb, override', () => {
  const store = { am_bdays: JSON.stringify([{ n: 'Hanz', r: 'Binik Owner', d: 7, m: 7 }, { n: 'Lea', d: 29, m: 2 }, { n: 'Rio', d: 1, m: 1 }]) };
  const L = loadClient(store).win.AMLayout;
  const d = (y, m, day) => new Date(y, m - 1, day, 12);
  assert.equal(L.season(d(2027, 7, 4)), '');
  assert.equal(L.season(d(2027, 7, 5)), 'birthday'); assert.equal(L.bday(d(2027, 7, 5)).diff, -2);
  assert.equal(L.bday(d(2027, 7, 7)).diff, 0); assert.equal(L.bday(d(2027, 7, 7)).role, 'Binik Owner'); assert.equal(L.bday(d(2027, 3, 20)), null); assert.equal(L.bday(d(2027, 3, 20), true).name, 'Lea'); assert.equal(L.bday(d(2027, 7, 14)).diff, 7);
  assert.equal(L.season(d(2027, 7, 15)), '');
  assert.equal(L.season(d(2027, 2, 28)), 'birthday');   // 29 Feb tahun biasa dirayakan 28 Feb
  assert.equal(L.bday(d(2028, 2, 29)).diff, 0);
  assert.equal(L.season(d(2026, 12, 30)), 'birthday');   // jendela melintasi pergantian tahun (1 Jan), mengalahkan Tahun Baru
  assert.equal(L.season(d(2026, 12, 28)), 'newyear');
  store.am_season_ov = 'none'; assert.equal(L.season(d(2027, 7, 7)), '');
  store.am_season_ov = 'christmas'; assert.equal(L.season(d(2027, 7, 7)), 'christmas');
});

test('ikon game: tidak ada emoji tersisa & semua nama ikon yang dipakai tersedia', () => {
  const root = path.join(__dirname, '../public');
  const files = ['assets/js/nav.js', 'assets/js/channel-card.js', 'pages/dashboard.html'].map((f) => path.join(root, f)).concat(fs.readdirSync(path.join(root, 'assets/js/games')).filter((f) => f.endsWith('.js') && f !== 'gicons.js').map((f) => path.join(root, 'assets/js/games', f))).concat([path.join(root, 'pages/games.html'), path.join(root, 'pages/play.html'), path.join(root, 'assets/css/games.css')]);
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\u23E9-\u23FF\u2190-\u21FF\uFE0F\u200D]/u;
  const ESC = /\\u\{1[0-9A-Fa-f]{4}\}|\\u(26|27|2B|23[EF])[0-9A-Fa-f]{2}|\\uFE0F|&#x(1F[0-9A-Fa-f]{3}|2[67B][0-9A-Fa-f]{2}|23[EF][0-9A-Fa-f]);/;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!EMOJI.test(src.replace(/\\u2192/g, '')), 'emoji literal di ' + path.basename(f));
    assert.ok(!ESC.test(src), 'emoji escape di ' + path.basename(f));
  }
  const gi = fs.readFileSync(path.join(root, 'assets/js/games/gicons.js'), 'utf8');
  const have = new Set([...gi.matchAll(/^\s{4}(\w+): "/gm)].map((m) => m[1]));
  const used = new Set();
  const grab = (f, re) => fs.readFileSync(path.join(root, f), 'utf8').replace(re, (m, a) => { used.add(a); return m; });
  const idle = fs.readFileSync(path.join(root, 'assets/js/games/g-idle.js'), 'utf8');
  (idle.match(/ic: \[[^\]]*\]/g) || []).forEach((m) => m.replace(/'(\w+)'/g, (x, a) => { used.add(a); return x; }));
  (idle.match(/(worker|crate): '(\w+)'/g) || []).forEach((m) => used.add(m.split("'")[1]));
  for (const f of files) fs.readFileSync(f, 'utf8').replace(/GI\.(?:svg|draw)\((?:g, )?'(\w+)'/g, (x, a) => { used.add(a); return x; });
  const bb = fs.readFileSync(path.join(root, 'assets/js/games/g-blockblast.js'), 'utf8');
  (bb.match(/icons: \[[^\]]*\]/) || [''])[0].replace(/'(\w+)'/g, (x, a) => { used.add(a); return x; });
  fs.readFileSync(path.join(root, 'pages/games.html'), 'utf8').match(/const ICON = \{[^}]*\}/)[0].replace(/: '(\w+)'/g, (x, a) => { used.add(a); return x; });
  fs.readFileSync(path.join(root, 'assets/js/games/gamekit.js'), 'utf8').match(/ICON = \{[^}]*\}/)[0].replace(/: '(\w+)'/g, (x, a) => { used.add(a); return x; });
  for (const n of used) assert.ok(have.has(n), 'ikon belum ada: ' + n);
  assert.ok(used.size >= 30, 'terlalu sedikit ikon terdeteksi: ' + used.size);
});
