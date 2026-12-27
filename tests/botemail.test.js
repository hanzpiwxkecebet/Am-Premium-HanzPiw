const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

const state = install();
const bot = require('../server/controllers/botController');
const pl = require('../server/services/playlistService');

test('bot: tambah email sistem, duplikat & tidak valid dilewati, dihitung ke akun yang dipetakan', async () => {
  state.db = new FakeDb({ usernames: { hanzpiwnot4u: { uid: 'o1' } }, users: { o1: { username: 'hanzpiwnot4u', role: 'owner' } }, emails: { e1: { email: 'a@x.com', status: 'available' } } });
  const r = mockRes();
  await bot.addEmails({ body: { emails: 'a@x.com\nB@x.com\nngawur\nb@x.com', by: 'hanzpiwnot4u' } }, r);
  assert.equal(r.statusCode, 201);
  assert.deepEqual([r.body.data.added, r.body.data.duplicates, r.body.data.invalid], [1, 2, 1]);
  const mails = Object.values(state.db.root.emails).map((e) => e.email).sort();
  assert.deepEqual(mails, ['a@x.com', 'b@x.com']);
  const added = Object.values(state.db.root.emails).find((e) => e.email === 'b@x.com');
  assert.equal(added.addedBy, 'o1');
  const work = Object.values(state.db.root.adminWork || {})[0] || {};
  assert.equal((work.o1 || {}).email, 1);
});

test('bot: semua email sudah ada -> 409; tanpa akun dipetakan tidak mencatat kerja', async () => {
  state.db = new FakeDb({ emails: { e1: { email: 'a@x.com', status: 'available' } } });
  const r = mockRes();
  await bot.addEmails({ body: { emails: ['a@x.com'] } }, r);
  assert.equal(r.statusCode, 409);
  assert.equal(state.db.root.adminWork, undefined);
});

test('playlist: jumlah lagu tidak dibatasi', () => {
  const list = Array.from({ length: 150 }, (_, i) => ({ title: `L${i}`, url: `https://x.test/${i}.mp3` }));
  assert.equal(pl.sanitizePlaylist(list).length, 150);
  assert.equal(pl.readPlaylist(list).length, 150);
});
