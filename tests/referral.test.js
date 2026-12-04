const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

// Paket luar (firebase-admin, uuid, dll.) tidak dibutuhkan untuk menguji readBonus: dibuat tiruan bila belum terpasang
const origLoad = Module._load;
Module._load = function (req, ...a) {
  if (/config\/firebase$/.test(req)) return { getDb: () => ({}), admin: {} };
  try { return origLoad.call(this, req, ...a); } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' && !req.startsWith('.')) return new Proxy(function () {}, { get: () => () => ({}), apply: () => ({}) });
    throw e;
  }
};
const { readBonus } = require('../server/controllers/accountController');
Module._load = origLoad;

const mk = (v) => ({ ref: () => ({ once: async () => ({ val: () => v }) }) });

test('referral: belum diatur = bawaan 2 (aktif)', async () => {
  assert.strictEqual(await readBonus(mk(null)), 2);
  assert.strictEqual(await readBonus(mk(undefined)), 2);
});
test('referral: 0 yang diatur owner = nonaktif', async () => {
  assert.strictEqual(await readBonus(mk(0)), 0);
});
test('referral: angka dibatasi 0-20', async () => {
  assert.strictEqual(await readBonus(mk(5)), 5);
  assert.strictEqual(await readBonus(mk(99)), 20);
});
