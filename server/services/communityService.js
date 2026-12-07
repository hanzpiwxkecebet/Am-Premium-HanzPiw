// Event komunitas di Global Chat: Giveaway & Kuis harian (AI). Logika murni + operasi database.
//   Giveaway: pesan dengan field gv {prize,w,endsAt,minLv,n,done,won[],by}; peserta di chatGv/{msgId}/{uid}
//   Kuis    : pesan dengan field qz {q,opts,n,c,r}; kunci jawaban di chatQuizKey/{id} (tidak bisa dibaca klien), jawaban user di chatQuizAns/{id}/{uid}
//   chatMine/{uid}/{msgId}: catatan "sudah ikut/jawab" per user (dibaca lewat GET /api/chat/mine)
const crypto = require('crypto');
const chat = require('./chatService');
const level = require('./levelService');
const ai = require('./aiService');

const GV_MAX_MIN = 24 * 60, GV_MAX_WIN = 10, GV_WIN_XP = 50;
const QUIZ_DEFAULTS = { enabled: false, hour: 19, room: 'umum', reward: 20, useAi: true, topic: '' };
const QUIZ_WINDOW_MS = 24 * 3600 * 1000;
const MINE_KEEP = 120;

const cleanLine = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().substring(0, max);
const safeId = (s) => String(s || '').replace(/[.#$\[\]\/]/g, '');
const err = (status, message) => Object.assign(new Error(message), { status });

// ───────────────────────── Giveaway ─────────────────────────
function cleanGiveaway(b) {
  const prize = cleanLine(b && b.prize, 80);
  const w = Math.floor(Number(b && b.winners));
  const min = Math.floor(Number(b && b.minutes));
  const minLv = Math.floor(Number(b && b.minLv) || 0);
  if (!prize) throw err(400, 'Isi hadiah giveaway');
  if (!Number.isFinite(w) || w < 1 || w > GV_MAX_WIN) throw err(400, `Jumlah pemenang 1–${GV_MAX_WIN}`);
  if (!Number.isFinite(min) || min < 1 || min > GV_MAX_MIN) throw err(400, 'Durasi 1 menit – 24 jam');
  if (minLv < 0 || minLv > level.LEVEL_MAX) throw err(400, `Level minimal 0–${level.LEVEL_MAX}`);
  return { prize, w, minutes: min, minLv };
}

async function createGiveaway(db, { user, ident, target, body, now = Date.now() }) {
  const g = cleanGiveaway(body);
  const msg = {
    uid: user.uid, name: ident.name, username: ident.username, role: user.role, ts: now,
    text: 'Giveaway dimulai! Ketuk Ikut untuk berpartisipasi.',
    gv: { prize: g.prize, w: g.w, endsAt: now + g.minutes * 60000, minLv: g.minLv, n: 0 },
  };
  const ref = db.ref(chat.messagesPath(target)).push();
  await ref.set(msg);
  return { id: ref.key, gv: msg.gv };
}

async function markMine(db, uid, id, value) {
  await db.ref(`chatMine/${uid}/${id}`).set(value);
  // jaga ukuran: simpan ~120 catatan terbaru (kunci push = berurutan waktu)
  try {
    const all = (await db.ref(`chatMine/${uid}`).once('value')).val() || {};
    const keys = Object.keys(all).sort();
    if (keys.length > MINE_KEEP + 30) await db.ref('/').update(Object.fromEntries(keys.slice(0, keys.length - MINE_KEEP).map((k) => [`chatMine/${uid}/${k}`, null])));
  } catch (e) { /* abaikan */ }
}

async function joinGiveaway(db, { user, target, id, levelOfUser, now = Date.now() }) {
  id = safeId(id);
  const path = `${chat.messagesPath(target)}/${id}`;
  const m = (await db.ref(path).once('value')).val();
  if (!m || !m.gv) throw err(404, 'Giveaway tidak ditemukan');
  if (m.gv.done) throw err(409, 'Giveaway sudah selesai');
  if (now >= m.gv.endsAt) throw err(409, 'Waktu giveaway sudah habis');
  if (m.uid === user.uid) throw err(403, 'Pembuat giveaway tidak ikut');
  if (user.role !== 'owner' && levelOfUser < (m.gv.minLv || 0)) throw err(403, `Butuh minimal Level ${m.gv.minLv}`);
  const claim = await db.ref(`chatGv/${id}/${user.uid}`).transaction((cur) => (cur ? undefined : now));
  if (!claim.committed) return { joined: true, already: true, n: m.gv.n || 0 };
  const cnt = await db.ref(`${path}/gv/n`).transaction((n) => (Number(n) || 0) + 1);
  await markMine(db, user.uid, id, { t: 'gv', ts: now });
  return { joined: true, n: Number(cnt.snapshot.val()) || 1 };
}

const pick = (arr, k) => {
  const a = arr.slice(); const out = [];
  while (a.length && out.length < k) out.push(a.splice(crypto.randomInt(a.length), 1)[0]);
  return out;
};

// Akhiri giveaway: setelah waktu habis (siapa pun yang membuka chat boleh memicu), atau dibatalkan/dipaksa oleh pembuat/owner.
async function finishGiveaway(db, { user, target, id, force, cancel, now = Date.now(), notify }) {
  id = safeId(id);
  const path = `${chat.messagesPath(target)}/${id}`;
  const m = (await db.ref(path).once('value')).val();
  if (!m || !m.gv) throw err(404, 'Giveaway tidak ditemukan');
  if (m.gv.done) return { done: true, already: true, won: m.gv.won || [] };
  const privileged = user && (user.role === 'owner' || user.uid === m.uid);
  if ((force || cancel) && !privileged) throw err(403, 'Hanya pembuat giveaway atau owner');
  if (!force && !cancel && now < m.gv.endsAt) throw err(409, 'Giveaway belum berakhir');
  const claim = await db.ref(`${path}/gv/done`).transaction((cur) => (cur ? undefined : true));
  if (!claim.committed) return { done: true, already: true };
  if (cancel) { await db.ref(`${path}/gv`).update({ cancel: true, endedAt: now }); return { done: true, cancel: true, won: [] }; }
  const entries = (await db.ref(`chatGv/${id}`).once('value')).val() || {};
  const winners = pick(Object.keys(entries), m.gv.w);
  const won = [];
  for (const uid of winners) {
    const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
    won.push({ uid, name: String(u.name || 'User').substring(0, 40), username: String(u.username || '').substring(0, 30) });
  }
  await db.ref(`${path}/gv`).update({ won, endedAt: now, n: Object.keys(entries).length });
  for (const w of won) {
    try {
      await level.award(db, w.uid, 'bonus', { amount: GV_WIN_XP });
      const key = db.ref(`chatMentions/${w.uid}`).push().key;
      await db.ref(`chatMentions/${w.uid}/${key}`).set({ from: 'Giveaway', role: 'ai', text: `Kamu menang giveaway: ${m.gv.prize}`, ts: now });
      if (notify) await notify(w.uid, { title: 'Kamu menang giveaway!', body: m.gv.prize, url: '/chat', tag: 'gv-' + id });
    } catch (e) { /* satu pemenang gagal tidak membatalkan yang lain */ }
  }
  return { done: true, won };
}

// ───────────────────────── Kuis harian ─────────────────────────
const BANK = [
  ['Ibu kota Indonesia saat ini adalah…', ['Bandung', 'Jakarta', 'Surabaya', 'Medan'], 1, 'Jakarta masih berstatus ibu kota; pemindahan ke Nusantara bertahap.'],
  ['Planet terbesar di tata surya adalah…', ['Saturnus', 'Bumi', 'Jupiter', 'Neptunus'], 2, 'Jupiter punya massa lebih dari dua kali semua planet lain digabung.'],
  ['Hasil dari 12 × 12 adalah…', ['124', '144', '122', '154'], 1, '12 × 12 = 144.'],
  ['Bahasa pemrograman yang berjalan di browser adalah…', ['JavaScript', 'COBOL', 'Fortran', 'Assembly'], 0, 'JavaScript dijalankan langsung oleh browser.'],
  ['Gas yang paling banyak di atmosfer Bumi adalah…', ['Oksigen', 'Nitrogen', 'Karbon dioksida', 'Argon'], 1, 'Nitrogen sekitar 78% atmosfer.'],
  ['Sungai terpanjang di Indonesia berada di pulau…', ['Jawa', 'Sumatra', 'Kalimantan', 'Sulawesi'], 2, 'Sungai Kapuas di Kalimantan sekitar 1.140 km.'],
  ['Proklamasi kemerdekaan Indonesia dibacakan pada tahun…', ['1942', '1945', '1949', '1950'], 1, 'Tanggal 17 Agustus 1945.'],
  ['Satuan kecepatan koneksi internet yang umum adalah…', ['Mbps', 'Kg', 'Watt', 'Liter'], 0, 'Mbps = megabit per detik.'],
  ['Hewan darat tercepat di dunia adalah…', ['Singa', 'Cheetah', 'Kuda', 'Macan tutul'], 1, 'Cheetah bisa mencapai sekitar 100 km/jam.'],
  ['Warna campuran biru dan kuning adalah…', ['Hijau', 'Ungu', 'Oranye', 'Cokelat'], 0, 'Biru + kuning = hijau.'],
  ['Singkatan HTML adalah…', ['HyperText Markup Language', 'High Transfer Mode Link', 'Home Tool Markup Language', 'Hyper Tabular Main Layout'], 0, 'HTML dipakai menyusun struktur halaman web.'],
  ['Benua terluas di dunia adalah…', ['Afrika', 'Asia', 'Eropa', 'Amerika Utara'], 1, 'Asia sekitar 30% daratan Bumi.'],
  ['Hasil dari 15% dari 200 adalah…', ['20', '25', '30', '35'], 2, '200 × 0,15 = 30.'],
  ['Alat musik tradisional Jawa Barat dari bambu adalah…', ['Angklung', 'Sasando', 'Tifa', 'Kolintang'], 0, 'Angklung diakui UNESCO sebagai warisan budaya.'],
  ['Organ tubuh yang memompa darah adalah…', ['Paru-paru', 'Hati', 'Jantung', 'Ginjal'], 2, 'Jantung memompa darah ke seluruh tubuh.'],
  ['Format file gambar yang mendukung transparansi adalah…', ['JPG', 'PNG', 'BMP', 'TXT'], 1, 'PNG mendukung kanal alpha (transparan).'],
  ['1 jam sama dengan berapa menit?', ['30', '60', '90', '100'], 1, '1 jam = 60 menit.'],
  ['Mata uang Jepang adalah…', ['Won', 'Yuan', 'Yen', 'Baht'], 2, 'Yen (JPY).'],
  ['Teknologi nirkabel jarak dekat untuk headset adalah…', ['Bluetooth', 'HDMI', 'Ethernet', 'VGA'], 0, 'Bluetooth dipakai untuk perangkat jarak dekat.'],
  ['Bunga nasional Indonesia (puspa bangsa) adalah…', ['Melati', 'Mawar', 'Anggrek', 'Teratai'], 0, 'Melati putih (Jasminum sambac).'],
  ['Akar kuadrat dari 81 adalah…', ['7', '8', '9', '10'], 2, '9 × 9 = 81.'],
  ['Frame per detik yang umum untuk video sinematik adalah…', ['24 fps', '5 fps', '240 fps', '1 fps'], 0, '24 fps adalah standar film.'],
  ['Pencipta lagu kebangsaan "Indonesia Raya" adalah…', ['W.R. Supratman', 'Ismail Marzuki', 'Ki Hajar Dewantara', 'Cornel Simanjuntak'], 0, 'W.R. Supratman menciptakannya tahun 1928.'],
  ['Zat hijau pada daun disebut…', ['Klorofil', 'Hemoglobin', 'Keratin', 'Melanin'], 0, 'Klorofil berperan dalam fotosintesis.'],
  ['Ekstensi file video yang umum adalah…', ['.mp4', '.docx', '.xlsx', '.ttf'], 0, '.mp4 adalah format video yang paling umum.'],
  ['Lambang sila pertama Pancasila adalah…', ['Bintang', 'Rantai', 'Pohon beringin', 'Kepala banteng'], 0, 'Sila pertama: Ketuhanan Yang Maha Esa (bintang).'],
  ['Air mendidih pada suhu (tekanan normal)…', ['50°C', '80°C', '100°C', '120°C'], 2, '100°C pada permukaan laut.'],
  ['Simbol kimia untuk emas adalah…', ['Ag', 'Au', 'Fe', 'Gd'], 1, 'Au dari bahasa Latin aurum.'],
  ['Danau terbesar di Indonesia adalah…', ['Danau Toba', 'Danau Poso', 'Danau Singkarak', 'Danau Maninjau'], 0, 'Danau Toba di Sumatra Utara.'],
  ['Rasio layar video vertikal untuk Reels/TikTok adalah…', ['9:16', '16:9', '4:3', '1:1'], 0, '9:16 adalah format vertikal ponsel.'],
  ['Hari Sumpah Pemuda diperingati setiap tanggal…', ['28 Oktober', '17 Agustus', '2 Mei', '1 Juni'], 0, 'Sumpah Pemuda 28 Oktober 1928.'],
  ['Kata sandi yang paling aman adalah yang…', ['Panjang dan unik', 'Sama di semua akun', 'Nama sendiri', '123456'], 0, 'Panjang, unik, dan tidak dipakai ulang.'],
  ['Hasil dari 7 × 8 adalah…', ['54', '56', '58', '64'], 1, '7 × 8 = 56.'],
  ['Lautan terbesar di Bumi adalah…', ['Atlantik', 'Hindia', 'Pasifik', 'Arktik'], 2, 'Samudra Pasifik.'],
  ['Pendiri Microsoft adalah Bill Gates dan…', ['Paul Allen', 'Steve Jobs', 'Elon Musk', 'Larry Page'], 0, 'Paul Allen, 1975.'],
].map(([q, opts, a, e]) => ({ q, opts, a, e }));

function cleanQuizSettings(input, prev) {
  const i = input && typeof input === 'object' ? input : {};
  const b = Object.assign({}, QUIZ_DEFAULTS, prev || {});
  const hour = Math.floor(Number(i.hour === undefined ? b.hour : i.hour));
  const reward = Math.floor(Number(i.reward === undefined ? b.reward : i.reward));
  const room = String(i.room === undefined ? b.room : i.room);
  return {
    enabled: i.enabled === undefined ? !!b.enabled : i.enabled === true,
    hour: Number.isFinite(hour) ? Math.max(0, Math.min(23, hour)) : QUIZ_DEFAULTS.hour,
    room: chat.isRoom(room) ? room : QUIZ_DEFAULTS.room,
    reward: Number.isFinite(reward) ? Math.max(0, Math.min(200, reward)) : QUIZ_DEFAULTS.reward,
    useAi: i.useAi === undefined ? b.useAi !== false : i.useAi === true,
    topic: cleanLine(i.topic === undefined ? b.topic : i.topic, 80),
  };
}
const quizSettings = (raw) => cleanQuizSettings(raw && typeof raw === 'object' ? raw : {}, QUIZ_DEFAULTS);

// Validasi pertanyaan dari AI (atau dari bank). Mengembalikan null kalau tidak layak.
function validQuestion(x) {
  if (!x || typeof x !== 'object') return null;
  const q = cleanLine(x.q, 200);
  const opts = Array.isArray(x.opts) ? x.opts.map((o) => cleanLine(o, 60)) : [];
  const a = Number(x.a);
  if (!q || opts.length !== 4 || opts.some((o) => !o) || new Set(opts.map((o) => o.toLowerCase())).size !== 4) return null;
  if (!Number.isInteger(a) || a < 0 || a > 3) return null;
  return { q, opts, a, e: cleanLine(x.e, 220) };
}
function parseQuizJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try {
    const o = JSON.parse(s.slice(i, j + 1));
    return validQuestion({ q: o.q || o.question || o.pertanyaan, opts: o.opts || o.options || o.pilihan, a: o.a !== undefined ? o.a : o.answer, e: o.e || o.explanation || o.penjelasan });
  } catch (e) { return null; }
}
const qHash = (q) => crypto.createHash('sha1').update(String(q).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex').substring(0, 10);

async function makeQuestion(db, s, { http, key, model, now = Date.now() }) {
  const hist = (await db.ref('system/quizHistory').once('value')).val() || {};
  const seen = new Set(Object.keys(hist));
  if (s.useAi && key && http) {
    for (let t = 0; t < 2; t++) {
      try {
        const topic = s.topic || 'pengetahuan umum, teknologi, dan budaya Indonesia';
        const text = await ai.askGemini({
          key, model, http, timeoutMs: 15000,
          system: 'Kamu pembuat kuis pilihan ganda berbahasa Indonesia. Balas HANYA JSON valid tanpa teks lain, tanpa markdown: {"q":"pertanyaan","opts":["A","B","C","D"],"a":indeks_jawaban_benar_0_sampai_3,"e":"penjelasan singkat"}. Tepat 4 pilihan berbeda, satu jawaban benar yang pasti benar secara fakta, tingkat mudah-sedang, aman untuk semua umur.',
          contents: [{ role: 'user', parts: [{ text: `Buat 1 pertanyaan kuis baru bertema: ${topic}. Acak posisi jawaban benar. Variasi #${crypto.randomInt(1000)}.` }] }],
        });
        const q = parseQuizJson(text);
        if (q && !seen.has(qHash(q.q))) return Object.assign(q, { src: 'ai' });
      } catch (e) { /* coba lagi / pakai bank */ }
    }
  }
  const fresh = BANK.filter((b) => !seen.has(qHash(b.q)));
  const pool = fresh.length ? fresh : BANK;
  return Object.assign({}, pool[crypto.randomInt(pool.length)], { src: 'bank' });
}

async function postQuiz(db, { settings, http, key, model, aiIdent, force, now = Date.now() }) {
  const day = level.dayKey(now);
  const lock = await db.ref('system/quizState/lock').transaction((cur) => (cur && now - cur < 60000 ? undefined : now));
  if (!lock.committed) return { posted: false, reason: 'lock' };
  try {
    if (!force) {
      const done = (await db.ref('system/quizState/day').once('value')).val();
      if (done === day) return { posted: false, reason: 'done' };
    }
    const q = await makeQuestion(db, settings, { http, key, model, now });
    const room = settings.room;
    const ref = db.ref(chat.messagesPath({ room })).push();
    await db.ref(`chatQuizKey/${ref.key}`).set({ a: q.a, e: q.e });
    await ref.set({
      uid: ai.AI_UID, name: aiIdent.name, username: aiIdent.username, role: 'ai', badge: 'KUIS', ai: true, ts: now,
      text: 'Kuis harian! Jawab sekali saja untuk dapat +' + settings.reward + ' XP kalau benar.',
      qz: { q: q.q, opts: q.opts, n: 0, c: 0, r: settings.reward },
    });
    const upd = { [`system/quizState/ts`]: now, [`system/quizState/id`]: ref.key, [`system/quizState/src`]: q.src, [`system/quizHistory/${qHash(q.q)}`]: now };
    if (!force) upd['system/quizState/day'] = day;
    await db.ref('/').update(upd);
    // simpan riwayat ~60 pertanyaan terakhir
    const hist = (await db.ref('system/quizHistory').once('value')).val() || {};
    const ks = Object.keys(hist).sort((a, b) => hist[a] - hist[b]);
    if (ks.length > 60) await db.ref('/').update(Object.fromEntries(ks.slice(0, ks.length - 60).map((k) => [`system/quizHistory/${k}`, null])));
    return { posted: true, id: ref.key, room, src: q.src };
  } finally {
    await db.ref('system/quizState/lock').remove().catch(() => {});
  }
}

// Dipanggil dari aktivitas chat / pinger: kirim kuis hari ini kalau sudah waktunya.
async function maybePostDaily(db, deps) {
  const now = deps.now || Date.now();
  const s = quizSettings((await db.ref('system/quiz').once('value')).val());
  if (!s.enabled) return { posted: false, reason: 'off' };
  const wibHour = new Date(now + 7 * 3600 * 1000).getUTCHours();
  if (wibHour < s.hour) return { posted: false, reason: 'early' };
  const done = (await db.ref('system/quizState/day').once('value')).val();
  if (done === level.dayKey(now)) return { posted: false, reason: 'done' };
  return postQuiz(db, Object.assign({}, deps, { settings: s, now }));
}

async function answerQuiz(db, { user, target, id, opt, now = Date.now() }) {
  id = safeId(id);
  const path = `${chat.messagesPath(target)}/${id}`;
  const m = (await db.ref(path).once('value')).val();
  if (!m || !m.qz) throw err(404, 'Kuis tidak ditemukan');
  if (now - (m.ts || 0) > QUIZ_WINDOW_MS) throw err(409, 'Kuis ini sudah ditutup');
  opt = Number(opt);
  if (!Number.isInteger(opt) || opt < 0 || opt >= m.qz.opts.length) throw err(400, 'Pilihan tidak valid');
  const key = (await db.ref(`chatQuizKey/${id}`).once('value')).val();
  if (!key) throw err(404, 'Kunci kuis tidak ada');
  const ok = opt === key.a;
  const claim = await db.ref(`chatQuizAns/${id}/${user.uid}`).transaction((cur) => (cur ? undefined : { o: opt, ok, ts: now }));
  if (!claim.committed) throw err(409, 'Kamu sudah menjawab kuis ini');
  await db.ref(`${path}/qz/n`).transaction((n) => (Number(n) || 0) + 1);
  if (ok) await db.ref(`${path}/qz/c`).transaction((n) => (Number(n) || 0) + 1);
  let xp = 0;
  if (ok && m.qz.r > 0) { const r = await level.award(db, user.uid, 'bonus', { amount: m.qz.r, role: user.role }); xp = r.gained || 0; }
  await markMine(db, user.uid, id, { t: 'qz', o: opt, c: key.a, e: key.e || '', ok, xp });
  return { ok, correct: key.a, explain: key.e || '', xp };
}

async function getMine(db, uid) {
  const all = (await db.ref(`chatMine/${uid}`).once('value')).val() || {};
  const keys = Object.keys(all).sort().slice(-MINE_KEEP);
  const out = {};
  keys.forEach((k) => { out[k] = all[k]; });
  return out;
}

module.exports = {
  GV_WIN_XP, QUIZ_DEFAULTS, BANK, cleanGiveaway, createGiveaway, joinGiveaway, finishGiveaway,
  cleanQuizSettings, quizSettings, validQuestion, parseQuizJson, qHash, makeQuestion, postQuiz, maybePostDaily, answerQuiz, getMine, markMine,
};
