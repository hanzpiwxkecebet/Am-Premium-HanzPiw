const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { FakeDb, install, mockRes } = require('./helpers');

let page = null;
const state = install({
  axiosGet: async (url) => {
    if (page && page.url === url) {
      const stream = Readable.from([Buffer.from(page.html)]);
      return { status: page.status || 200, headers: Object.assign({ 'content-type': 'text/html; charset=utf-8' }, page.headers || {}), data: stream };
    }
    throw new Error('tidak diharapkan: ' + url);
  },
});
const ctrl = require('../server/controllers/chatController');
const lp = require('../server/services/linkPreviewService');
const user = (uid, role = 'user') => ({ uid, role, name: 'N' + uid });
const call = async (fn, req) => { const res = mockRes(); await fn(req, res); return res; };
const seed = (extra) => { state.db = new FakeDb(Object.assign({ users: { u1: { name: 'Hanz', username: 'hanz' }, u2: { name: 'Budi', username: 'budi' } } }, extra)); };

test('edit: pemilik, dalam 5 menit, teks & pin ikut berubah, ada tanda edited', async () => {
  seed({ chat: { messages: { m1: { uid: 'u1', text: 'lama', ts: Date.now() - 60000 } }, pins: { umum: { p1: { msgId: 'm1', text: 'lama', ts: 1 } } } } });
  const r = await call(ctrl.editMessage, { user: user('u1'), body: { id: 'm1', text: '  baru  ' } });
  assert.equal(r.body.success, true);
  const m = state.db.root.chat.messages.m1;
  assert.equal(m.text, 'baru'); assert.equal(m.edited, true); assert.ok(m.editedAt);
  assert.equal(state.db.root.chat.pins.umum.p1.text, 'baru');
});

test('edit: ditolak untuk orang lain, lewat 5 menit, teks kosong, poll/lagu/suara', async () => {
  seed({ chat: { messages: {
    old: { uid: 'u1', text: 'x', ts: Date.now() - 6 * 60000 }, ok: { uid: 'u1', text: 'x', ts: Date.now() },
    po: { uid: 'u1', poll: { q: 'a' }, ts: Date.now() }, vo: { uid: 'u1', voice: 'abc', ts: Date.now() },
  } } });
  assert.equal((await call(ctrl.editMessage, { user: user('u2'), body: { id: 'ok', text: 'y' } })).statusCode, 403);
  assert.equal((await call(ctrl.editMessage, { user: user('u1'), body: { id: 'old', text: 'y' } })).statusCode, 403);
  assert.equal((await call(ctrl.editMessage, { user: user('u1'), body: { id: 'ok', text: '   ' } })).statusCode, 400);
  assert.equal((await call(ctrl.editMessage, { user: user('u1'), body: { id: 'po', text: 'y' } })).statusCode, 400);
  assert.equal((await call(ctrl.editMessage, { user: user('u1'), body: { id: 'vo', text: 'y' } })).statusCode, 400);
  assert.equal((await call(ctrl.editMessage, { user: user('u1'), body: { id: 'nope', text: 'y' } })).statusCode, 404);
  assert.equal(state.db.root.chat.messages.ok.text, 'x');
});

test('edit: tidak membuat notifikasi dan staff tidak bisa mengedit pesan orang lain', async () => {
  seed({ chat: { messages: { m1: { uid: 'u1', text: 'halo', ts: Date.now() } } } });
  assert.equal((await call(ctrl.editMessage, { user: user('adm', 'owner'), body: { id: 'm1', text: 'x' } })).statusCode, 403);
  await call(ctrl.editMessage, { user: user('u1'), body: { id: 'm1', text: 'halo @budi' } });
  assert.equal(state.db.root.notifications, undefined);
});

test('preview: isPrivateIp menolak alamat internal', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '100.64.0.1']) assert.equal(lp.isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(lp.isPrivateIp(ip), false, ip);
});

test('preview: parseMeta mengambil og:title/description/image dan membersihkan entitas', () => {
  const m = lp.parseMeta('<head><title>Fallback</title><meta property="og:title" content="Judul &amp; Seru"><meta name="description" content="Desk"><meta property="og:image" content="/img/a.png"><meta property="og:site_name" content="Situs"></head>', 'https://contoh.com/x');
  assert.deepEqual(m, { title: 'Judul & Seru', description: 'Desk', site: 'Situs', image: 'https://contoh.com/img/a.png' });
  assert.equal(lp.parseMeta('<meta property="og:image" content="http://a.com/x.png"><title>T</title>', 'https://a.com').image, '', 'gambar http ditolak');
  assert.equal(lp.parseMeta('<title>Hanya Title</title>', 'https://a.com').title, 'Hanya Title');
});

test('preview: URL tidak aman tidak pernah diambil; hasil di-cache', async () => {
  lp._clear(); state.axiosCalls.length = 0;
  for (const u of ['http://contoh.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/', 'ftp://a.com', 'https://user:pw@a.com/', 'bukan url']) assert.equal(await lp.fetchPreview(u), null, u);
  assert.equal(state.axiosCalls.length, 0);
  page = { url: 'https://contoh.com/a', html: '<title>Halo</title><meta property="og:description" content="Dunia">' };
  const a = await lp.fetchPreview('https://contoh.com/a');
  assert.equal(a.title, 'Halo'); assert.equal(a.description, 'Dunia');
  await lp.fetchPreview('https://contoh.com/a');
  assert.equal(state.axiosCalls.length, 1, 'kedua dari cache');
});

test('preview: redirect ke alamat tidak aman diabaikan; bukan HTML = tanpa pratinjau', async () => {
  lp._clear();
  page = { url: 'https://contoh.com/r', status: 302, headers: { location: 'https://127.0.0.1/admin' }, html: '' };
  assert.equal(await lp.fetchPreview('https://contoh.com/r'), null);
  page = { url: 'https://contoh.com/f', headers: { 'content-type': 'application/pdf' }, html: '%PDF' };
  assert.equal(await lp.fetchPreview('https://contoh.com/f'), null);
});

test('preview: endpoint mengembalikan data:null untuk URL tidak valid', async () => {
  const r = await call(ctrl.getPreview, { user: user('u1'), query: { url: 'http://x.com' } });
  assert.equal(r.body.success, true); assert.equal(r.body.data, null);
});
