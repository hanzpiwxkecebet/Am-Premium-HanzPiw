const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_ADS, cleanAds, adsOf } = require('../server/services/adsService');

test('iklan bawaan: 4 link milik HanzPiw, semua https dan aktif', () => {
  assert.equal(DEFAULT_ADS.length, 4);
  assert.deepEqual(DEFAULT_ADS.map((a) => a.url.split('/')[2]), ['whatsapp.com', 'whatsapp.com', 'chat.whatsapp.com', 'trakteer.id']);
  assert.deepEqual(cleanAds(DEFAULT_ADS).length, 4);
});
test('cleanAds: tolak link bukan https, bersihkan tag, batasi jumlah, id unik', () => {
  const r = cleanAds([
    { title: 'A', url: 'http://x.com/a' },
    { title: 'B', url: 'javascript:alert(1)' },
    { title: '<b>Ok</b>', text: 'hai <script>', url: 'https://x.com/ok', button: '', id: 'dup' },
    { title: 'Kembar', url: 'https://x.com/2', id: 'dup' },
    { title: '', url: 'https://x.com/3' },
  ]);
  assert.equal(r.length, 2);
  assert.equal(r[0].title, 'bOk/b');
  assert.ok(!/[<>]/.test(r[0].text));
  assert.equal(r[0].button, 'BUKA');
  assert.notEqual(r[0].id, r[1].id);
  assert.equal(cleanAds(Array.from({ length: 20 }, (_, i) => ({ title: 't' + i, url: 'https://x.com/' + i }))).length, 8);
  assert.deepEqual(cleanAds('bukan array'), []);
});
test('adsOf: belum diatur -> bawaan; diatur kosong -> kosong', () => {
  assert.equal(adsOf({}).length, 4);
  assert.equal(adsOf({ ads: [] }).length, 0);
});
