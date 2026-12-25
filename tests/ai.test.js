const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeDb, install, mockRes } = require('./helpers');

let geminiReply = 'Halo! Coba buka menu Generator ya.';
let geminiFail = false;
const state = install({ axiosPost: async () => (geminiFail ? { status: 429, data: { error: { message: 'quota' } } } : { status: 200, data: { candidates: [{ content: { parts: [{ text: geminiReply }] } }] } }) });
const ai = require('../server/services/aiService');
const ctrl = require('../server/controllers/aiController');

const S = ai.settingsOf({ enabled: true });

test('triggerOf: mention, balasan ke asisten, pertanyaan otomatis', () => {
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'halo @asisten tolong' }, S, null), 'mention');
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'oke makasih' }, S, { uid: ai.AI_UID }), 'reply');
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'gimana cara generate akun?' }, S, null), 'question');
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'ada yang tau kenapa error' }, S, null), 'question');
});
test('triggerOf: tidak membalas obrolan biasa, orang lain, perintah, media, atau dirinya sendiri', () => {
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'wkwkwk iya bener banget' }, S, null), null);
  assert.equal(ai.triggerOf({ uid: 'u1', text: '@budi kamu udah makan?' }, S, null), null, 'ditujukan ke user lain');
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'kamu kenapa sih?' }, S, { uid: 'u2' }), null, 'membalas user lain');
  assert.equal(ai.triggerOf({ uid: 'u1', text: '/closegc umum?' }, S, null), null);
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'apa ini?', img: 'abc' }, S, null), null);
  assert.equal(ai.triggerOf({ uid: ai.AI_UID, text: 'gimana @asisten?' }, S, null), null);
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'gimana cara generate akun?' }, ai.settingsOf({ auto: false }), null), null, 'auto dimatikan');
  assert.equal(ai.triggerOf({ uid: 'u1', text: 'halo @asisten' }, ai.settingsOf({ auto: false }), null), 'mention', 'mention tetap dijawab');
});
test('cleanAi: batas, username, avatar https saja', () => {
  const c = ai.cleanAi({ name: '  Bot<>  ', username: '@Helper', badge: 'verylongbadge', avatar: 'javascript:alert(1)', perDay: 999999, cooldownSec: 1, rooms: ['umum', 'umum', '../x', 'bantuan'] });
  assert.equal(c.username, 'helper'); assert.equal(c.badge, 'VERYLONG'); assert.equal(c.avatar, '');
  assert.equal(c.perDay, 5000); assert.equal(c.cooldownSec, 5); assert.deepEqual(c.rooms, ['umum', 'bantuan']);
  assert.equal(ai.cleanAi({ avatar: 'https://x.com/a.png' }).avatar, 'https://x.com/a.png');
  assert.equal(ai.cleanAi({ username: 'a' }).username, 'asisten', 'username tidak valid -> bawaan');
});
test('sanitizeReply: buang markdown, awalan nama, dan @semua', () => {
  assert.equal(ai.sanitizeReply('Asisten AM: **Halo** @semua, cek ini', S), 'Halo semua, cek ini');
  assert.ok(ai.sanitizeReply('x'.repeat(2000), S).length <= 480);
});
test('buildContents: bergantian user/model dan diawali user', () => {
  const c = ai.buildContents([{ uid: ai.AI_UID, text: 'sisa' }, { uid: 'u1', name: 'Budi', text: 'halo' }, { uid: 'u2', name: 'Sari', text: 'hai' }, { uid: ai.AI_UID, text: 'ya?' }], { name: 'Budi', text: 'tolong' });
  assert.equal(c[0].role, 'user'); assert.match(c[0].parts[0].text, /Budi: halo\nSari: hai/);
  assert.deepEqual(c.map((x) => x.role), ['user', 'model', 'user']);
});

// ─── Controller ──────────────────────────────────────────────
const call = async (fn, req) => { const res = mockRes(); await fn(req, res, () => {}); return res; };
const seed = (aiCfg, msgs) => {
  state.db = new FakeDb({ users: { u1: { name: 'Budi', username: 'budi' } }, system: { ai: aiCfg }, chat: { messages: msgs || {} } });
  ctrl._reset(); geminiFail = false; geminiReply = 'Halo! Coba buka menu Generator ya.'; process.env.GEMINI_API_KEY = 'k';
};
const msg = (o) => Object.assign({ uid: 'u1', name: 'Budi', username: 'budi', role: 'user', ts: Date.now() }, o);
const ask = (id) => call(ctrl.askAi, { user: { uid: 'u1', role: 'user' }, body: { room: 'umum', id } });
const botMsgs = () => Object.values((state.db.root.chat || {}).messages || {}).filter((m) => m.uid === ai.AI_UID);

test('askAi: pertanyaan dijawab sebagai user asisten (role ai, nama, badge, balasan ke pengirim)', async () => {
  seed({ enabled: true, name: 'Asisten AM', badge: 'AI' }, { m1: msg({ text: 'gimana cara generate akun?' }) });
  const r = await ask('m1');
  assert.equal(r.body.data.replied, true);
  const b = botMsgs();
  assert.equal(b.length, 1);
  assert.equal(b[0].role, 'ai'); assert.equal(b[0].name, 'Asisten AM'); assert.equal(b[0].badge, 'AI');
  assert.equal(b[0].reply.id, 'm1'); assert.match(b[0].text, /Generator/);
  const call1 = state.axiosCalls.filter((c) => /generativelanguage/.test(c.url)).pop();
  assert.match(call1.url, /gemini-3\.8-flash/); assert.equal(call1.opts.headers['x-goog-api-key'], 'k');
});
test('askAi: satu pesan hanya dijawab sekali', async () => {
  seed({ enabled: true }, { m1: msg({ text: 'gimana cara generate akun?' }) });
  assert.equal((await ask('m1')).body.data.replied, true);
  ctrl._reset();
  const again = await ask('m1');
  assert.equal(again.body.data.replied, false); assert.equal(again.body.data.reason, 'done');
  assert.equal(botMsgs().length, 1);
});
test('askAi: nonaktif / tanpa API key / room tidak dipilih / room ditutup', async () => {
  seed({ enabled: false }, { m1: msg({ text: 'gimana cara?' }) });
  assert.equal((await ask('m1')).body.data.reason, 'off');
  seed({ enabled: true }, { m1: msg({ text: 'gimana cara?' }) }); delete process.env.GEMINI_API_KEY;
  assert.equal((await ask('m1')).body.data.reason, 'off');
  seed({ enabled: true, rooms: ['bantuan'] }, { m1: msg({ text: 'gimana cara?' }) });
  assert.equal((await ask('m1')).body.data.reason, 'room');
  seed({ enabled: true }, { m1: msg({ text: 'gimana cara?' }) }); state.db.root.chat.closed = { umum: true };
  assert.equal((await ask('m1')).body.data.reason, 'closed');
  assert.equal(botMsgs().length, 0);
});
test('askAi: hanya pengirim aslinya yang bisa memicu; pesan lama/obrolan biasa diabaikan', async () => {
  seed({ enabled: true }, { m1: msg({ uid: 'u2', text: 'gimana cara?' }), m2: msg({ text: 'wkwk iya bener' }), m3: msg({ text: 'gimana cara?', ts: Date.now() - 10 * 60 * 1000 }) });
  assert.equal((await ask('m1')).body.data.reason, 'notfound');
  assert.equal((await ask('m2')).body.data.reason, 'skip');
  assert.equal((await ask('m3')).body.data.reason, 'old');
  assert.equal((await ask('nope')).body.data.reason, 'notfound');
  assert.equal(botMsgs().length, 0);
});
test('askAi: jeda per user & batas harian', async () => {
  seed({ enabled: true, cooldownSec: 60 }, { m1: msg({ text: 'gimana cara A?' }), m2: msg({ text: 'gimana cara B?' }) });
  assert.equal((await ask('m1')).body.data.replied, true);
  assert.equal((await ask('m2')).body.data.reason, 'cooldown');
  seed({ enabled: true, perDay: 10 }, { m1: msg({ text: 'gimana cara A?' }) });
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);
  state.db.root.chat.aiUsage = { [day]: 10 };
  assert.equal((await ask('m1')).body.data.reason, 'daylimit');
});
test('askAi: Gemini gagal -> diam (tidak menulis pesan error ke chat), status error tersimpan', async () => {
  seed({ enabled: true }, { m1: msg({ text: 'gimana cara generate?' }) }); geminiFail = true;
  assert.equal((await ask('m1')).body.data.reason, 'error');
  assert.equal(botMsgs().length, 0);
  seed({ enabled: true }, { m1: msg({ text: '@asisten halo, bisa bantu?' }) }); geminiFail = true;
  assert.equal((await ask('m1')).body.data.reason, 'error');
  assert.equal(botMsgs().length, 0);
  assert.match(state.db.root.system.aiStatus.error, /quota/);
});
test('getAi: info publik untuk klien (mati bila tanpa key)', async () => {
  seed({ enabled: true, rooms: ['umum'] });
  const on = await call(ctrl.getAi, { user: { uid: 'u1' } });
  assert.equal(on.body.data.on, true); assert.deepEqual(on.body.data.rooms, ['umum']);
  delete process.env.GEMINI_API_KEY; ctrl._reset(); seed({ enabled: true }); delete process.env.GEMINI_API_KEY;
  const off = await call(ctrl.getAi, { user: { uid: 'u1' } });
  assert.equal(off.body.data.on, false); assert.deepEqual(off.body.data.rooms, []);
});
test('adminPut: username yang sudah dipakai user ditolak, tersimpan bila bebas', async () => {
  seed({ enabled: false });
  state.db.root.usernames = { budi: { uid: 'u1' } };
  const bad = await call(ctrl.adminPut, { user: { uid: 'own', role: 'owner' }, body: { username: 'budi', enabled: true } });
  assert.equal(bad.statusCode, 409);
  const ok = await call(ctrl.adminPut, { user: { uid: 'own', role: 'owner' }, body: { username: 'helper', enabled: true, rooms: ['umum'] } });
  assert.equal(ok.statusCode, 200);
  assert.equal(state.db.root.system.ai.username, 'helper'); assert.equal(state.db.root.system.ai.enabled, true);
});

test('askGemini: model lama sudah dimatikan -> otomatis pakai model cadangan, dan diingat', async () => {
  const urls = [];
  const http = { post: async (url) => {
    urls.push(url);
    if (/gemini-2\.0-flash:/.test(url)) return { status: 404, data: { error: { message: 'This model models/gemini-2.0-flash is no longer available.' } } };
    return { status: 200, data: { candidates: [{ content: { parts: [{ text: 'halo' }] } }] } };
  } };
  const ai = require('../server/services/aiService');
  const base = { key: 'k', model: 'gemini-2.0-flash', system: 's', contents: [], http };
  assert.equal(await ai.askGemini(base), 'halo');
  assert.match(urls[0], /gemini-2\.0-flash:/); assert.match(urls[1], /gemini-3\.8-flash:/);
  urls.length = 0;
  assert.equal(await ai.askGemini(base), 'halo');           // percobaan berikutnya langsung ke model yang jalan
  assert.equal(urls.length, 1); assert.match(urls[0], /gemini-3\.8-flash:/);
  // error lain (kuota) tidak memicu fallback
  const quota = { post: async () => ({ status: 429, data: { error: { message: 'quota' } } }) };
  await assert.rejects(() => ai.askGemini({ key: 'k', model: 'm-x', system: 's', contents: [], http: quota }), /quota/);
});
