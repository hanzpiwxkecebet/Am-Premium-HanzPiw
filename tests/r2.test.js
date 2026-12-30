const { test } = require('node:test');
const assert = require('node:assert/strict');
const r2 = require('../server/services/r2Service');

test('SigV4 presign cocok dengan contoh resmi AWS', () => {
  const url = r2.presign({
    method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1',
    ak: 'AKIAIOSFODNN7EXAMPLE', sk: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', expires: 86400, now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});

test('kunci & tipe file R2', () => {
  assert.deepEqual(r2.typeOfName('Lagu Baru.MP3'), { ext: 'mp3', type: 'audio/mpeg' });
  assert.equal(r2.typeOfName('virus.exe'), null);
  assert.match(r2.newKey('mp3'), r2.KEY_RE);
  process.env.R2_PUBLIC_URL = 'https://pub-abc.r2.dev/';
  assert.equal(r2.keyFromUrl('https://pub-abc.r2.dev/songs/0123456789abcdef.mp3'), 'songs/0123456789abcdef.mp3');
  assert.equal(r2.keyFromUrl('https://pub-abc.r2.dev/../x.mp3'), null);
  assert.equal(r2.keyFromUrl('https://evil.com/songs/0123456789abcdef.mp3'), null);
  delete process.env.R2_PUBLIC_URL;
});

test('URL unggah R2 memuat content-type bertanda tangan', () => {
  Object.assign(process.env, { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'ak', R2_SECRET_ACCESS_KEY: 'sk', R2_BUCKET: 'am', R2_PUBLIC_URL: 'https://pub-x.r2.dev' });
  assert.equal(r2.configured(), true);
  const u = r2.uploadUrl('songs/0123456789abcdef.mp3', 'audio/mpeg');
  assert.ok(u.startsWith('https://acc.r2.cloudflarestorage.com/am/songs/0123456789abcdef.mp3?'));
  assert.match(u, /X-Amz-SignedHeaders=content-type%3Bhost/);
  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']) delete process.env[k];
  assert.equal(r2.configured(), false);
});

test('endpoint r2/start: 501 kalau belum diatur, URL unggah kalau sudah', async () => {
  const { mockRes, install } = require('./helpers');
  install({});
  const songs = require('../server/controllers/songController');
  let res = mockRes(); await songs.r2Start({ body: { name: 'a.mp3', size: 5000 }, user: { uid: 'o', role: 'owner' } }, res);
  assert.equal(res.statusCode, 501); assert.equal(res.body.code, 'r2_off');
  Object.assign(process.env, { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'ak', R2_SECRET_ACCESS_KEY: 'sk', R2_BUCKET: 'am', R2_PUBLIC_URL: 'https://pub-x.r2.dev' });
  res = mockRes(); await songs.r2Start({ body: { name: 'Lagu Ku.mp3', size: 5000000 }, user: { uid: 'o', role: 'owner' } }, res);
  assert.equal(res.body.success, true); assert.match(res.body.data.key, /^songs\/[a-f0-9]{16}\.mp3$/); assert.equal(res.body.data.contentType, 'audio/mpeg');
  res = mockRes(); await songs.r2Start({ body: { name: 'x.exe', size: 5000000 }, user: { uid: 'o', role: 'owner' } }, res);
  assert.equal(res.statusCode, 400);
  res = mockRes(); await songs.r2Finish({ body: { key: '../etc/passwd' }, user: { uid: 'o', role: 'owner' } }, res);
  assert.equal(res.statusCode, 400);
  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL']) delete process.env[k];
});

test('cek link: tolak http, IP, localhost; link kosong aman', async () => {
  const { peekAudio } = require('../server/controllers/songController');
  for (const u of ['http://a.com/x.mp3', 'https://127.0.0.1/x.mp3', 'https://localhost/x.mp3', 'https://10.0.0.5/x.mp3', 'javascript:alert(1)', 'ftp://a.com/x']) {
    const r = await peekAudio(u); assert.equal(r.ok, false, u);
  }
});

test('endpoint S3 umum (Backblaze/Supabase): host, awalan, region dipakai', () => {
  Object.assign(process.env, { S3_ENDPOINT: 'https://abc.storage.supabase.co/storage/v1/s3', S3_REGION: 'ap-southeast-1', S3_ACCESS_KEY_ID: 'ak', S3_SECRET_ACCESS_KEY: 'sk', S3_BUCKET: 'lagu', S3_PUBLIC_URL: 'https://abc.supabase.co/storage/v1/object/public/lagu' });
  assert.equal(r2.configured(), true);
  const u = r2.uploadUrl('songs/0123456789abcdef.mp3', 'audio/mpeg');
  assert.ok(u.startsWith('https://abc.storage.supabase.co/storage/v1/s3/lagu/songs/0123456789abcdef.mp3?'));
  assert.match(u, /%2Fap-southeast-1%2Fs3%2Faws4_request/);
  assert.equal(r2.keyFromUrl('https://abc.supabase.co/storage/v1/object/public/lagu/songs/0123456789abcdef.mp3'), 'songs/0123456789abcdef.mp3');
  for (const k of ['S3_ENDPOINT', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET', 'S3_PUBLIC_URL']) delete process.env[k];
  assert.equal(r2.configured(), false);
});
