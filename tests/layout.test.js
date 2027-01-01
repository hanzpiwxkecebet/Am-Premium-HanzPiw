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
