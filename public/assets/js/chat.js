// Global Chat — realtime lewat Firebase Realtime Database (baca), kirim lewat server (/api/chat/*).
// Kalau realtime gagal (Rules belum dipasang / jaringan memblokir), otomatis pindah ke polling tiap 3 detik.
// Semua teks ditampilkan dengan textContent / node DOM (tidak pernah innerHTML), jadi aman dari XSS.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var LABELS = { owner: 'OWNER', righthand: 'TANGAN KANAN', manager: 'MANAGER', admin: 'ADMIN', moderator: 'MOD', premium: 'PREMIUM', user: 'USER' };
  var INITIAL = 60, OLDER = 40, POLL_MS = 6000, MAX_IMG_BYTES = 215 * 1024;

  var S = {
    rooms: [], closed: {},
    uid: '', role: 'user', name: '', username: '',
    msgs: [], byId: {}, stickers: {}, pinsRoom: [], legacyPin: null, pinIdx: 0, pinTimer: 0, pinSheet: false,
    reply: null, img: null, sending: false,
    mode: 'init', db: null, lastTs: 0, hasMore: false, ready: false, newCount: 0,
    unsub: [], msgUnsub: [], polls: {}, target: { room: 'umum' }, dms: {}, ai: { on: false, rooms: [] },
  };
  var list, input;

  var ROOM_LABELS = { umum: 'Umum', jualbeli: 'Jual-Beli', bantuan: 'Bantuan' };
  function isDm() { return !!S.target.dm; }
  function ctxKey() { return isDm() ? [S.uid, S.target.to].sort().join(':') : S.target.room; }
  function msgsPath() { return isDm() ? 'chat/dm/' + ctxKey() + '/messages' : (S.target.room === 'umum' ? 'chat/messages' : 'chat/rooms/' + S.target.room + '/messages'); }
  function tfields() { return isDm() ? { to: S.target.to } : { room: S.target.room }; }
  function tquery() { return isDm() ? 'to=' + encodeURIComponent(S.target.to) : 'room=' + encodeURIComponent(S.target.room); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function icon(name) { var i = el('i', 'ic ic-' + name); return i; }
  function isAdminUp() { return S.role === 'admin' || S.role === 'manager' || S.role === 'righthand' || S.role === 'owner'; }
  function roomLabel(k) { if (ROOM_LABELS[k]) return ROOM_LABELS[k]; for (var i = 0; i < S.rooms.length; i++) if (S.rooms[i].id === k) return S.rooms[i].name; return k; }
  function isStaff() { return S.role === 'moderator' || S.role === 'admin' || S.role === 'manager' || S.role === 'righthand' || S.role === 'owner'; }
  function isOwner() { return S.role === 'owner'; }

  // ─── Waktu (WIB) ──────────────────────────────────────────
  var TZ = 'Asia/Jakarta';
  function fmtTime(ts) { return new Date(ts).toLocaleTimeString('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':'); }
  function dayKey(ts) { return new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ }); }
  function fmtDay(ts) {
    var k = dayKey(ts), now = Date.now();
    if (k === dayKey(now)) return 'Hari ini';
    if (k === dayKey(now - 86400000)) return 'Kemarin';
    return new Date(ts).toLocaleDateString('id-ID', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ─── Teks: link + @mention (node DOM, bukan innerHTML) ────
  var RICH_RE = /(https?:\/\/[^\s<>"']+)|(@[A-Za-z0-9_.]{2,30})/g;
  function mentionsMe(m) {
    if (!S.username || !m.text) return false;
    var re = new RegExp('(^|[^A-Za-z0-9_.])@' + S.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'i');
    return re.test(m.text);
  }
  function richText(text) {
    var box = el('div', 'cm-text');
    var last = 0, m;
    RICH_RE.lastIndex = 0;
    while ((m = RICH_RE.exec(text))) {
      if (m.index > last) box.appendChild(document.createTextNode(text.slice(last, m.index)));
      if (m[1]) {
        var url = m[1], tail = '';
        var t = /[.,;:!?)\]]+$/.exec(url);
        if (t) { tail = t[0]; url = url.slice(0, -tail.length); }
        var a = el('a', null, url);
        a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
        box.appendChild(a);
        if (tail) box.appendChild(document.createTextNode(tail));
      } else {
        var me = S.username && m[2].slice(1).toLowerCase() === S.username.toLowerCase();
        box.appendChild(el('span', 'cm-mention' + (me ? ' me' : ''), m[2]));
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) box.appendChild(document.createTextNode(text.slice(last)));
    return box;
  }

  // ─── Pratinjau link (satu kartu per pesan, dimuat saat terlihat) ───
  var pvCache = {};
  function firstUrl(text) {
    var m = /https:\/\/[^\s<>"']+/i.exec(text || '');
    if (!m) return '';
    return m[0].replace(/[.,;:!?)\]]+$/, '');
  }
  function fetchPv(url) {
    if (!pvCache[url]) pvCache[url] = AMApp.apiCall('GET', '/api/chat/preview?url=' + encodeURIComponent(url)).then(function (r) { return r.data || null; }).catch(function () { return null; });
    return pvCache[url];
  }
  function previewEl(text) {
    var url = firstUrl(text);
    if (!url || /\.(png|jpe?g|gif|webp)(\?|$)/i.test(url)) return null;
    var box = el('div', 'cm-pv');
    var paint = function () {
      fetchPv(url).then(function (d) {
        if (!d) { box.remove(); return; }
        var a = el('a', 'cm-pv-card'); a.href = d.url || url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
        if (d.image && !dsOn()) { var im = el('img', 'cm-pv-img'); im.src = d.image; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.addEventListener('error', function () { im.remove(); }); a.appendChild(im); }
        var tx = el('div', 'cm-pv-tx');
        if (d.site) tx.appendChild(el('span', 'cm-pv-site', d.site));
        if (d.title) tx.appendChild(el('b', 'cm-pv-t', d.title));
        if (d.description) tx.appendChild(el('span', 'cm-pv-d', d.description));
        a.appendChild(tx);
        box.textContent = ''; box.appendChild(a);
        if (S.stick) scrollBottom();
      });
    };
    if (dsOn()) {
      var host = ''; try { host = new URL(url).hostname; } catch (e) { /* abaikan */ }
      box.appendChild(tapToLoad('Ketuk untuk pratinjau ' + host + ' (hemat data)', function () { paint(); return box.cloneNode(false); }));
    } else if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es[0] && es[0].isIntersecting) { io.disconnect(); paint(); } }, { root: list });
      io.observe(box);
    } else paint();
    return box;
  }

  // ─── Avatar ───────────────────────────────────────────────
  var avaCache = {}, avaPending = {}, avaTimer = null;
  function setAva(d, url) {
    if (!url) return;
    d.textContent = '';
    if (window.Utils && Utils.isAnimUrl(url)) { d.appendChild(Utils.mediaEl(url, 'border-radius:50%')); return; } // PP bergerak (GIF/MP4)
    var img = el('img'); img.alt = ''; img.src = url; img.loading = 'lazy';
    d.appendChild(img);
  }
  function avatarEl(uid, name, fr) {
    var d = el('div', 'cm-ava' + (fr && fr !== 'none' ? ' frm fr-' + fr : ''), (String(name || '?').trim().charAt(0) || '?').toUpperCase());
    d.setAttribute('data-uid', uid);
    if (avaCache[uid]) setAva(d, avaCache[uid]);
    else if (!(uid in avaCache)) { avaPending[uid] = 1; clearTimeout(avaTimer); avaTimer = setTimeout(flushAvatars, 150); }
    return d;
  }
  function flushAvatars() {
    var uids = Object.keys(avaPending).slice(0, 30);
    if (!uids.length) return;
    uids.forEach(function (u) { delete avaPending[u]; });
    AMApp.apiCall('GET', '/api/chat/avatars?uids=' + encodeURIComponent(uids.join(','))).then(function (r) {
      uids.forEach(function (u) { avaCache[u] = (r.data && r.data[u]) || ''; });
    }).catch(function () {
      uids.forEach(function (u) { avaCache[u] = ''; });
    }).then(function () {
      var nodes = document.querySelectorAll('.cm-ava');
      for (var i = 0; i < nodes.length; i++) { var c = avaCache[nodes[i].getAttribute('data-uid')]; if (c && !nodes[i].firstElementChild) setAva(nodes[i], c); }
      if (Object.keys(avaPending).length) flushAvatars();
    });
  }

  // ─── Render pesan ─────────────────────────────────────────
  // Kelas garis bubble berjalan per role (CSS: .cm-bub.r-<role>)
  function roleCls(role, lv) { if (lv >= 100 && role !== 'ai') return ' r-fire'; return { owner: 1, righthand: 1, manager: 1, admin: 1, moderator: 1, premium: 1, ai: 1 }[role] ? ' r-' + role : ''; }
  function lvTier(l) { return l >= 100 ? 'tmax' : l >= 60 ? 't3' : l >= 30 ? 't2' : l >= 10 ? 't1' : ''; }
  function lvChip(l) {
    var c = el('span', 'lvchip cm-lv ' + lvTier(l));
    if (l >= 100) { c.appendChild(icon('flame')); c.appendChild(document.createTextNode('MAX')); } else c.textContent = 'Lv ' + l;
    return c;
  }
  // Juara mingguan (peringkat 1-4): uid -> rank. Bingkai & gelar mengikuti juara minggu berjalan, bukan tersimpan di pesan lama.
  var CH = {};
  var CH_TITLE = { 1: 'Raja', 2: 'Pangeran', 3: 'Ksatria', 4: 'Pendekar' };
  function chFrame(uid) { return { 1: 'raja', 2: 'pangeran', 3: 'ksatria' }[CH[uid]] || ''; }
  function chChip(r) { var c = el('span', 'chchip c' + r); if (r === 1) c.appendChild(icon('crown')); c.appendChild(document.createTextNode(CH_TITLE[r])); return c; }
  function loadChamps() {
    AMApp.apiCall('GET', '/api/auth/champions').then(function (r) {
      var c = r && r.data && r.data.current; CH = {};
      if (c && c.ranks) c.ranks.forEach(function (x) { CH[x.uid] = x.rank; });
    }).catch(function () { /* opsional */ });
  }
  function badgeEl(role, label) {
    if (role === 'ai') return el('span', 'badge badge-ai', label || 'AI');
    if (!LABELS[role]) return null;
    return el('span', 'badge ' + Auth.getRoleBadgeClass(role), LABELS[role]);
  }
  function dsOn() { return !!(window.AMDataSaver && window.AMDataSaver.active()); }
  // Hemat data: gambar baru diunduh setelah diketuk
  function tapToLoad(label, load) {
    var b = el('button', 'ds-tap', label); b.type = 'button';
    b.addEventListener('click', function (e) { e.stopPropagation(); var p = b.parentNode; if (p) { var n = load(); p.replaceChild(n, b); } });
    return b;
  }
  function stickerNode(id) {
    var meta = S.stickers[id];
    var url = '/api/chat/sticker/' + encodeURIComponent(id);
    if (meta && meta.m === 'video/webm') {
      var v = el('video', 'cm-st'); v.src = url; v.autoplay = !dsOn(); v.preload = dsOn() ? 'none' : 'auto'; v.loop = true; v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
      v.addEventListener('loadeddata', function () { markOpaque(v, v.videoWidth, v.videoHeight); });
      return v;
    }
    var im = el('img', 'cm-st'); im.src = url; im.alt = 'stiker'; im.loading = 'lazy';
    im.addEventListener('load', function () { markOpaque(im, im.naturalWidth, im.naturalHeight); });
    return im;
  }
  // Stiker tanpa latar transparan (GIF/meme persegi): garis efek mengikuti bubble pesan, bukan kotak medianya.
  // Stiker transparan tetap diberi garis mengikuti bentuk stikernya.
  function markOpaque(node, w, h) {
    try {
      if (!w || !h) return;
      var c = document.createElement('canvas'); c.width = 24; c.height = 24;
      var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(node, 0, 0, 24, 24);
      var d = g.getImageData(0, 0, 24, 24).data, pts = [[1, 1], [22, 1], [1, 22], [22, 22], [12, 1], [12, 22], [1, 12], [22, 12]], solid = 0;
      pts.forEach(function (p) { if (d[(p[1] * 24 + p[0]) * 4 + 3] > 245) solid++; });
      if (solid === pts.length) { var b = node.closest && node.closest('.cm-bub'); if (b) b.classList.add('cm-opq'); }
    } catch (e) { /* kalau tidak bisa dibaca, tetap pakai garis mengikuti stiker */ }
  }
  function act(cls, ic, label, fn) {
    var b = el('button', 'cm-act ' + cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    b.appendChild(icon(ic));
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
    return b;
  }
  // ─── Polling ──────────────────────────────────────────────
  function pollEl(m) {
    var box = el('div', 'cm-poll'); box.setAttribute('data-poll', m.id);
    var pq = el('div', 'cm-poll-q'); pq.appendChild(icon('poll')); pq.appendChild(el('span', null, m.poll.q)); box.appendChild(pq);
    var votes = S.polls[m.id] || {}, total = Object.keys(votes).length, mine = votes[S.uid];
    var counts = m.poll.opts.map(function (_, i) { return Object.keys(votes).filter(function (u) { return votes[u] === i; }).length; });
    m.poll.opts.forEach(function (o, i) {
      var pct = total ? Math.round(counts[i] * 100 / total) : 0;
      var b = el('button', 'cm-poll-o' + (mine === i ? ' on' : '')); b.type = 'button';
      var bar = el('span', 'cm-poll-bar'); bar.style.width = pct + '%';
      b.appendChild(bar);
      b.appendChild(el('span', 'cm-poll-t', o));
      b.appendChild(el('span', 'cm-poll-n', counts[i] + ' · ' + pct + '%'));
      b.addEventListener('click', function (e) { e.stopPropagation(); vote(m, i); });
      box.appendChild(b);
    });
    box.appendChild(el('div', 'cm-poll-f', total + ' suara · ketuk lagi untuk batal'));
    return box;
  }
  async function vote(m, i) {
    try {
      var r = await AMApp.apiCall('POST', '/api/chat/vote', Object.assign({ id: m.id, opt: i }, tfields()));
      S.polls[m.id] = r.votes || {}; redrawMsg(m.id);
    } catch (e) { Toast.error(e.message || 'Gagal memilih'); }
  }
  function repaintPolls() { Object.keys(S.byId).forEach(function (id) { if (S.byId[id].poll) redrawMsg(id); }); }

  // ─── Pesan suara ──────────────────────────────────────────
  var curAudio = null;
  function fmtDur(n) { n = Math.max(0, Math.round(n || 0)); return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2); }
  function voiceEl(m) {
    var box = el('div', 'cm-voice');
    var btn = el('button', 'cm-voice-b'); btn.type = 'button'; btn.setAttribute('aria-label', 'Putar pesan suara');
    var bar = el('div', 'cm-voice-bar'), fill = el('span'); bar.appendChild(fill);
    var t = el('span', 'cm-voice-t', fmtDur(m.dur));
    var audio = null, loading = false;
    function stop() { if (audio) { audio.pause(); } btn.classList.remove('on'); }
    btn.addEventListener('click', async function (e) {
      e.stopPropagation();
      if (audio && !audio.paused) { stop(); return; }
      if (curAudio && curAudio !== audio) { try { curAudio.pause(); } catch (x) { /* abaikan */ } }
      if (!audio) {
        if (loading) return; loading = true; btn.classList.add('load');
        try {
          var blob = await fetch('/api/chat/media/' + encodeURIComponent(m.voice)).then(function (r) { if (!r.ok) throw new Error('gagal'); return r.blob(); });
          audio = new Audio(URL.createObjectURL(blob));
          audio.addEventListener('timeupdate', function () { fill.style.width = (audio.duration ? audio.currentTime / audio.duration * 100 : 0) + '%'; t.textContent = fmtDur(audio.currentTime); });
          audio.addEventListener('ended', function () { btn.classList.remove('on'); fill.style.width = '0'; t.textContent = fmtDur(m.dur); });
          audio.addEventListener('pause', function () { btn.classList.remove('on'); });
        } catch (err) { Toast.error('Pesan suara gagal dimuat'); loading = false; btn.classList.remove('load'); return; }
        loading = false; btn.classList.remove('load');
      }
      curAudio = audio; btn.classList.add('on'); audio.play().catch(function () { btn.classList.remove('on'); });
    });
    box.appendChild(btn); box.appendChild(bar); box.appendChild(t);
    return box;
  }
  var REC = { mr: null, chunks: [], t0: 0, timer: null, stream: null };
  async function startRec() {
    if (REC.mr) return;
    if (!(navigator.mediaDevices && window.MediaRecorder)) { Toast.error('Browser tidak mendukung rekam suara'); return; }
    try { REC.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { Toast.error('Izin mikrofon ditolak'); return; }
    var types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'], mime = '';
    for (var i = 0; i < types.length; i++) { if (MediaRecorder.isTypeSupported(types[i])) { mime = types[i]; break; } }
    try { REC.mr = new MediaRecorder(REC.stream, Object.assign({ audioBitsPerSecond: 20000 }, mime ? { mimeType: mime } : {})); }
    catch (e) { Toast.error('Gagal memulai rekaman'); stopStream(); return; }
    REC.chunks = []; REC.t0 = Date.now(); REC.cancel = false;
    REC.mr.ondataavailable = function (e) { if (e.data && e.data.size) REC.chunks.push(e.data); };
    REC.mr.onstop = finishRec;
    REC.mr.start();
    $('chat-rec').classList.add('show'); $('chat-mic-btn').classList.add('on'); syncAct();
    REC.timer = setInterval(function () {
      var sec = (Date.now() - REC.t0) / 1000;
      $('chat-rec-t').textContent = fmtDur(sec) + ' / 1:00';
      if (sec >= 60) stopRec(false);
    }, 250);
  }
  function stopStream() { if (REC.stream) { REC.stream.getTracks().forEach(function (t) { t.stop(); }); REC.stream = null; } }
  function stopRec(cancel) {
    if (!REC.mr) return;
    REC.cancel = !!cancel; clearInterval(REC.timer);
    $('chat-rec').classList.remove('show'); $('chat-mic-btn').classList.remove('on');
    try { REC.mr.stop(); } catch (e) { finishRec(); }
  }
  async function finishRec() {
    var mr = REC.mr; REC.mr = null; stopStream(); syncAct();
    var dur = Math.min(60, Math.max(1, Math.round((Date.now() - REC.t0) / 1000)));
    if (REC.cancel || !REC.chunks.length || dur < 1) return;
    var type = (mr && mr.mimeType) || 'audio/webm';
    var blob = new Blob(REC.chunks, { type: type });
    if (blob.size > 225 * 1024) { Toast.error('Rekaman terlalu besar, coba lebih singkat'); return; }
    var dataUrl = await new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.readAsDataURL(blob); });
    dataUrl = String(dataUrl).replace(/^data:([^;,]+)[^,]*;base64,/, function (_, mt) { return 'data:' + mt.split(';')[0] + ';base64,'; });
    if (S.sending) return;
    setSending(true);
    try {
      var up = await AMApp.apiCall('POST', '/api/chat/voice', { data: dataUrl }, {}, 30000);
      var payload = { voice: up.data.id, dur: dur };
      if (S.reply) payload.reply = S.reply.id;
      await post(payload);
      clearReply(); S.stick = true;
      if (S.mode === 'poll') pollOnce();
    } catch (e) { Toast.error(e.message || 'Gagal mengirim suara'); }
    finally { setSending(false); }
  }

  // ─── Reaksi emoji ─────────────────────────────────────────
  var RX = { like: 1, love: 1, haha: 1, wow: 1, sad: 1, pray: 1 };   // emoji custom: gambar SVG di /assets/emoji (kelas .cx-<kunci>)
  function cx(k) { return el('i', 'cx cx-' + k); }
  function reactsEl(m) {
    var r = m.reactions; if (!r) return null;
    var keys = Object.keys(RX).filter(function (k) { return r[k] && Object.keys(r[k]).length; });
    if (!keys.length) return null;
    var box = el('div', 'cm-reacts');
    keys.forEach(function (k) {
      var n = Object.keys(r[k]).length, mine = !!r[k][S.uid];
      var b = el('button', 'cm-react' + (mine ? ' on' : '')); b.type = 'button'; b.appendChild(cx(k)); b.appendChild(el('span', null, String(n)));
      b.addEventListener('click', function (e) { e.stopPropagation(); sendReact(m, k); });
      box.appendChild(b);
    });
    return box;
  }
  function closeReactPicker() { var p = document.getElementById('cm-rxpick'); if (p) p.remove(); }
  function openReactPicker(m, anchor) {
    var had = document.getElementById('cm-rxpick'); closeReactPicker(); if (had && had._for === m.id) return;
    var p = el('div', 'cm-rxpick'); p.id = 'cm-rxpick'; p._for = m.id;
    Object.keys(RX).forEach(function (k) {
      var b = el('button'); b.type = 'button'; b.setAttribute('aria-label', k); b.appendChild(cx(k));
      b.addEventListener('click', function (e) { e.stopPropagation(); closeReactPicker(); sendReact(m, k); });
      p.appendChild(b);
    });
    document.body.appendChild(p);
    var r = anchor.getBoundingClientRect();
    var w = p.offsetWidth;
    p.style.top = Math.max(8, r.top - p.offsetHeight - 6) + 'px';
    p.style.left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8) + 'px';
  }
  document.addEventListener('click', closeReactPicker);
  async function sendReact(m, k) {
    // update langsung (optimis), lalu selaraskan dengan jawaban server
    var cur = m.reactions || (m.reactions = {});
    var had = !!(cur[k] && cur[k][S.uid]);
    if (had) { delete cur[k][S.uid]; if (!Object.keys(cur[k]).length) delete cur[k]; }
    else { (cur[k] = cur[k] || {})[S.uid] = true; }
    redrawMsg(m.id);
    try {
      var r = await AMApp.apiCall('POST', '/api/chat/react', Object.assign({ id: m.id, emoji: k }, tfields()));
      if (S.byId[m.id]) { S.byId[m.id].reactions = r.reactions || {}; redrawMsg(m.id); }
    } catch (e) { Toast.error(e.message || 'Gagal memberi reaksi'); }
  }
  function redrawMsg(id) {
    var m = S.byId[id]; if (!m || !S.ready) return;
    var row = list.querySelector('.cm-row[data-id="' + id + '"]');
    if (row) { row.replaceWith(buildMsg(m)); updateSeen(); }
  }
  function updateMsg(v) {
    var old = S.byId[v.id]; if (!old) return;
    old.reactions = v.reactions || null;
    if (v.text !== undefined) old.text = v.text;
    old.edited = !!v.edited; old.editedAt = v.editedAt || 0;
    if (v.gv) old.gv = v.gv;
    if (v.qz) old.qz = v.qz;
    redrawMsg(v.id);
  }

  function buildMsg(m) {
    var mine = m.uid === S.uid;
    var row = el('div', 'cm-row' + (mine ? ' mine' : ''));
    row.setAttribute('data-id', m.id);
    if (!mine) row.appendChild(avatarEl(m.uid, m.name, chFrame(m.uid) || m.fr));
    var col = el('div', 'cm-col');
    var onlySticker = !!m.st && !m.text;
    var bub = el('div', 'cm-bub' + roleCls(m.role, m.lv) + (onlySticker ? ' sticker' : '') + (m.champ ? ' cm-champ' : '') + (!mine && mentionsMe(m) ? ' mention' : ''));

    if (!mine) {
      var head = el('div', 'cm-head');
      var nm = el('button', 'cm-name' + (CH[m.uid] === 1 ? ' nm-raja' : m.role === 'premium' ? ' nm-premium' : '') + (m.gw ? ' nm-glow' : ''), m.name || 'User'); nm.type = 'button';
      nm.title = m.username ? 'Sebut @' + m.username : '';
      nm.addEventListener('click', function () { if (m.username) insertMention(m.username); });
      head.appendChild(nm);
      var bd = badgeEl(m.role, m.badge); if (bd) head.appendChild(bd);
      if (m.lv && m.role !== 'ai') head.appendChild(lvChip(m.lv));
      if (CH[m.uid]) head.appendChild(chChip(CH[m.uid]));
      if (m.tt) head.appendChild(el('span', 'cm-ttl', String(m.tt).slice(0, 20)));
      bub.appendChild(head);
    } else {
      // Pesan sendiri: tampilkan role-mu juga
      var mh = el('div', 'cm-head'); mh.style.justifyContent = 'flex-end';
      mh.appendChild(el('span', 'cm-name' + (m.gw ? ' nm-glow' : ''), 'Kamu'));
      var mb = badgeEl(m.role || 'user'); if (mb) mh.appendChild(mb);
      if (m.lv) mh.appendChild(lvChip(m.lv));
      if (CH[S.uid]) mh.appendChild(chChip(CH[S.uid]));
      if (m.tt) mh.appendChild(el('span', 'cm-ttl', String(m.tt).slice(0, 20)));
      bub.appendChild(mh);
    }
    if (m.reply) {
      var q = el('div', 'cm-quote');
      q.appendChild(el('b', null, m.reply.name || 'User'));
      q.appendChild(el('span', null, m.reply.text || ''));
      q.addEventListener('click', function () { jumpTo(m.reply.id); });
      bub.appendChild(q);
    }
    if (m.img) {
      var mkImg = function () {
        var im = el('img', 'cm-img'); im.src = '/api/chat/media/' + encodeURIComponent(m.img); im.alt = 'gambar'; im.loading = 'lazy';
        im.addEventListener('click', function () { lightbox(im.src); });
        im.addEventListener('load', function () { if (S.stick) scrollBottom(); });
        return im;
      };
      bub.appendChild(dsOn() ? tapToLoad('Ketuk untuk memuat gambar (hemat data)', mkImg) : mkImg());
    }
    if (m.poll) bub.appendChild(pollEl(m));
    if (m.gv) bub.appendChild(gvEl(m));
    if (m.qz) bub.appendChild(qzEl(m));
    if (m.voice) bub.appendChild(voiceEl(m));
    if (m.song) bub.appendChild(songCard(m.song));
    if (m.st) bub.appendChild(stickerNode(m.st));
    if (m.text && !m.gv && !m.qz) bub.appendChild(richText(m.text));
    if (m.text && !m.poll && !m.gv && !m.qz) { var pvx = previewEl(m.text); if (pvx) bub.appendChild(pvx); }
    try { if (window.AMEmoji) AMEmoji.render(bub); } catch (e) { /* abaikan */ }

    var rx = reactsEl(m); if (rx) bub.appendChild(rx);

    var foot = el('div', 'cm-foot');
    foot.appendChild(el('span', 'cm-time', fmtTime(m.ts)));
    if (m.edited) foot.appendChild(el('span', 'cm-edited', ' · ' + (window.I18n ? I18n.t('diedit', 'edited') : 'diedit')));
    bub.appendChild(foot);

    // Aksi (reaksi, balas, pin, hapus) muncul saat gelembung diketuk
    var acts = el('div', 'cm-acts');
    var rb = el('button', 'cm-act cm-reactbtn'); rb.type = 'button'; rb.title = 'Beri reaksi'; rb.setAttribute('aria-label', 'Beri reaksi'); rb.appendChild(icon('react'));
    rb.addEventListener('click', function (e) { e.stopPropagation(); openReactPicker(m, rb); });
    acts.appendChild(rb);
    acts.appendChild(act('', 'reply', 'Balas', function () { setReply(m); row.classList.remove('open'); }));
    if (isStaff()) acts.appendChild(act('', 'pin', 'Pin pesan', function () { pinMsg(m); row.classList.remove('open'); }));
    if (canEdit(m)) acts.appendChild(act('', 'pencil', 'Edit', function () { setEdit(m); row.classList.remove('open'); }));
    if (mine || isStaff()) acts.appendChild(act('danger', 'trash', 'Hapus', function () { delMsg(m); }));
    bub.addEventListener('click', function (e) {
      if (e.target.closest('a, button, img, video, .cm-song, .cm-voice, .cm-poll, .cm-ev')) return;
      var was = row.classList.contains('open');
      var o = list.querySelectorAll('.cm-row.open'); for (var i = 0; i < o.length; i++) o[i].classList.remove('open');
      closeReactPicker();
      if (!was) row.classList.add('open');
    });

    col.appendChild(bub);
    col.appendChild(acts);
    row.appendChild(col);

    // Geser pesan ke kanan untuk membalas
    (function () {
      var hint = el('div', 'cm-swhint'); hint.appendChild(icon('reply')); row.appendChild(hint);
      var sx = 0, sy = 0, dx = 0, on = false, dec = false, buzz = false, TH = 64;
      row.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1 || e.target.closest('input, textarea, video, audio, .cm-voice, .cm-song, .cm-poll')) { on = false; return; }
        sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; on = true; dec = false; buzz = false;
      }, { passive: true });
      row.addEventListener('touchmove', function (e) {
        if (!on) return;
        var x = e.touches[0].clientX - sx, y = e.touches[0].clientY - sy;
        if (!dec) {
          if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
          dec = true;
          if (!(x > 0 && Math.abs(x) > Math.abs(y) * 1.4)) { on = false; return; }
          row.classList.add('swiping');
        }
        dx = Math.max(0, Math.min(x, 100));
        bub.style.transform = 'translateX(' + (dx * 0.75) + 'px)';
        row.style.setProperty('--sw', Math.min(1, dx / TH).toFixed(2));
        if (dx >= TH && !buzz) { buzz = true; try { navigator.vibrate && navigator.vibrate(12); } catch (er) { /* abaikan */ } }
        if (dx < TH) buzz = false;
      }, { passive: true });
      function end() {
        var was = row.classList.contains('swiping'), go = was && dx >= TH;
        on = false; dx = 0;
        if (!was) return;
        row.classList.remove('swiping'); bub.style.transform = ''; row.style.removeProperty('--sw');
        if (go) setReply(m);
      }
      row.addEventListener('touchend', end);
      row.addEventListener('touchcancel', end);
    })();
    return row;
  }

  function dayEl(ts) { var d = el('div', 'chat-day', fmtDay(ts)); d.setAttribute('data-day', dayKey(ts)); return d; }

  function distFromBottom() { return list.scrollHeight - list.scrollTop - list.clientHeight; }
  function scrollBottom() { list.scrollTop = list.scrollHeight; }
  S.stick = true;
  function nearBottom() { return distFromBottom() < 140; }

  function renderAll() {
    var keep = distFromBottom();
    var frag = document.createDocumentFragment();
    if (S.hasMore) {
      var more = el('button', 'chat-more', 'Muat pesan lama'); more.type = 'button'; more.id = 'chat-more';
      more.addEventListener('click', loadOlder);
      frag.appendChild(more);
    }
    var prevDay = '';
    S.msgs.forEach(function (m) {
      var k = dayKey(m.ts);
      if (k !== prevDay) { frag.appendChild(dayEl(m.ts)); prevDay = k; }
      frag.appendChild(buildMsg(m));
    });
    if (!S.msgs.length && S.ready) frag.appendChild(el('div', 'chat-empty', 'Belum ada pesan. Jadilah yang pertama menyapa!'));
    list.textContent = '';
    list.appendChild(frag);
    list.scrollTop = list.scrollHeight - list.clientHeight - keep;
  }

  function addMsg(m) {
    if (!m || !m.id || S.byId[m.id]) return;
    S.byId[m.id] = m;
    if (m.ts > S.lastTs) S.lastTs = m.ts;
    var last = S.msgs[S.msgs.length - 1];
    if (last && m.ts < last.ts) {            // datang tidak berurutan (jarang): urutkan ulang
      S.msgs.push(m); S.msgs.sort(function (a, b) { return a.ts - b.ts; });
      if (S.ready) renderAll();
      return;
    }
    S.msgs.push(m);
    if (!S.ready) return;                     // saat muat awal: digambar sekali di akhir
    var wasNear = nearBottom() || m.uid === S.uid;
    var emp = list.querySelector('.chat-empty'); if (emp) emp.remove();
    if (!last || dayKey(last.ts) !== dayKey(m.ts)) list.appendChild(dayEl(m.ts));
    list.appendChild(buildMsg(m));
    if (wasNear) scrollBottom();
    else { S.newCount++; showNew(); }
    updateSeen(); markRead();
  }
  function removeMsg(id) {
    if (!S.byId[id]) return;
    delete S.byId[id];
    S.msgs = S.msgs.filter(function (m) { return m.id !== id; });
    if (S.ready) renderAll();
  }
  function showNew() { var b = $('chat-new'); b.textContent = ''; b.appendChild(icon('down')); b.appendChild(document.createTextNode(S.newCount + ' pesan baru')); b.classList.add('show'); }
  function hideNew() { S.newCount = 0; $('chat-new').classList.remove('show'); }
  function jumpTo(id) {
    var node = list.querySelector('[data-id="' + String(id).replace(/[^A-Za-z0-9_-]/g, '') + '"]');
    if (!node) { Toast.info('Pesan asli sudah tidak ada di layar'); return; }
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
  }

  // ─── Pin ──────────────────────────────────────────────────
  var MAX_PINS = 5;
  function pinArr(v) {
    return Object.keys(v || {}).map(function (k) { var o = v[k] || {}; o.id = k; return o; }).filter(function (p) { return (p.text || p.img || p.st) && !(p.exp && p.exp < Date.now()); });
  }
  // Pin room saat ini (terbaru dulu). Pin lama versi satu-pin ikut tampil di Umum sampai dilepas/dipindah server.
  function pinList() {
    if (isDm()) return [];
    var a = (S.pinsRoom || []).slice(), l = S.legacyPin;
    if (S.target.room === 'umum' && l && (l.text || l.img || l.st) && !a.some(function (x) { return x.id === 'legacy'; })) { l = Object.assign({}, l); l.id = 'legacy'; a.push(l); }
    a.sort(function (x, y) { return (y.ts || 0) - (x.ts || 0); });
    return a.slice(0, MAX_PINS);
  }
  function pinWho(p, withCount, n) {
    var who = el('span', 'chat-pin-wl'); who.textContent = (window.I18n ? I18n.t('Pin dari ', 'Pinned by ') : 'Pin dari ') + (p.name || 'admin') + ' ';
    var bd = badgeEl(p.role, p.badge); if (bd) who.appendChild(bd);
    return who;
  }
  function stopPinRot() { if (S.pinTimer) { clearInterval(S.pinTimer); S.pinTimer = 0; } }
  function startPinRot() {
    if (S.pinTimer) return;
    S.pinTimer = setInterval(function () {
      if (S.pinSheet || document.hidden) return;
      var l = pinList(); if (l.length < 2) return;
      S.pinIdx = (S.pinIdx + 1) % l.length; renderPin();
    }, 5000);
  }
  function renderPin() {
    var box = $('chat-pin'), list = pinList();
    if (!list.length) { box.classList.remove('show'); stopPinRot(); closePinList(); return; }
    if (S.pinIdx >= list.length || S.pinIdx < 0) S.pinIdx = 0;
    var p = list[S.pinIdx];
    box.classList.add('show');
    box.classList.toggle('staff', isStaff());
    box.classList.toggle('multi', list.length > 1);
    var who = $('chat-pin-who'); who.textContent = '';
    who.appendChild(pinWho(p));
    if (list.length > 1) who.appendChild(el('span', 'chat-pin-n', (S.pinIdx + 1) + '/' + list.length));
    var t = $('chat-pin-text');
    t.textContent = p.text || (p.st ? '[stiker]' : '[gambar]');
    if (list.length > 1) startPinRot(); else stopPinRot();
    if (S.pinSheet) openPinList();
  }
  function closePinList() { var o = $('chat-pinsheet'); if (o) o.remove(); S.pinSheet = false; document.documentElement.classList.remove('sheet-open'); }
  function openPinList() {
    var list = pinList(); if (!list.length) { closePinList(); return; }
    var old = $('chat-pinsheet'); if (old) old.remove();
    S.pinSheet = true; document.documentElement.classList.add('sheet-open');
    var ov = el('div', 'pinsheet'); ov.id = 'chat-pinsheet';
    var panel = el('div', 'pinsheet-panel');
    var head = el('div', 'pinsheet-head');
    head.appendChild(el('span', 'pinsheet-title', (window.I18n ? I18n.t('Pesan Dipin', 'Pinned Messages') : 'Pesan Dipin') + ' (' + list.length + '/' + MAX_PINS + ')'));
    var x = el('button', 'pinsheet-x'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.appendChild(icon('x')); x.addEventListener('click', closePinList); head.appendChild(x);
    panel.appendChild(head);
    list.forEach(function (p) {
      var row = el('div', 'pinsheet-row'), body = el('div', 'pinsheet-body');
      body.appendChild(el('div', 'pinsheet-who')).appendChild(pinWho(p));
      body.appendChild(el('div', 'pinsheet-text', p.text || (p.st ? '[stiker]' : '[gambar]')));
      row.appendChild(body);
      row.addEventListener('click', function () { closePinList(); if (p.msgId) jumpTo(p.msgId); });
      if (isStaff()) {
        var del = el('button', 'pinsheet-del', window.I18n ? I18n.t('Lepas', 'Unpin') : 'Lepas'); del.type = 'button';
        del.addEventListener('click', function (e) { e.stopPropagation(); unpin(p.id); });
        row.appendChild(del);
      }
      panel.appendChild(row);
    });
    ov.appendChild(panel);
    ov.addEventListener('click', function (e) { if (e.target === ov) closePinList(); });
    document.body.appendChild(ov);
  }

  // ─── Stiker ───────────────────────────────────────────────
  // Favorit disimpan per akun di perangkat ini (localStorage)
  function favKey() { return 'am_chat_fav_' + (S.uid || ''); }
  function getFavs() { try { var a = JSON.parse(localStorage.getItem(favKey()) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setFavs(a) { try { localStorage.setItem(favKey(), JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  function toggleFav(id) {
    var a = getFavs(), i = a.indexOf(id);
    if (i >= 0) a.splice(i, 1); else a.unshift(id);
    setFavs(a);
  }
  function renderStickers() {
    var box = $('chat-stk');
    var keepScroll = box.querySelector('.stk-body') ? box.querySelector('.stk-body').scrollTop : 0;
    box.textContent = '';
    var ids = Object.keys(S.stickers);
    if (!ids.length) {
      box.appendChild(el('div', 'chat-empty', 'Belum ada stiker. Owner bisa menambahkannya lewat menu Owner, bagian Stiker Chat.'));
      return;
    }
    var packs = {}, order = [];
    ids.sort(function (a, b) { return (S.stickers[a].ts || 0) - (S.stickers[b].ts || 0); }).forEach(function (id) {
      var p = S.stickers[id].pack || 'Stiker';
      if (!packs[p]) { packs[p] = []; order.push(p); }
      packs[p].push(id);
    });
    var favs = getFavs().filter(function (id) { return S.stickers[id]; });
    var tab = S.stkTab;
    if (tab !== 'fav' && !packs[tab]) tab = favs.length ? 'fav' : order[0];
    if (tab === 'fav' && !favs.length && S.stkTab === undefined) tab = order[0];
    S.stkTab = tab;

    // Baris tab: ★ Favorit + satu tab per pack (ikon = stiker pertama pack)
    var tabs = el('div', 'stk-tabs');
    var fb = el('button', 'stk-tab fav' + (tab === 'fav' ? ' on' : '')); fb.type = 'button'; fb.title = 'Favorit'; fb.setAttribute('aria-label', 'Favorit');
    fb.appendChild(icon('star'));
    fb.addEventListener('click', function () { S.stkTab = 'fav'; renderStickers(); });
    tabs.appendChild(fb);
    order.forEach(function (p) {
      var b = el('button', 'stk-tab' + (tab === p ? ' on' : '')); b.type = 'button'; b.title = p; b.setAttribute('aria-label', 'Pack ' + p);
      b.appendChild(stickerNode(packs[p][0]));
      b.addEventListener('click', function () { S.stkTab = p; renderStickers(); });
      tabs.appendChild(b);
    });
    box.appendChild(tabs);

    var body = el('div', 'stk-body');
    var list = tab === 'fav' ? favs : packs[tab];
    body.appendChild(el('h4', null, tab === 'fav' ? 'Favorit (' + favs.length + ')' : tab + ' (' + list.length + ')'));
    if (!list.length) {
      body.appendChild(el('div', 'chat-empty', 'Belum ada favorit. Buka sebuah pack lalu tekan bintang di pojok stiker.'));
    }
    var grid = el('div', 'stk-grid');
    list.forEach(function (id) {
      var cell = el('div', 'stk-cell');
      var b = el('button', 'stk-send'); b.type = 'button'; b.setAttribute('aria-label', 'Kirim stiker');
      b.appendChild(stickerNode(id));
      b.addEventListener('click', function () { sendSticker(id); });
      var isFav = favs.indexOf(id) >= 0;
      var st = el('button', 'stk-fav' + (isFav ? ' on' : '')); st.type = 'button';
      st.setAttribute('aria-label', isFav ? 'Hapus dari favorit' : 'Tambah ke favorit');
      st.appendChild(icon('star'));
      st.addEventListener('click', function (e) { e.stopPropagation(); toggleFav(id); renderStickers(); });
      cell.appendChild(b); cell.appendChild(st);
      grid.appendChild(cell);
    });
    body.appendChild(grid);
    box.appendChild(body);
    body.scrollTop = keepScroll;
  }
  function toggleStickers(force) {
    var box = $('chat-stk'), btn = $('chat-stk-btn');
    var show = force === undefined ? !box.classList.contains('show') : force;
    box.classList.toggle('show', show);
    btn.classList.toggle('on', show);
    if (show) { closeMention(); renderStickers(); }
  }

  // ─── Reply / gambar ───────────────────────────────────────
  function setReply(m) {
    S.reply = m;
    $('chat-reply-name').textContent = 'Membalas ' + (m.name || 'User');
    $('chat-reply-text').textContent = m.text ? m.text.slice(0, 80) : m.st ? '[stiker]' : '[gambar]';
    $('chat-reply').classList.add('show');
    input.focus();
  }
  function clearReply() {
    S.reply = null; $('chat-reply').classList.remove('show');
    if (S.edit) { S.edit = null; input.value = ''; grow(); }
  }
  // ─── Edit pesan (5 menit) ───
  var EDIT_MS = 5 * 60 * 1000;
  function canEdit(m) {
    return m.uid === S.uid && !m.poll && !m.song && !m.voice && !m.gv && !m.qz && !!(m.text || m.img || m.st) && Date.now() - (m.ts || 0) < EDIT_MS;
  }
  function setEdit(m) {
    if (!canEdit(m)) { Toast.info('Batas waktu edit (5 menit) sudah lewat'); redrawMsg(m.id); return; }
    S.reply = null; S.edit = m;
    $('chat-reply-name').textContent = 'Mengedit pesan';
    $('chat-reply-text').textContent = (m.text || '').slice(0, 80);
    $('chat-reply').classList.add('show');
    input.value = m.text || ''; grow(); input.focus();
  }
  async function doEdit() {
    var m = S.edit, text = input.value.trim();
    if (!m) return;
    if (!text) { Toast.error('Teks tidak boleh kosong'); return; }
    setSending(true);
    try {
      var r = await AMApp.apiCall('POST', '/api/chat/edit', Object.assign({ id: m.id, text: text }, tfields()));
      var cur = S.byId[m.id];
      if (cur && r.data) { cur.text = r.data.text; cur.edited = true; cur.editedAt = r.data.editedAt || Date.now(); redrawMsg(m.id); }
      S.edit = null; input.value = ''; grow(); closeMention(); $('chat-reply').classList.remove('show');
    } catch (e) { Toast.error(e.message || 'Gagal mengedit'); }
    finally { setSending(false); }
  }
  function insertMention(u) {
    var v = input.value;
    input.value = (v && !/\s$/.test(v) ? v + ' ' : v) + '@' + u + ' ';
    input.focus(); grow();
  }

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); resolve(im); };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File bukan gambar yang valid')); };
      im.src = url;
    });
  }
  // Kecilkan & kompres di browser supaya hemat kuota & database (maks ~215 KB)
  function compress(file) {
    return loadImage(file).then(function (im) {
      var w = im.naturalWidth, h = im.naturalHeight;
      var scale = Math.min(1, 1000 / Math.max(w, h));
      for (var round = 0; round < 4; round++) {
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * scale)); cv.height = Math.max(1, Math.round(h * scale));
        var cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);   // PNG transparan -> latar putih
        cx.drawImage(im, 0, 0, cv.width, cv.height);
        var qs = [0.82, 0.7, 0.58, 0.46];
        for (var i = 0; i < qs.length; i++) {
          var d = cv.toDataURL('image/jpeg', qs[i]);
          if (d.length * 0.75 <= MAX_IMG_BYTES) return d;
        }
        scale *= 0.72;
      }
      throw new Error('Gambar terlalu besar, pilih gambar lain');
    });
  }
  // Tombol kanan: mikrofon saat kosong, kirim saat ada isi (teks / gambar / lagu)
  function syncAct() {
    var has = !(REC && REC.mr) && (input.value.trim().length > 0 || !!S.img || !!S.song);
    $('chat-send').style.display = has ? '' : 'none';
    $('chat-mic-btn').style.display = has ? 'none' : '';
  }
  function toggleSheet(force) {
    var sh = $('chat-sheet'), show = force === undefined ? !sh.classList.contains('show') : force;
    sh.classList.toggle('show', show); $('chat-clip').classList.toggle('on', show);
    document.documentElement.classList.toggle('sheet-open', show);
    if (show) { toggleStickers(false); closeMention(); if (document.activeElement === input) input.blur(); }   // keyboard disembunyikan, tidak menumpuk
  }
  function setImage(dataUrl) {
    S.img = dataUrl;
    $('chat-prev').classList.toggle('show', !!dataUrl);
    if (dataUrl) {
      $('chat-prev-img').src = dataUrl;
      $('chat-prev-size').textContent = Math.round(dataUrl.length * 0.75 / 1024) + ' KB';
    }
    syncAct();
  }
  // ─── Lagu yang diteruskan ke chat ────────────────────────
  function bs() { return window.Backsound || null; }
  function songCard(sg) {
    var card = el('div', 'cm-song'); card.setAttribute('data-url', sg.url);
    var eq = el('span', 'cm-song-eq'); for (var i = 0; i < 4; i++) { var b = el('i'); b.style.setProperty('--i', i); eq.appendChild(b); }
    var play = el('button', 'cm-song-play'); play.type = 'button'; play.setAttribute('aria-label', 'Putar ' + sg.title);
    play.appendChild(el('span', 'cm-song-ic'));
    var tx = el('div', 'cm-song-tx'); tx.appendChild(el('div', 'cm-song-t', sg.title));
    tx.appendChild(el('div', 'cm-song-s', 'Lagu' + (sg.cat ? ' • ' + sg.cat : '')));
    card.appendChild(play); card.appendChild(tx); card.appendChild(eq);
    play.addEventListener('click', function () {
      var B = bs();
      if (B && B.getState && B.getState().track.url === sg.url && B.getState().enabled && (B.getState().playing || B.getState().loading)) { B.toggle(); return; }  // sedang diputar: jeda
      if (!B || !B.playUrl || !B.playUrl(sg.url)) Toast.error('Lagu ini sudah tidak ada di playlist');
    });
    paintSongCard(card, B0());
    return card;
  }
  function B0() { try { return bs() && bs().getState ? bs().getState() : null; } catch (e) { return null; } }
  function paintSongCard(card, st) {
    var cur = !!(st && st.track && st.track.url === card.getAttribute('data-url') && st.enabled);
    card.classList.toggle('playing', cur && !!st.playing);
    card.classList.toggle('loading', cur && !!st.loading);
    card.classList.toggle('current', cur);
  }
  function paintAllSongCards(st) { document.querySelectorAll('.cm-song').forEach(function (c) { paintSongCard(c, st); }); }
  function watchBacksound() {
    try { if (bs() && bs().subscribe) bs().subscribe(paintAllSongCards); } catch (e) { /* abaikan */ }
  }

  // ─── Teruskan lagu: pratinjau sebelum dikirim ─────────────
  function readShare() {
    try { var o = JSON.parse(localStorage.getItem('am_share_song') || 'null'); return o && o.url && Date.now() - (o.ts || 0) < 10 * 60 * 1000 ? o : null; } catch (e) { return null; }
  }
  function checkShare() {
    var o = readShare();
    S.song = o;
    var bar = $('chat-song');
    bar.classList.toggle('show', !!o);
    if (o) { $('chat-song-t').textContent = o.title; input.focus(); }
    syncAct();
  }
  function clearShare() { S.song = null; try { localStorage.removeItem('am_share_song'); } catch (e) { /* abaikan */ } $('chat-song').classList.remove('show'); syncAct(); }
  window.AMChat = { checkShare: checkShare };

  function lightbox(src) {
    var box = el('div', 'chat-lightbox'); var im = el('img'); im.src = src; im.alt = '';
    box.appendChild(im); box.addEventListener('click', function () { box.remove(); });
    document.body.appendChild(box);
  }

  // ─── Kirim ────────────────────────────────────────────────
  function setSending(on) { S.sending = on; $('chat-send').disabled = on; $('chat-send').classList.toggle('loading', on); }
  async function post(payload) {
    return AMApp.apiCall('POST', '/api/chat/send', Object.assign({}, tfields(), payload));
  }
  async function sendText() {
    // Izin notifikasi browser diminta sekali, saat user menekan kirim (harus dari gestur user)
    try { if ('Notification' in window && Notification.permission === 'default' && !localStorage.getItem('am_notif_asked')) { localStorage.setItem('am_notif_asked', '1'); Notification.requestPermission(); } } catch (e) { /* abaikan */ }
    if (S.sending) return;
    if (S.edit) return doEdit();
    var text = input.value.trim();
    if (!text && !S.img && !S.song) return;
    setSending(true);
    try {
      var payload = { text: text };
      if (S.reply) payload.reply = S.reply.id;
      if (S.song) payload.song = { url: S.song.url };
      if (S.img) {
        var up = await AMApp.apiCall('POST', '/api/chat/upload', { data: S.img }, {}, 30000);
        payload.img = up.data.id;
      }
      var pr = await post(payload);
      if (pr && pr.data && pr.data.command) {
        Toast.success(pr.data.closed ? pr.data.name + ' ditutup' : pr.data.name + ' dibuka');
        input.value = ''; grow(); closeMention();
        if (S.mode === 'poll') pollOnce();
        return;
      }
      noteTyping(false);
      var hadImg = !!S.img;
      input.value = ''; grow(); closeMention(); clearReply(); setImage(null); toggleStickers(false); clearShare();
      S.stick = true;
      if (pr && pr.data && pr.data.xp && pr.data.xp.leveled) Toast.success('Naik ke Level ' + pr.data.xp.level + '!');
      if (pr && pr.data && pr.data.streak && window.StreakFx) { var sm = StreakFx.message(pr.data.streak); if (sm) Toast[sm.kind](sm.text); if (isDm() && S.dms[S.target.to]) { S.streakPop = S.dms[S.target.to].sd !== StreakFx.dayStr(Date.now()); S.dms[S.target.to].st = pr.data.streak.count; S.dms[S.target.to].sd = StreakFx.dayStr(Date.now()); paintDmHead(); } }
      if (!hadImg && text) askAssistant(pr && pr.data && pr.data.id);
      if (S.mode === 'poll') pollOnce();
    } catch (e) { Toast.error(e.message || 'Gagal mengirim'); }
    finally { setSending(false); }
  }
  // Asisten AI: server yang memutuskan perlu membalas atau tidak (mention, balasan ke asisten, atau pertanyaan).
  // Tidak ditunggu: balasannya muncul sendiri lewat realtime/polling seperti pesan user lain.
  function askAssistant(id) {
    var a = S.ai;
    if (!a || !a.on || isDm() || !id || !a.rooms || a.rooms.indexOf(S.target.room) < 0) return;
    AMApp.apiCall('POST', '/api/chat/ai', { room: S.target.room, id: id }).then(function () { if (S.mode === 'poll') setTimeout(pollOnce, 600); }).catch(function () { /* diam */ });
  }
  async function sendSticker(id) {
    if (S.sending) return;
    setSending(true);
    try {
      var payload = { st: id };
      if (S.reply) payload.reply = S.reply.id;
      await post(payload);
      clearReply(); toggleStickers(false); S.stick = true;
      if (S.mode === 'poll') pollOnce();
    } catch (e) { Toast.error(e.message || 'Gagal mengirim stiker'); }
    finally { setSending(false); }
  }
  async function pinMsg(m) {
    try { await AMApp.apiCall('POST', '/api/chat/pin', { id: m.id, room: S.target.room }); Toast.success('Pesan dipin'); if (S.mode === 'poll') pollOnce(); }
    catch (e) { Toast.error(e.message); }
  }
  async function unpin(id) {
    if (!id) return;
    try { await AMApp.apiCall('DELETE', '/api/chat/pin?room=' + encodeURIComponent(S.target.room) + '&id=' + encodeURIComponent(id)); if (S.mode === 'poll') pollOnce(); } catch (e) { Toast.error(e.message); }
  }
  function delMsg(m) {
    Utils.createModal('Hapus pesan?', '<div class="text-secondary" style="font-size:.9rem">Pesan ini akan dihapus untuk semua orang.</div>', [
      { label: 'Batal', action: 'close', class: 'btn-secondary' },
      { label: 'Hapus', action: 'ok', class: 'btn-danger', onClick: async function () {
        try { await AMApp.apiCall('DELETE', '/api/chat/message/' + encodeURIComponent(m.id) + '?' + tquery()); removeMsg(m.id); } catch (e) { Toast.error(e.message); }
      } },
    ]);
  }

  // ─── Realtime (Firebase) ──────────────────────────────────
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('gagal memuat ' + src)); };
      document.head.appendChild(s);
    });
  }
  function setOnline(n, ok) {
    $('chat-online').classList.toggle('off', !ok);
    $('chat-online-n').textContent = ok ? String(Math.max(1, n)) : '-';
  }

  function TSV() { try { return firebase.database.ServerValue.TIMESTAMP; } catch (e) { return Date.now(); } }
  async function startRealtime() {
    if (!(window.firebase && firebase.database)) await loadScript('https://www.gstatic.com/firebasejs/9.23.0/firebase-database-compat.js');
    var cfg = await fetch('/api/firebase-config').then(function (r) { return r.json(); });
    var url = cfg && cfg.data && cfg.data.databaseURL;
    if (!url) throw new Error('databaseURL belum diisi di server (FIREBASE_DATABASE_URL)');
    var db = firebase.app().database(url);
    S.db = db;

    // Stiker dulu (supaya pesan stiker langsung punya tipe file-nya), sekaligus uji izin baca
    var stkRef = db.ref('chat/stickers');
    var first = await stkRef.once('value');       // melempar error kalau Rules menolak
    S.stickers = first.val() || {};
    stkRef.on('value', function (snap) { S.stickers = snap.val() || {}; if ($('chat-stk').classList.contains('show')) renderStickers(); });
    S.unsub.push(function () { stkRef.off(); });

    var pollsRef = db.ref('chat/polls');
    pollsRef.on('value', function (snap) { S.polls = snap.val() || {}; repaintPolls(); });
    S.unsub.push(function () { pollsRef.off(); });
    var dmRef = db.ref('chatDm/' + S.uid);
    dmRef.on('value', function (snap) { S.dms = snap.val() || {}; paintTabs(); if (S.dmPanel) renderDmPanel(); });
    S.unsub.push(function () { dmRef.off(); });

    await subscribeMessages();

    var rlRef = db.ref('chat/roomList'), clRef = db.ref('chat/closed'), rlVal = {}, clVal = {};
    rlRef.on('value', function (snap) { rlVal = snap.val() || {}; setRoomState(rlVal, clVal); });
    clRef.on('value', function (snap) { clVal = snap.val() || {}; setRoomState(rlVal, clVal); });
    S.unsub.push(function () { rlRef.off(); clRef.off(); });

    var pinRef = db.ref('chat/pin');
    pinRef.on('value', function (snap) { S.legacyPin = snap.val(); renderPin(); });
    S.unsub.push(function () { pinRef.off(); });

    // Online: setiap user yang membuka chat menulis status miliknya; hilang otomatis saat koneksi putus
    var me = db.ref('chat/presence/' + S.uid);
    db.ref('.info/connected').on('value', function (snap) {
      if (snap.val() === true) {
        me.onDisconnect().remove();
        me.set({ name: S.name.slice(0, 40) || 'User', ts: TSV() });
      }
    });
    var presRef = db.ref('chat/presence');
    presRef.on('value', function (snap) { setOnline(snap.numChildren(), true); });
    S.unsub.push(function () { presRef.off(); db.ref('.info/connected').off(); me.remove().catch(function () {}); });

    S.mode = 'realtime';
  }

  // Berlangganan pesan untuk tujuan saat ini (room / DM). Dipanggil ulang saat pindah.
  async function subscribeMessages() {
    var db = S.db;
    S.msgUnsub.forEach(function (f) { try { f(); } catch (e) { /* abaikan */ } }); S.msgUnsub = [];
    var q = db.ref(msgsPath()).orderByChild('ts').limitToLast(INITIAL);
    var got = 0;
    q.on('child_added', function (snap) { got++; var v = snap.val() || {}; v.id = snap.key; addMsg(v); }, function (err) { throw err; });
    q.on('child_changed', function (snap) { var v = snap.val() || {}; v.id = snap.key; updateMsg(v); });
    q.on('child_removed', function (snap) { removeMsg(snap.key); });
    S.msgUnsub.push(function () { q.off(); });
    if (!isDm()) {
      var prRef = db.ref('chat/pins/' + S.target.room);
      prRef.on('value', function (snap) { S.pinsRoom = pinArr(snap.val()); renderPin(); });
      S.msgUnsub.push(function () { prRef.off(); });
    } else { S.pinsRoom = []; renderPin(); }
    await q.once('value');                        // semua pesan awal sudah masuk
    S.hasMore = got >= INITIAL;
    finishInitial();
    startTypingReads(db);
  }

  async function loadOlder() {
    if (!S.db || !S.msgs.length) return;
    var btn = $('chat-more'); if (btn) btn.textContent = 'Memuat...';
    try {
      var snap = await S.db.ref(msgsPath()).orderByChild('ts').endAt(S.msgs[0].ts - 1).limitToLast(OLDER).once('value');
      var arr = [];
      snap.forEach(function (c) { var v = c.val() || {}; v.id = c.key; if (!S.byId[v.id]) arr.push(v); });
      arr.forEach(function (m) { S.byId[m.id] = m; });
      S.msgs = arr.concat(S.msgs).sort(function (a, b) { return a.ts - b.ts; });
      S.hasMore = arr.length >= OLDER;
      renderAll();
    } catch (e) { Toast.error('Gagal memuat pesan lama'); }
  }

  // ─── Sedang mengetik + tanda dilihat (hanya mode realtime) ──
  var TY = { db: null, last: 0, off: null, others: {}, timer: null }, RD = { reads: {}, sent: 0 };
  function startTypingReads(db) {
    TY.db = db; TY.others = {}; RD.reads = {}; RD.sent = 0;
    var ctx = ctxKey();
    var meT = db.ref('chat/typing/' + ctx + '/' + S.uid);
    var conn = db.ref('.info/connected');
    var connCb = function (snap) { if (snap.val() === true) { meT.onDisconnect().remove(); } };
    conn.on('value', connCb);
    var tRef = db.ref('chat/typing/' + ctx);
    tRef.on('value', function (snap) { TY.others = snap.val() || {}; paintTyping(); });
    var rRef = db.ref('chat/reads/' + ctx);
    rRef.on('value', function (snap) { RD.reads = snap.val() || {}; updateSeen(); });
    clearInterval(TY.timer); TY.timer = setInterval(paintTyping, 2000);
    S.msgUnsub.push(function () { tRef.off(); rRef.off(); conn.off('value', connCb); clearInterval(TY.timer); meT.remove().catch(function () {}); paintTyping(); });
    markRead();
  }
  function paintTyping() {
    var t = $('chat-typing'); if (!t) return;
    var now = Date.now(), names = [];
    Object.keys(TY.others).forEach(function (u) {
      var v = TY.others[u];
      if (u !== S.uid && v && now - (v.ts || 0) < 6000) names.push(String(v.name || 'User'));
    });
    if (!names.length) { t.classList.remove('show'); t.textContent = ''; return; }
    t.textContent = (names.length === 1 ? names[0] : names.length === 2 ? names[0] + ' dan ' + names[1] : names[0] + ' dan ' + (names.length - 1) + ' lainnya') + ' sedang mengetik…';
    t.classList.add('show');
  }
  function noteTyping(on) {
    if (S.mode === 'poll') {   // mode cadangan: lewat server
      var nowp = Date.now();
      if (!on) { TY.last = 0; AMApp.apiCall('POST', '/api/chat/typing', Object.assign({ on: false }, tfields())).catch(function () {}); return; }
      if (nowp - TY.last < 4000) return;
      TY.last = nowp; AMApp.apiCall('POST', '/api/chat/typing', Object.assign({ on: true }, tfields())).catch(function () {});
      clearTimeout(TY.off); TY.off = setTimeout(function () { noteTyping(false); }, 5000);
      return;
    }
    if (!TY.db || S.mode !== 'realtime') return;
    var ref = TY.db.ref('chat/typing/' + ctxKey() + '/' + S.uid);
    if (!on) { TY.last = 0; ref.remove().catch(function () {}); return; }
    var now = Date.now();
    if (now - TY.last < 2500) return;
    TY.last = now;
    ref.set({ name: (S.name || 'User').slice(0, 40), ts: TSV() }).catch(function () {});
    clearTimeout(TY.off); TY.off = setTimeout(function () { noteTyping(false); }, 5000);
  }
  function markRead() {
    if (!(TY.db && S.mode === 'realtime') && S.mode !== 'poll') return;
    if (!S.ready || document.hidden) return;
    var lastTs = S.msgs.length ? S.msgs[S.msgs.length - 1].ts : 0;
    if (!lastTs || lastTs <= RD.sent || !nearBottom()) return;
    RD.sent = lastTs;
    if (S.mode === 'poll') { AMApp.apiCall('POST', '/api/chat/read', Object.assign({ ts: lastTs }, tfields())).catch(function () {}); return; }
    TY.db.ref('chat/reads/' + ctxKey() + '/' + S.uid).set({ ts: lastTs, name: (S.name || 'User').slice(0, 40) }).catch(function () {});
  }
  // "Dilihat N" di bawah pesan terakhirmu
  function updateSeen() {
    var old = list.querySelector('.cm-seen'); if (old) old.remove();
    if (!S.ready) return;
    var mine = null;
    for (var i = S.msgs.length - 1; i >= 0; i--) { if (S.msgs[i].uid === S.uid) { mine = S.msgs[i]; break; } }
    if (!mine) return;
    var names = Object.keys(RD.reads).filter(function (u) { return u !== S.uid && RD.reads[u] && RD.reads[u].ts >= mine.ts; })
      .map(function (u) { return RD.reads[u].name || 'User'; });
    var row = list.querySelector('.cm-row[data-id="' + mine.id + '"] .cm-col');
    if (!row) return;
    var d = el('div', 'cm-seen');
    d.appendChild(icon(names.length ? 'check2' : 'check'));
    d.appendChild(el('span', null, names.length ? 'Dilihat ' + (names.length <= 2 ? names.join(', ') : names.length + ' orang') : 'Terkirim'));
    if (names.length) d.classList.add('read');
    row.appendChild(d);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) markRead(); });

  // ─── Room & DM ────────────────────────────────────────────
  // Tab dibangun dari daftar room: bawaan + grup buatan owner (+ tombol tambah untuk owner)
  function renderTabs() {
    var bar = $('chat-tabs'); if (!bar) return;
    var keys = Object.keys(ROOM_LABELS).map(function (k) { return { id: k, name: ROOM_LABELS[k] }; }).concat(S.rooms);
    bar.textContent = '';
    keys.forEach(function (r) {
      var b = el('button', 'ctab'); b.type = 'button'; b.setAttribute('data-k', r.id);
      b.appendChild(el('span', null, r.name));
      if (S.closed[r.id]) { var lk = icon('lock'); lk.classList.add('ctab-lock'); b.appendChild(lk); }
      bar.appendChild(b);
    });
    var dmb = el('button', 'ctab'); dmb.type = 'button'; dmb.setAttribute('data-k', 'dm');
    dmb.appendChild(document.createTextNode('DM ')); var dn = el('span', 'ctab-n', ''); dn.style.display = 'none'; dmb.appendChild(dn);
    bar.appendChild(dmb);
    if (isOwner()) { var add = el('button', 'ctab ctab-add'); add.type = 'button'; add.setAttribute('data-k', '+'); add.setAttribute('aria-label', 'Kelola grup'); add.appendChild(icon('plus')); bar.appendChild(add); }
  }
  function setRoomState(rooms, closed) {
    S.rooms = (Array.isArray(rooms) ? rooms : Object.keys(rooms || {}).map(function (id) { return { id: id, name: rooms[id].name, ts: rooms[id].ts || 0 }; }).sort(function (a, b) { return a.ts - b.ts; }));
    S.closed = closed || {};
    renderTabs();
    if (!isDm() && !S.dmPanel && S.target.room !== 'umum' && !ROOM_LABELS[S.target.room] && !S.rooms.some(function (r) { return r.id === S.target.room; })) { switchTarget({ room: 'umum' }); return; }
    paintTabs();
  }
  function openRoomManager() {
    function esc(x) { return Utils.escapeHtml(x); }
    var rows = S.rooms.map(function (r) { return '<div class="rm-row"><span>' + esc(r.name) + '</span><button type="button" class="btn btn-secondary btn-sm" data-del="' + esc(r.id) + '">Hapus</button></div>'; }).join('') || '<div class="chat-empty">Belum ada grup tambahan.</div>';
    var m = Utils.createModal('Kelola Grup', '<div class="rm-form"><input class="form-input" id="rm-name" maxlength="24" placeholder="Nama grup baru"><button type="button" class="btn btn-primary" id="rm-add">Buat</button></div><div class="rm-list">' + rows + '</div><div class="rm-hint">Maksimal 12 grup tambahan. Menghapus grup juga menghapus semua pesannya.</div>', [{ label: 'Tutup', action: 'close' }]);
    m.overlay.querySelector('#rm-add').addEventListener('click', async function () {
      var v = m.overlay.querySelector('#rm-name').value.trim();
      if (v.length < 2) { Toast.warning('Nama grup minimal 2 karakter'); return; }
      try { await AMApp.apiCall('POST', '/api/chat/rooms', { name: v }); Toast.success('Grup dibuat'); m.close(); if (S.mode === 'poll') pollOnce(); } catch (e) { Toast.error(e.message); }
    });
    m.overlay.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!confirm('Hapus grup ini beserta semua pesannya?')) return;
        try { await AMApp.apiCall('DELETE', '/api/chat/rooms/' + encodeURIComponent(b.getAttribute('data-del'))); Toast.success('Grup dihapus'); m.close(); if (S.mode === 'poll') pollOnce(); } catch (e) { Toast.error(e.message); }
      });
    });
  }
  function paintTabs() {
    var bar = $('chat-tabs'); if (!bar) return;
    var unread = Object.keys(S.dms).filter(function (u) { return S.dms[u] && S.dms[u].unread; }).length;
    bar.querySelectorAll('.ctab').forEach(function (b) {
      var k = b.getAttribute('data-k');
      b.classList.toggle('on', k === 'dm' ? (isDm() || !!S.dmPanel) : (!isDm() && !S.dmPanel && S.target.room === k));
      if (k === 'dm') { var n = b.querySelector('.ctab-n'); n.textContent = unread ? String(unread) : ''; n.style.display = unread ? '' : 'none'; }
    });
    var h = $('chat-dmhead');
    h.classList.toggle('show', isDm() && !S.dmPanel);
    var cl = !isDm() && !S.dmPanel && S.closed[S.target.room];
    var cb = $('chat-closed');
    if (cb) {
      cb.classList.toggle('show', !!cl);
      if (cl) { cb.textContent = ''; cb.appendChild(icon('lock')); cb.appendChild(el('span', null, isAdminUp() ? roomLabel(S.target.room) + ' sedang ditutup. Hanya admin yang bisa mengirim pesan.' : roomLabel(S.target.room) + ' sedang ditutup oleh admin. Kamu belum bisa mengirim pesan.')); }
    }
    $('chat-compose').style.display = (S.dmPanel || (cl && !isAdminUp())) ? 'none' : '';
    $('chat-typing').style.display = S.dmPanel ? 'none' : '';
    if (isDm()) paintDmHead();
    var pb = $('chat-poll-btn'); if (pb) pb.style.display = isOwner() && !isDm() ? '' : 'none';
    var gb = $('chat-gv-btn'); if (gb) gb.style.display = isAdminUp() && !isDm() ? '' : 'none';
    $('chat-input').placeholder = isAdminUp() && !isDm() ? (window.I18n ? I18n.t('Ketik pesan... (/closegc, /opengc)', 'Type a message... (/closegc, /opengc)') : 'Ketik pesan... (/closegc, /opengc)') : (window.I18n ? I18n.t('Ketik pesan...', 'Type a message...') : 'Ketik pesan...');
  }
  // Nama lawan DM + api streak (kalau streak aktif)
  function paintDmHead() {
    var n = $('chat-dmhead-name'); if (!n) return;
    n.textContent = S.target.name || 'User';
    if (!window.StreakFx) return;
    var c = StreakFx.alive(S.dms[S.target.to]);
    var e = S.dms[S.target.to];
    var b = StreakFx.badge(c, true, { off: !!e && e.sd !== StreakFx.dayStr(Date.now()), pop: !!S.streakPop });
    S.streakPop = false;
    if (b) { n.appendChild(document.createTextNode(' ')); n.appendChild(b); }
  }
  async function switchTarget(t) {
    if (!t.dm && !S.dmPanel && !isDm() && S.target.room === t.room) return;
    S.dmPanel = false; $('chat-dmpanel').classList.remove('show'); $('chat-listwrap').style.display = '';
    S.target = t;
    S.msgs = []; S.byId = {}; S.lastTs = 0; S.ready = false; S.hasMore = false; S.newCount = 0; hideNew(); clearReply();
    S.pinsRoom = []; S.pinIdx = 0; closePinList();
    list.textContent = ''; list.appendChild(el('div', 'chat-empty', 'Memuat...'));
    paintTabs(); renderPin();
    try {
      if (S.mode === 'realtime') await subscribeMessages();
      else {
        var r = await AMApp.apiCall('GET', '/api/chat/state?ping=1&' + tquery() + '&since=0');
        var d = r.data || {}; (d.messages || []).forEach(addMsg); S.polls = d.polls || S.polls; S.pinsRoom = d.pins || []; S.legacyPin = null; renderPin(); finishInitial();
      }
      scrollBottom();
    } catch (e) { Toast.error('Gagal membuka chat'); }
    if (isDm() && S.dms[S.target.to] && S.dms[S.target.to].unread) AMApp.apiCall('POST', '/api/chat/dms/read', { uid: S.target.to }).catch(function () {});
  }
  function openDmPanel() {
    S.dmPanel = true; $('chat-dmpanel').classList.add('show'); $('chat-listwrap').style.display = 'none';
    paintTabs();
    if (!MEN.list && !MEN.loading) { loadMembers(); setTimeout(renderDmPanel, 1500); }
    if (S.mode !== 'realtime') AMApp.apiCall('GET', '/api/chat/dms').then(function (r) { S.dms = {}; (r.data || []).forEach(function (x) { S.dms[x.uid] = x; }); renderDmPanel(); }).catch(function () {});
    renderDmPanel();
  }
  function openDm(uid, name) { switchTarget({ dm: true, to: uid, name: name }); }
  function renderDmPanel() {
    var box = $('chat-dmlist'), q = ($('chat-dmq').value || '').trim().toLowerCase();
    box.textContent = '';
    var recent = Object.keys(S.dms).map(function (u) { return Object.assign({ uid: u }, S.dms[u]); }).sort(function (a, b) { return b.ts - a.ts; });
    function row(uid, name, sub, unread) {
      var r = el('div', 'men-row'); r.appendChild(avatarEl(uid, name));
      var tx = el('div', 'men-tx'); var nm = el('div', 'men-n', name);
      if (window.StreakFx && S.dms[uid]) { var sb = StreakFx.badge(StreakFx.alive(S.dms[uid]), false, { off: S.dms[uid].sd !== StreakFx.dayStr(Date.now()) }); if (sb) { nm.appendChild(document.createTextNode(' ')); nm.appendChild(sb); } }
      tx.appendChild(nm); tx.appendChild(el('div', 'men-s', sub)); r.appendChild(tx);
      if (unread) r.appendChild(el('span', 'ctab-n', ''));
      r.addEventListener('click', function () { openDm(uid, name); });
      box.appendChild(r);
    }
    if (!q) {
      if (recent.length) box.appendChild(el('div', 'dm-h', 'Percakapan'));
      recent.forEach(function (x) { row(x.uid, x.name || 'User', x.text || '', x.unread); });
      if (!recent.length) box.appendChild(el('div', 'chat-empty', 'Belum ada DM. Cari nama atau @username di atas.'));
    } else {
      remoteSearch(q, renderDmPanel);
      var res = (MEN.list || []).filter(function (u) { return u.uid !== S.uid && ((u.username || '').toLowerCase().indexOf(q) >= 0 || (u.name || '').toLowerCase().indexOf(q) >= 0); }).slice(0, 25);
      res.forEach(function (u) { row(u.uid, u.name || u.username, '@' + u.username); });
      if (!res.length) box.appendChild(el('div', 'chat-empty', 'User tidak ditemukan'));
    }
  }
  function bindTabs() {
    $('chat-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.ctab'); if (!b) return;
      var k = b.getAttribute('data-k');
      if (k === 'dm') openDmPanel(); else if (k === '+') openRoomManager(); else switchTarget({ room: k });
    });
    $('chat-dmhead-x').addEventListener('click', openDmPanel);
    $('chat-dmq').addEventListener('input', renderDmPanel);
    $('chat-mic-btn').addEventListener('click', function () { if (REC.mr) stopRec(false); else startRec(); });
    $('chat-rec-x').addEventListener('click', function () { stopRec(true); });
    $('chat-poll-btn').addEventListener('click', function () { $('chat-pollform').classList.toggle('show'); });
    $('chat-poll-x').addEventListener('click', function () { $('chat-pollform').classList.remove('show'); });
    $('chat-poll-ok').addEventListener('click', createPoll);
    $('chat-gv-btn').addEventListener('click', openGvForm);
    $('chat-gv-x').addEventListener('click', function () { $('chat-gvform').classList.remove('show'); });
    $('chat-gv-ok').addEventListener('click', createGv);
    paintTabs();
  }
  async function createPoll() {
    var q = $('chat-poll-q').value.trim();
    var opts = Array.prototype.map.call(document.querySelectorAll('.chat-poll-opt'), function (i) { return i.value.trim(); }).filter(Boolean);
    if (!q || opts.length < 2) { Toast.error('Isi pertanyaan dan minimal 2 pilihan'); return; }
    try {
      await AMApp.apiCall('POST', '/api/chat/poll', Object.assign({ q: q, opts: opts }, tfields()));
      $('chat-poll-q').value = ''; document.querySelectorAll('.chat-poll-opt').forEach(function (i) { i.value = ''; });
      $('chat-pollform').classList.remove('show'); S.stick = true;
      if (S.mode === 'poll') pollOnce();
    } catch (e) { Toast.error(e.message || 'Gagal membuat polling'); }
  }


  // ─── Giveaway & kuis ───
  S.mine = S.mine || {};
  function loadMine() {
    return AMApp.apiCall('GET', '/api/chat/mine').then(function (r) {
      S.mine = (r && r.data) || {};
      Object.keys(S.byId).forEach(function (id) { if (S.byId[id].gv || S.byId[id].qz) redrawMsg(id); });
    }).catch(function () { /* opsional */ });
  }
  function fmtLeft(ms) {
    var t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    return h ? h + 'j ' + m + 'm' : m ? m + 'm ' + sec + 'd' : sec + 'd';
  }
  var gvFin = {};
  function finishGv(id, extra) {
    return AMApp.apiCall('POST', '/api/chat/giveaway/finish', Object.assign({ id: id }, tfields(), extra || {})).then(function (r) {
      var m = S.byId[id];
      if (m && m.gv && r.data) { m.gv.done = true; if (r.data.cancel) m.gv.cancel = true; if (r.data.won) m.gv.won = r.data.won; redrawMsg(id); }
    });
  }
  function gvEl(m) {
    var g = m.gv, now = Date.now(), ended = !!g.done || now >= g.endsAt;
    var box = el('div', 'cm-ev cm-gv'); box.setAttribute('data-gv', m.id);
    var h = el('div', 'cm-ev-h'); h.appendChild(icon('gift')); h.appendChild(el('span', null, 'Giveaway')); box.appendChild(h);
    box.appendChild(el('div', 'cm-ev-prize', g.prize));
    box.appendChild(el('div', 'cm-ev-meta', g.w + ' pemenang' + (g.minLv ? ' · min. Level ' + g.minLv : '') + ' · ' + (g.n || 0) + ' peserta'));
    var joined = !!(S.mine[m.id] && S.mine[m.id].t === 'gv');
    if (g.done) {
      if (g.cancel) box.appendChild(el('div', 'cm-ev-win', 'Giveaway dibatalkan.'));
      else if (g.won && g.won.length) {
        var w = el('div', 'cm-ev-win'); w.appendChild(el('b', null, 'Pemenang: '));
        w.appendChild(document.createTextNode(g.won.map(function (x) { return (x.username ? '@' + x.username : x.name); }).join(', ')));
        box.appendChild(w);
        if (g.won.some(function (x) { return x.uid === S.uid; })) box.appendChild(el('div', 'cm-ev-win', 'Selamat, kamu menang! +50 XP'));
      } else box.appendChild(el('div', 'cm-ev-win', 'Selesai tanpa peserta.'));
    } else if (ended) {
      box.appendChild(el('div', 'cm-ev-win', 'Memilih pemenang…'));
      if (!gvFin[m.id]) { gvFin[m.id] = 1; finishGv(m.id).catch(function () { gvFin[m.id] = 0; }); }
    } else {
      var cd = el('div', 'cm-ev-meta', 'Berakhir dalam '); var sp = el('b', 'cm-gv-left', fmtLeft(g.endsAt - now)); sp.setAttribute('data-end', g.endsAt); cd.appendChild(sp); box.appendChild(cd);
      var b = el('button', 'cm-ev-btn', m.uid === S.uid ? 'Giveaway buatanmu' : joined ? 'Sudah ikut' : 'Ikut'); b.type = 'button';
      b.disabled = m.uid === S.uid || joined;
      b.addEventListener('click', function () {
        b.disabled = true;
        AMApp.apiCall('POST', '/api/chat/giveaway/join', Object.assign({ id: m.id }, tfields())).then(function (r) {
          S.mine[m.id] = { t: 'gv' }; if (r.data && r.data.n != null) g.n = r.data.n; redrawMsg(m.id); Toast.success('Kamu ikut giveaway!');
        }).catch(function (e) { b.disabled = false; Toast.error(e.message || 'Gagal ikut'); });
      });
      box.appendChild(b);
      if (m.uid === S.uid || isOwner()) {
        var row = el('div', 'cm-ev-row');
        var fin = el('button', 'cm-ev-btn', 'Akhiri sekarang'); fin.type = 'button';
        fin.addEventListener('click', function () { if (confirm('Akhiri giveaway sekarang dan pilih pemenang?')) finishGv(m.id, { force: true }).catch(function (e) { Toast.error(e.message); }); });
        var can = el('button', 'cm-ev-btn', 'Batalkan'); can.type = 'button';
        can.addEventListener('click', function () { if (confirm('Batalkan giveaway ini?')) finishGv(m.id, { cancel: true }).catch(function (e) { Toast.error(e.message); }); });
        row.appendChild(fin); row.appendChild(can); box.appendChild(row);
      }
    }
    return box;
  }
  setInterval(function () {
    if (document.hidden) return;
    var now = Date.now();
    document.querySelectorAll('.cm-gv-left').forEach(function (n) {
      var end = +n.getAttribute('data-end'); n.textContent = fmtLeft(end - now);
      if (end - now <= 0) { var id = n.closest('[data-gv]').getAttribute('data-gv'); if (S.byId[id]) redrawMsg(id); }
    });
  }, 1000);

  function qzEl(m) {
    var z = m.qz, mine = S.mine[m.id] && S.mine[m.id].t === 'qz' ? S.mine[m.id] : null;
    var closed = Date.now() - (m.ts || 0) > 24 * 3600 * 1000;
    var box = el('div', 'cm-ev cm-qz'); box.setAttribute('data-qz', m.id);
    var h = el('div', 'cm-ev-h'); h.appendChild(icon('quiz')); h.appendChild(el('span', null, 'Kuis harian' + (z.r ? ' · +' + z.r + ' XP' : ''))); box.appendChild(h);
    box.appendChild(el('div', 'cm-qz-q', z.q));
    z.opts.forEach(function (o, i) {
      var b = el('button', 'cm-qz-opt', o); b.type = 'button';
      if (mine) { b.disabled = true; if (i === mine.c) b.classList.add('ok'); else if (i === mine.o) b.classList.add('bad'); }
      else if (closed) b.disabled = true;
      b.addEventListener('click', function () {
        box.querySelectorAll('.cm-qz-opt').forEach(function (x) { x.disabled = true; });
        AMApp.apiCall('POST', '/api/chat/quiz/answer', Object.assign({ id: m.id, opt: i }, tfields())).then(function (r) {
          var d = r.data; S.mine[m.id] = { t: 'qz', o: i, c: d.correct, e: d.explain, ok: d.ok, xp: d.xp };
          z.n = (z.n || 0) + 1; if (d.ok) z.c = (z.c || 0) + 1;
          redrawMsg(m.id);
          if (d.ok) Toast.success('Benar!' + (d.xp ? ' +' + d.xp + ' XP' : '')); else Toast.info('Kurang tepat, coba lagi besok');
        }).catch(function (e) { redrawMsg(m.id); Toast.error(e.message || 'Gagal menjawab'); });
      });
      box.appendChild(b);
    });
    var meta = (z.n || 0) + ' menjawab · ' + (z.c || 0) + ' benar';
    if (mine) {
      if (mine.e) box.appendChild(el('div', 'cm-qz-exp', (mine.ok ? 'Benar! ' : 'Jawaban benar: ' + z.opts[mine.c] + '. ') + mine.e));
    } else if (closed) meta += ' · ditutup';
    box.appendChild(el('div', 'cm-ev-meta', meta));
    return box;
  }
  function openGvForm() { $('chat-gvform').classList.toggle('show'); }
  async function createGv() {
    var body = { prize: $('gv-prize').value.trim(), winners: +$('gv-w').value, minutes: +$('gv-min').value, minLv: +$('gv-lv').value || 0 };
    if (!body.prize) { Toast.error('Isi hadiah giveaway'); return; }
    try {
      await AMApp.apiCall('POST', '/api/chat/giveaway', Object.assign(body, tfields()));
      $('gv-prize').value = ''; $('chat-gvform').classList.remove('show'); S.stick = true;
      if (S.mode === 'poll') pollOnce();
    } catch (e) { Toast.error(e.message || 'Gagal membuat giveaway'); }
  }
  var lastTick = 0;
  function tickQuiz() {
    if (Date.now() - lastTick < 5 * 60 * 1000) return; lastTick = Date.now();
    AMApp.apiCall('POST', '/api/chat/tick', {}).then(function (r) { if (r && r.data && r.data.posted && S.mode === 'poll') pollOnce(); }).catch(function () { /* opsional */ });
  }

  // ─── Polling cadangan ─────────────────────────────────────
  var pollTimer = null, polling = false;
  async function pollOnce() {
    if (polling) return; polling = true;
    try {
      var r = await AMApp.apiCall('GET', '/api/chat/state?ping=1&' + tquery() + '&since=' + (S.lastTs || 0));
      var d = r.data || {};
      if (d.stickers) S.stickers = d.stickers;
      (d.messages || []).forEach(addMsg);
      S.pinsRoom = d.pins || []; S.legacyPin = null; renderPin();
      if (d.rooms) setRoomState(d.rooms, d.closed);
      if (d.polls) { S.polls = d.polls; repaintPolls(); }
      if (d.typing) { TY.others = d.typing; paintTyping(); }
      if (d.reads) { RD.reads = d.reads; updateSeen(); }
      setOnline(d.online || 1, true);
    } catch (e) { /* coba lagi di putaran berikut */ }
    polling = false;
  }
  async function startPolling() {
    S.mode = 'poll';
    var r = await AMApp.apiCall('GET', '/api/chat/state?ping=1&' + tquery() + '&since=0');
    var d = r.data || {};
    S.stickers = d.stickers || {};
    (d.messages || []).forEach(addMsg);
    S.pinsRoom = d.pins || []; S.legacyPin = null; renderPin();
    setRoomState(d.rooms || [], d.closed || {});
    S.polls = d.polls || {};
    TY.others = d.typing || {}; RD.reads = d.reads || {};
    setOnline(d.online || 1, true);
    finishInitial();
    if (!TY.timer) TY.timer = setInterval(paintTyping, 2000);
    pollTimer = setInterval(function () { if (!document.hidden) pollOnce(); }, POLL_MS);
    S.unsub.push(function () { clearInterval(pollTimer); });
  }

  function finishInitial() {
    S.ready = true;
    renderAll();
    scrollBottom();
    if (!S.scrollBound) { S.scrollBound = true; list.addEventListener('scroll', function () { S.stick = nearBottom(); if (S.stick) { hideNew(); markRead(); } }, { passive: true }); }
    updateSeen(); markRead();
  }

  // ─── Input ────────────────────────────────────────────────
  // ─── Popup @ (saran user) ─────────────────────────────────
  var MEN = { list: null, loading: false, items: [], idx: 0, start: -1 };
  function loadMembers() {
    if (MEN.list || MEN.loading) return;
    MEN.loading = true;
    AMApp.apiCall('GET', '/api/chat/members').then(function (r) { MEN.list = (r && r.data) || []; }).catch(function () { MEN.list = []; })
      .then(function () { MEN.loading = false; updateMention(); });
  }
  // Cari ke server untuk user yang tidak ada di daftar awal (akun banyak / baru daftar), lalu gabung ke MEN.list
  var SRCH = { t: 0, done: {} };
  function remoteSearch(q, cb) {
    q = String(q || '').replace(/^@/, '').trim().toLowerCase();
    if (!q || SRCH.done[q]) return;
    clearTimeout(SRCH.t);
    SRCH.t = setTimeout(function () {
      SRCH.done[q] = 1;
      AMApp.apiCall('GET', '/api/chat/members?q=' + encodeURIComponent(q)).then(function (r) {
        var add = (r && r.data) || []; if (!MEN.list) MEN.list = [];
        var have = {}; MEN.list.forEach(function (u) { have[u.uid] = 1; });
        var n = 0; add.forEach(function (u) { if (!have[u.uid]) { have[u.uid] = 1; MEN.list.push(u); n++; } });
        if (n) cb();
      }).catch(function () { delete SRCH.done[q]; });
    }, 250);
  }
  function closeMention() { MEN.start = -1; $('chat-men').classList.remove('show'); }
  function updateMention() {
    var box = $('chat-men');
    var pos = input.selectionStart == null ? input.value.length : input.selectionStart;
    var mm = /(^|\s)@([A-Za-z0-9_.]{0,30})$/.exec(input.value.slice(0, pos));
    if (!mm) { closeMention(); return; }
    MEN.start = pos - mm[2].length - 1;
    if (!MEN.list) { loadMembers(); return; }
    var q = mm[2].toLowerCase();
    if (q) remoteSearch(q, updateMention);
    var seen = {}; S.msgs.slice(-80).forEach(function (m) { seen[m.uid] = 1; });   // yang baru ngobrol didahulukan
    var res = MEN.list.filter(function (u) {
      if (u.uid === S.uid) return false;
      return !q || u.username.toLowerCase().indexOf(q) === 0 || u.name.toLowerCase().indexOf(q) >= 0 || u.username.toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) {
      var pa = a.username.toLowerCase().indexOf(q) === 0 ? 0 : 1, pb = b.username.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      return (pa - pb) || ((seen[b.uid] ? 1 : 0) - (seen[a.uid] ? 1 : 0)) || a.username.localeCompare(b.username);
    }).slice(0, 30);
    var items = [];
    if (isOwner() && (!q || 'semua'.indexOf(q) === 0 || 'all'.indexOf(q) === 0)) items.push({ all: true, username: 'semua' });
    items = items.concat(res);
    if (!items.length) { closeMention(); return; }
    MEN.items = items; MEN.idx = 0; renderMention();
  }
  function renderMention() {
    var box = $('chat-men'); box.textContent = '';
    MEN.items.forEach(function (u, i) {
      var row = el('div', 'men-row' + (i === MEN.idx ? ' on' : ''));
      if (u.all) {
        var ic = el('div', 'cm-ava men-all'); ic.appendChild(icon('users')); row.appendChild(ic);
        var tx = el('div', 'men-tx'); tx.appendChild(el('div', 'men-n', 'semua')); tx.appendChild(el('div', 'men-s', 'Sebut semua anggota di obrolan ini'));
        row.appendChild(tx);
      } else {
        row.appendChild(avatarEl(u.uid, u.name || u.username));
        var t2 = el('div', 'men-tx');
        var l1 = el('div', 'men-n', u.name || u.username);
        var bd = badgeEl(u.role); if (bd && u.role !== 'user') l1.appendChild(bd);
        t2.appendChild(l1); t2.appendChild(el('div', 'men-s', '@' + u.username));
        row.appendChild(t2);
      }
      row.addEventListener('mousedown', function (e) { e.preventDefault(); });
      row.addEventListener('click', function () { pickMention(u); });
      box.appendChild(row);
    });
    box.classList.add('show');
    var on = box.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  }
  function pickMention(u) {
    var pos = input.selectionStart == null ? input.value.length : input.selectionStart;
    var ins = '@' + u.username + ' ';
    input.value = input.value.slice(0, MEN.start) + ins + input.value.slice(pos);
    var np = MEN.start + ins.length;
    closeMention(); input.focus(); try { input.setSelectionRange(np, np); } catch (e) { /* abaikan */ } grow();
  }
  // Tandai notifikasi tag sebagai sudah dibaca (halaman chat = tempat membacanya)
  function clearMyMentions() {
    AMApp.apiCall('POST', '/api/chat/mentions/clear', {}).catch(function () { /* abaikan */ });
    try { var now = String(Date.now()); localStorage.setItem('am_cn_read_' + S.uid, now); localStorage.setItem('am_cn_toast_' + S.uid, now); } catch (e) { /* abaikan */ }
  }

  function grow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 110) + 'px';
    var n = input.value.length, c = $('chat-count');
    c.textContent = n + '/500'; c.classList.toggle('show', n > 400);
    syncAct();
  }

  function bind() {
    input.addEventListener('input', function () { grow(); updateMention(); noteTyping(input.value.length > 0); });
    input.addEventListener('click', updateMention);
    input.addEventListener('keyup', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') updateMention(); });
    input.addEventListener('keydown', function (e) {
      if (MEN.start >= 0 && MEN.items.length) {
        if (e.key === 'ArrowDown') { e.preventDefault(); MEN.idx = (MEN.idx + 1) % MEN.items.length; renderMention(); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); MEN.idx = (MEN.idx - 1 + MEN.items.length) % MEN.items.length; renderMention(); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(MEN.items[MEN.idx]); return; }
        if (e.key === 'Escape') { e.preventDefault(); closeMention(); return; }
      }
      // Desktop: Enter kirim, Shift+Enter baris baru. HP: Enter = baris baru (kirim lewat tombol).
      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); sendText(); }
    });
    input.addEventListener('focus', function () { document.documentElement.classList.add('chat-typing'); toggleStickers(false); toggleSheet(false); setTimeout(function () { if (S.stick) scrollBottom(); }, 250); });
    input.addEventListener('blur', function () { document.documentElement.classList.remove('chat-typing'); });
    // Jangan biarkan tombol mencuri fokus dari kolom ketik: blur memunculkan menu bawah lagi, tata letak bergeser
    // di antara tekan & lepas, dan klik pertama hilang. Dengan ini keyboard HP juga tetap terbuka saat kirim.
    ['chat-send', 'chat-clip', 'chat-stk-btn', 'chat-img-btn', 'chat-cam-btn', 'chat-mic-btn', 'chat-poll-btn'].forEach(function (id) {
      var b = $(id); b.addEventListener('mousedown', function (e) { e.preventDefault(); }); b.addEventListener('pointerdown', function (e) { if (e.pointerType === 'mouse') e.preventDefault(); });
    });
    $('chat-send').addEventListener('click', sendText);
    $('chat-stk-btn').addEventListener('click', function () { toggleStickers(); });
    $('chat-clip').addEventListener('click', function () { toggleSheet(); });
    $('chat-sheet').addEventListener('click', function (e) { if (e.target.closest('.chat-tile')) toggleSheet(false); });
    $('chat-img-btn').addEventListener('click', function () { $('chat-file').click(); });
    $('chat-cam-btn').addEventListener('click', function () { $('chat-cam').click(); });
    async function pickImage(e) {
      var f = e.target.files && e.target.files[0]; e.target.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) { Toast.warning('Pilih file gambar'); return; }
      try { setImage(await compress(f)); } catch (err) { Toast.error(err.message); }
    }
    $('chat-file').addEventListener('change', pickImage);
    $('chat-cam').addEventListener('change', pickImage);
    $('chat-back').addEventListener('click', function () { if (history.length > 1 && document.referrer) history.back(); else location.href = '/dashboard'; });
    $('chat-reply-x').addEventListener('click', clearReply);
    $('chat-prev-x').addEventListener('click', function () { setImage(null); });
    $('chat-pin-x').addEventListener('click', function (e) { e.stopPropagation(); var l = pinList(), p = l[S.pinIdx] || l[0]; if (p) unpin(p.id); });
    $('chat-pin').addEventListener('click', function () { var l = pinList(); if (l.length > 1) openPinList(); else if (l[0] && l[0].msgId) jumpTo(l[0].msgId); });
    $('chat-new').addEventListener('click', function () { scrollBottom(); hideNew(); });
    window.addEventListener('pagehide', function () { S.unsub.forEach(function (f) { try { f(); } catch (e) { /* abaikan */ } }); });
  }

  // ─── Mulai ────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', async function () {
    try { initParticles(); } catch (e) { /* abaikan */ }
    Nav.init('chat');
    list = $('chat-list'); input = $('chat-input');

    var user = null;
    try { user = await Auth.init({ waitProfile: false }); }
    catch (err) { Toast.error(err.message || 'Gagal terhubung. Coba refresh halaman.'); return; }
    if (!user) { window.location.href = '/login'; return; }

    var prof = Auth.userData;
    if (!prof) { try { prof = await Promise.race([Auth.profilePromise, new Promise(function (r) { setTimeout(r, 5000); })]); } catch (e) { prof = null; } }
    prof = prof || Auth.userData || {};
    S.uid = user.uid; S.role = prof.role || 'user';
    S.name = prof.name || user.displayName || 'User'; S.username = prof.username || '';
    if (prof.photoAnim && prof.photoAnim.url) avaCache[S.uid] = prof.photoAnim.url;
    else if (prof.photoURL && /^data:image\//.test(prof.photoURL)) avaCache[S.uid] = prof.photoURL;

    loadChamps();
    bind(); bindTabs();
    AMApp.apiCall('GET', '/api/chat/ai').then(function (r) { if (r && r.data) S.ai = r.data; }).catch(function () { /* asisten tidak aktif */ });
    $('chat-song-x').addEventListener('click', clearShare);
    checkShare(); watchBacksound();
    clearMyMentions();
    loadMine(); tickQuiz();
    try {
      await startRealtime();
    } catch (err) {
      console.warn('[chat] Realtime Firebase tidak tersedia, pakai mode cadangan:', err && err.message);
      S.unsub.forEach(function (f) { try { f(); } catch (e) { /* abaikan */ } }); S.unsub = [];
      S.msgs = []; S.byId = {}; S.lastTs = 0; S.ready = false;
      if (isOwner()) Toast.warning('Realtime Firebase belum aktif (cek Rules + FIREBASE_DATABASE_URL). Chat memakai mode cadangan.');
      try { await startPolling(); }
      catch (e2) { list.textContent = ''; list.appendChild(el('div', 'chat-empty', 'Gagal memuat chat: ' + (e2.message || 'coba lagi'))); }
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { clearMyMentions(); if (S.mode === 'poll') pollOnce(); } });
  });

  window.GlobalChat = { state: S };
})();
