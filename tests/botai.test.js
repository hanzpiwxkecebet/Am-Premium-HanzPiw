const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let reply = 'Halo, ada yang bisa dibantu?';
let fail = false;
const state = install({ axiosPost: async () => (fail ? { status: 429, data: { error: { message: 'quota' } } } : { status: 200, data: { candidates: [{ content: { parts: [{ text: reply }] } }] } }) });
const bot = require('../server/controllers/botController');
process.env.GEMINI_API_KEY = 'k';

const fresh = (ai = { enabled: true }) => { state.db = new FakeDb({ system: { ai } }); bot._resetAi(); fail = false; return state.db; };
const ask = async (body) => { const res = mockRes(); await bot.askWa({ body }, res); return res; };
const day = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);

test('wa ai: dm selalu dibalas, hitung per nomor', async () => {
  const db = fresh();
  const r = await ask({ from: '6281111111111', name: 'Budi', text: 'halo', chat: 'dm', limit: 3 });
  assert.equal(r.body.data.replied, true); assert.equal(r.body.data.left, 2);
  assert.equal(db.root.botAiUsage[day()].u['6281111111111'], 1);
});

test('wa ai: batas harian per orang & owner tanpa batas', async () => {
  fresh();
  const base = { from: '6282222222222', name: 'A', text: 'tes', chat: 'dm', limit: 2 };
  const ids = [];
  for (let i = 0; i < 3; i++) { bot._resetAi(); ids.push((await ask(base)).body.data); }
  assert.equal(ids[0].replied, true); assert.equal(ids[1].replied, true);
  assert.equal(ids[2].replied, false); assert.equal(ids[2].reason, 'limit');
  bot._resetAi();
  assert.equal((await ask({ ...base, unlimited: true })).body.data.replied, true);
});

test('wa ai: cooldown singkat', async () => {
  fresh();
  const base = { from: '6283333333333', text: 'halo', chat: 'dm', limit: 20 };
  assert.equal((await ask(base)).body.data.replied, true);
  assert.equal((await ask(base)).body.data.reason, 'cooldown');
});

test('wa ai: grup - mention/reply selalu, pertanyaan otomatis, obrolan biasa diabaikan', async () => {
  fresh();
  const g = (o) => { bot._resetAi(); return ask({ from: '6284444444444', name: 'C', chat: 'group', limit: 20, ...o }); };
  assert.equal((await g({ text: 'halo', mentioned: true })).body.data.trigger, 'mention');
  assert.equal((await g({ text: 'oke siap', replyToBot: true })).body.data.trigger, 'reply');
  assert.equal((await g({ text: 'cara pakai generator gimana ya?' })).body.data.trigger, 'question');
  assert.equal((await g({ text: 'cara pakai generator gimana ya?', auto: false })).body.data.reason, 'skip');
  assert.equal((await g({ text: 'wkwkwk mantap bang' })).body.data.reason, 'skip');
  assert.equal((await g({ text: 'cara pakai generator gimana ya?', replyToOther: true })).body.data.reason, 'skip');
});

test('wa ai: mati / tanpa kunci / gagal Gemini mengembalikan kuota', async () => {
  fresh({ enabled: false }); // saklar AI website mati tidak menghalangi AI WhatsApp
  assert.equal((await ask({ from: '6285555555555', text: 'halo', chat: 'dm' })).body.data.replied, true);
  bot._resetAi();
  const db = fresh();
  fail = true;
  const r = await ask({ from: '6285555555555', text: 'halo', chat: 'dm', limit: 5 });
  assert.equal(r.body.data.reason, 'error');
  assert.equal(db.root.botAiUsage[day()].u['6285555555555'], 0);
  delete process.env.GEMINI_API_KEY;
  fresh(); fail = false;
  assert.equal((await ask({ from: '6285555555555', text: 'halo', chat: 'dm' })).body.data.reason, 'nokey');
  process.env.GEMINI_API_KEY = 'k';
});

test('wa ai: input tidak valid', async () => {
  fresh();
  assert.equal((await ask({ from: '1', text: 'x' })).statusCode, 400);
  assert.equal((await ask({ from: '6285555555555', text: '  ' })).statusCode, 400);
});
