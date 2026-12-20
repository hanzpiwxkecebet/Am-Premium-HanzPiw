const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install } = require('./helpers');

install({});
const B = require('../server/services/bannerService');

test('bannerOf: bawaan, link, dan unggahan', () => {
  assert.equal(B.bannerOf('u1', {}).source, 'default');
  assert.equal(B.bannerOf('u1', {}).url, 'https://pomf2.lain.la/f/ff5aa6oc.mp4');
  const l = B.bannerOf('u1', { banner: { k: 'link', url: 'https://x.com/a.gif' } });
  assert.deepEqual([l.source, l.kind], ['link', 'image']);
  const u = B.bannerOf('abcdef', { banner: { k: 'up', v: 5 } });
  assert.equal(u.url, '/api/public/banner/abcdef.mp4?v=5'); assert.equal(u.kind, 'video');
});

test('cleanLink: hanya https dengan ekstensi media', () => {
  assert.equal(B.cleanLink('https://a.com/b.mp4'), 'https://a.com/b.mp4');
  assert.throws(() => B.cleanLink('http://a.com/b.mp4'));
  assert.throws(() => B.cleanLink('https://a.com/b.html'));
  assert.throws(() => B.cleanLink('javascript:alert(1)'));
  assert.throws(() => B.cleanLink('https://u:p@a.com/b.mp4'));
});

test('unggah MP4 per potongan lalu simpan; link & reset membersihkan data unggahan', async () => {
  const db = new FakeDb({ users: { abcdef: { name: 'A' } } });
  const mp4 = Buffer.alloc(600 * 1024, 1); mp4.write('ftyp', 4, 'latin1');
  const st = await B.start(db, 'abcdef', mp4.length);
  assert.equal(st.chunks, 2);
  await B.putChunk(db, 'abcdef', 0, mp4.subarray(0, B.CHUNK).toString('base64'));
  await B.putChunk(db, 'abcdef', 1, mp4.subarray(B.CHUNK).toString('base64'));
  const r = await B.commitUpload(db, 'abcdef');
  assert.equal(r.source, 'upload');
  assert.equal(db.root.users.abcdef.banner.k, 'up');
  assert.ok(db.root.userBannerData.abcdef[1]);
  const l = await B.setLink(db, 'abcdef', 'https://a.com/b.webm');
  assert.equal(l.kind, 'video');
  assert.ok(!db.root.userBannerData || !db.root.userBannerData.abcdef);
  const d = await B.reset(db, 'abcdef');
  assert.equal(d.source, 'default');
});

test('unggahan ditolak: bukan MP4 dan terlalu besar', async () => {
  const db = new FakeDb({});
  await assert.rejects(B.start(db, 'abcdef', B.MAX_BYTES + 1));
  const bad = Buffer.alloc(100, 7);
  await B.start(db, 'abcdef', bad.length);
  await B.putChunk(db, 'abcdef', 0, bad.toString('base64'));
  await assert.rejects(B.commitUpload(db, 'abcdef'), /bukan MP4/);
});
