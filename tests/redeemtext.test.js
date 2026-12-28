const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../public/assets/js/redeem-text.js');

const O = 'https://situs.contoh';
test('limit + kuota + tanggal berakhir (WIB)', () => {
  const t = R.build({ code: 'abcd1234', type: 'limit', value: 10, maxUses: 5, expiresAt: '2026-12-31' }, O);
  assert.match(t, /KODE REDEEM BARU/);
  assert.match(t, /Kode: \*ABCD1234\*/);
  assert.match(t, /Hadiah: \+10 limit generate/);
  assert.match(t, /Kuota: 5 pengguna/);
  assert.match(t, /Berlaku sampai: Kamis, 31 Desember 2026 \(23\.59 WIB\)/);
  assert.match(t, /1\. Buka https:\/\/situs\.contoh/);
  assert.match(t, /siapa cepat dia dapat/);
});
test('premium tanpa batas: tanpa kuota & tanpa tanggal', () => {
  const t = R.build({ code: 'PREM7', type: 'premium', value: '7', maxUses: 0, expiresAt: null, label: 'Event Natal' }, O);
  assert.match(t, /_Event Natal_/);
  assert.match(t, /Hadiah: Premium 7 hari/);
  assert.match(t, /Kuota: Tanpa batas pengguna/);
  assert.match(t, /Berlaku: Tanpa batas waktu/);
  assert.doesNotMatch(t, /siapa cepat/);
});
test('special & text tidak membocorkan nilainya', () => {
  const s = R.build({ code: 'SPC1', type: 'special', value: 'RAHASIA-KEY-123', maxUses: 1 }, O);
  assert.doesNotMatch(s, /RAHASIA/); assert.match(s, /Hadiah spesial/);
  const x = R.build({ code: 'TXT1', type: 'text', value: 'isi prank', maxUses: 1 }, O);
  assert.doesNotMatch(x, /prank/); assert.match(x, /Hadiah kejutan/);
});
test('expiresAt timestamp dari server ikut terbaca', () => {
  const ms = Date.parse('2027-01-02T10:30:00+07:00');
  assert.equal(R.expiryMs(ms), ms);
  assert.match(R.build({ code: 'X', type: 'limit', value: 1, maxUses: 1, expiresAt: ms }, O), /Sabtu, 2 Januari 2027 \(10\.30 WIB\)/);
  assert.equal(R.expiryMs('bukan tanggal'), null);
});

test('teks kode special: jenis hadiah ditulis jelas', () => {
  const t = (value) => R.build({ code: 'ABCD', type: 'special', value, maxUses: 1 }, 'https://x.test');
  assert.match(t('mystery'), /Kotak misteri/);
  assert.match(t('xp2:12'), /Booster XP x2 selama 12 jam/);
  assert.match(t('title:Sultan:5'), /Gelar "Sultan" selama 5 hari/);
  assert.match(t('glow'), /Nama berkilau 3 hari/);
  assert.match(t('chain'), /berantai/);
});
