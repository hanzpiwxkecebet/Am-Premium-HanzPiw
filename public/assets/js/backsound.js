/* Status bersama: satu salinan di localStorage dipakai semua skrip & iframe (hemat request ke server) */
if (!window.amStatus) {
  window.amStatus = function (maxAge, bust) {
    maxAge = maxAge || 30000;
    if (!bust) {
      try { var c = JSON.parse(localStorage.getItem('am_status_c') || 'null'); if (c && c.j && Date.now() - c.t < maxAge) return Promise.resolve(c.j); } catch (e) { /* abaikan */ }
      if (window.__amStP) return window.__amStP;
    }
    var p = fetch('/api/public/status' + (bust ? '?t=' + Date.now() : '')).then(function (r) { return r.json(); }).then(function (j) {
      try { if (j && j.data) localStorage.setItem('am_status_c', JSON.stringify({ t: Date.now(), j: j })); } catch (e) { /* abaikan */ }
      return j;
    });
    if (!bust) { window.__amStP = p; var clr = function () { window.__amStP = null; }; p.then(clr, clr); }
    return p;
  };
}
// Backsound global — dimuat di SEMUA halaman (login, dashboard, 404, dst.)
//
// Aturan:
//  - Default (dari owner, /api/public/status -> backsound): aktif + URL audio bawaan.
//  - Pilihan user (tombol speaker) disimpan di browser dan MENGALAHKAN default owner.
//  - Browser memblokir autoplay sebelum ada interaksi, jadi kalau diblokir: musik mulai
//    otomatis di sentuhan/klik/tombol pertama.
//  - Pindah halaman memuat ulang halaman, jadi posisi lagu disimpan & dilanjutkan.
(function () {
  'use strict';
  // Di dalam iframe (halaman menu di dalam shell): audio dipegang halaman induk supaya tidak putus
  // saat pindah menu. Halaman ini cukup memakai objek Backsound milik induk (mis. owner.html -> refresh()).
  if (window.top !== window) {
    try {
      if (window.top.Backsound) {
        window.Backsound = window.top.Backsound;
        // Menu punya equalizer di bar atas (tanpa tombol); halaman tanpa bar (login dll) memakai tombol bawaan
        if (window.top.Backsound.hideFloating) window.top.Backsound.hideFloating(!!document.querySelector('[data-music-bar]'));
      }
    } catch (e) { /* induk beda origin */ }
    return;
  }
  if (window.Backsound) return;

  var DEFAULT_URL = 'https://u.pone.rs/lgqzjhof.mp3';
  var KEY_CFG = 'bgm_cfg';     // cache setelan owner { enabled, url }
  var KEY_PREF = 'bgm_pref';   // pilihan user: 'on' | 'off' (kosong = ikut default owner)
  var KEY_POS = 'bgm_pos';     // { url, t, ts } posisi terakhir
  var VOLUME = 0.5;
  var RESUME_MAX_AGE = 10 * 60 * 1000; // posisi lebih lama dari ini tidak dilanjutkan

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }
  function lsJson(k) { try { return JSON.parse(lsGet(k) || 'null'); } catch (e) { return null; } }

  var KEY_SHUF = 'bgm_shuf', KEY_REP = 'bgm_rep', KEY_FAVS = 'bgm_favs';
  var KEY_CAT = 'bgm_cat';     // playlist yang dipilih user: 'ALL' | nama kategori

  function cleanList(arr) {
    var out = [];
    if (!Array.isArray(arr)) return out;
    for (var i = 0; i < arr.length && out.length < 60; i++) {
      var s = arr[i];
      if (s && validUrl(s.url)) out.push({ title: String(s.title || '').substring(0, 60) || ('Lagu ' + (out.length + 1)), url: s.url, cat: String(s.cat || '').toUpperCase().substring(0, 20) });
    }
    return out;
  }

  function validUrl(u) { return typeof u === 'string' && /^(https?:\/\/\S+|\/api\/public\/song\/[a-f0-9]{16})$/i.test(u); }

  var cfg = lsJson(KEY_CFG);
  var hasCachedCfg = !!(cfg && typeof cfg === 'object');
  if (!hasCachedCfg) cfg = { enabled: true, url: DEFAULT_URL };
  if (!validUrl(cfg.url)) cfg.url = DEFAULT_URL;
  cfg.enabled = cfg.enabled !== false;
  cfg.playlist = cleanList(cfg.playlist);

  var audio = null;
  var btn = null;
  var started = false;      // sudah pernah mulai memutar di halaman ini
  var blocked = false;      // autoplay diblokir, menunggu interaksi
  var failed = false;       // audio gagal dimuat
  var gestureBound = false;
  var lastSave = 0;
  var floatHidden = false;  // true = tombol melayang disembunyikan (halaman punya tombol musik sendiri di samping jam)
  var subs = [];            // pendengar status (dipakai bar musik + equalizer di halaman menu)
  var curUrl = '';          // lagu yang sedang dipilih
  var failCount = 0;        // berapa lagu berturut-turut gagal dimuat (untuk lompat otomatis)

  // ─── Playlist ────────────────────────────────────────────────
  // Daftar lagu = playlist owner; kalau kosong, satu-satunya lagu adalah 'url' bawaan.
  function songs() {
    return cfg.playlist.length ? cfg.playlist : [{ title: 'Backsound', url: cfg.url, cat: '' }];
  }
  // ─── Mode putar (acak / ulang) & favorit ────────────────────
  var shuffleOn = lsGet(KEY_SHUF) === '1';
  var repeatMode = ['all', 'one', 'off'].indexOf(lsGet(KEY_REP)) >= 0 ? lsGet(KEY_REP) : 'all';
  var favs = (function () { var a = lsJson(KEY_FAVS); return Array.isArray(a) ? a.filter(validUrl).slice(0, 60) : []; })();
  var favLoadedAt = 0;
  function isFav(url) { return favs.indexOf(url) >= 0; }
  function loopFlag() { return repeatMode === 'one' || (queue().length <= 1 && repeatMode !== 'off'); }
  function applyLoop() { if (audio) audio.loop = loopFlag(); }
  function toggleShuffle() { shuffleOn = !shuffleOn; lsSet(KEY_SHUF, shuffleOn ? '1' : '0'); emit(); }
  function cycleRepeat() { repeatMode = repeatMode === 'all' ? 'one' : repeatMode === 'one' ? 'off' : 'all'; lsSet(KEY_REP, repeatMode); applyLoop(); emit(); }
  // Halaman menu ada di iframe; ambil AMApp (token login) dari sana
  function api(method, path, body) {
    var w = null;
    try { if (window.AMApp) w = window; else { var fr = document.querySelector('iframe'); if (fr && fr.contentWindow && fr.contentWindow.AMApp) w = fr.contentWindow; } } catch (e) { w = null; }
    if (!w) return Promise.reject(new Error('belum login'));
    return w.AMApp.apiCall(method, path, body);
  }
  function loadFavs(force) {
    if (!force && Date.now() - favLoadedAt < 60000) return;
    favLoadedAt = Date.now();
    api('GET', '/api/auth/fav-songs').then(function (r) {
      favs = ((r && r.data) || []).filter(validUrl).slice(0, 60);
      lsSet(KEY_FAVS, JSON.stringify(favs));
      if (!queue().some(function (q) { return q.url === curUrl; })) { /* kategori FAVORIT kosong -> kembali ke ALL */ }
      if (favs.length === 0 && lsGet(KEY_CAT) === 'FAVORIT') lsSet(KEY_CAT, 'ALL');
      emit();
    }).catch(function () { favLoadedAt = 0; });
  }
  function toggleFav(url) {
    var i = favs.indexOf(url);
    if (i >= 0) favs.splice(i, 1); else { if (favs.length >= 60) return; favs.push(url); }
    lsSet(KEY_FAVS, JSON.stringify(favs));
    if (favs.length === 0 && lsGet(KEY_CAT) === 'FAVORIT') lsSet(KEY_CAT, 'ALL');
    emit();
    api('PUT', '/api/auth/fav-songs', { urls: favs }).catch(function () { /* tersimpan di perangkat; coba sinkron lagi nanti */ });
  }

  function categories() {
    var seen = {}, out = ['ALL'];
    if (favs.some(function (u) { return !!findSong(u); })) out.push('FAVORIT');
    songs().forEach(function (s) { if (s.cat && !seen[s.cat]) { seen[s.cat] = 1; out.push(s.cat); } });
    return out;
  }
  function currentCat() {
    var c = lsGet(KEY_CAT) || 'ALL';
    return categories().indexOf(c) === -1 ? 'ALL' : c;
  }
  function queue() {
    var c = currentCat();
    var q = c === 'ALL' ? songs() : c === 'FAVORIT' ? songs().filter(function (s) { return isFav(s.url); }) : songs().filter(function (s) { return s.cat === c; });
    return q.length ? q : songs();
  }
  function findSong(url) {
    var l = songs();
    for (var i = 0; i < l.length; i++) if (l[i].url === url) return l[i];
    return null;
  }
  function randomSong(q) { return q[Math.floor(Math.random() * q.length)]; }
  // Lagu awal: lanjutkan lagu terakhir kalau barusan (< 10 menit), selain itu ACAK supaya tiap user/kunjungan beda
  function pickInitial() {
    var q = queue();
    var pos = lsJson(KEY_POS);
    if (pos && pos.url && Date.now() - (pos.ts || 0) < RESUME_MAX_AGE) {
      for (var i = 0; i < q.length; i++) if (q[i].url === pos.url) return q[i].url;
    }
    return randomSong(q).url;
  }
  curUrl = pickInitial();

  // Sedang memuat/buffering: sudah diminta putar tapi data belum cukup untuk bunyi (koneksi lambat / ganti lagu)
  function isLoading() {
    return !!(audio && !audio.paused && !audio.ended && isEnabled() && !failed && !blocked && audio.readyState < 3);
  }
  function isPlaying() {
    return !!(audio && !audio.paused && !audio.ended && isEnabled() && !failed && audio.readyState >= 3);
  }
  function getState() {
    var cur = findSong(curUrl) || {};
    return { enabled: isEnabled(), playing: isPlaying(), loading: isLoading(), blocked: blocked, failed: failed,
             track: { title: cur.title || '', cat: cur.cat || '', url: curUrl }, cat: currentCat(), cats: categories(), count: queue().length };
  }

  // ─── Notifikasi media (Android/iOS): musik tetap jalan di latar belakang & layar kunci ───
  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var h = function (n, fn) { try { navigator.mediaSession.setActionHandler(n, fn); } catch (e) { /* tidak didukung */ } };
    h('play', function () { if (!isEnabled()) toggle(); else play(); });
    h('pause', function () { if (isEnabled()) toggle(); });
    h('nexttrack', function () { next(); });
    h('previoustrack', function () { prev(); });
    h('seekto', function (d) { if (audio && d && typeof d.seekTime === 'number') { try { audio.currentTime = d.seekTime; } catch (e) { /* abaikan */ } } });
  }
  var lastMsKey = '';
  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      var cur = findSong(curUrl) || {};
      var key = curUrl + '|' + (cur.title || '');
      if (key !== lastMsKey && window.MediaMetadata) {
        lastMsKey = key;
        navigator.mediaSession.metadata = new MediaMetadata({ title: cur.title || 'Backsound', artist: 'AM Premium', album: cur.cat || 'AM Premium Generator', artwork: [{ src: '/assets/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      }
      navigator.mediaSession.playbackState = (audio && !audio.paused) ? 'playing' : 'paused';
    } catch (e) { /* abaikan */ }
  }
  setupMediaSession();

  function emit() {
    var st = getState();
    updateMediaSession();
    subs = subs.filter(function (fn) {
      try { fn(st); return true; } catch (e) { return false; } // halaman pemilik fungsi sudah ditutup
    });
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    subs.push(fn);
    try { fn(getState()); } catch (e) { /* abaikan */ }
    return function () { subs = subs.filter(function (f) { return f !== fn; }); };
  }
  function hideFloating(flag) {
    floatHidden = !!flag;
    if (btn) btn.style.display = floatHidden ? 'none' : '';
  }

  function isEnabled() {
    var pref = lsGet(KEY_PREF);
    if (pref === 'on') return true;
    if (pref === 'off') return false;
    return cfg.enabled;
  }

  // ─── Tombol ──────────────────────────────────────────────────
  var ICON_ON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>';

  function injectStyle() {
    if (document.getElementById('bgm-style')) return;
    var st = document.createElement('style');
    st.id = 'bgm-style';
    st.textContent =
      '#bgm-toggle{position:fixed;z-index:800;top:calc(env(safe-area-inset-top,0px) + 12px);right:12px;width:38px;height:38px;' +
      'border-radius:50%;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;' +
      'color:var(--text-primary,#fff);background:var(--bg-glass,rgba(255,255,255,.08));border:1px solid var(--border-glass,rgba(255,255,255,.2));' +
      '-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);transition:transform .15s ease,opacity .2s ease,background .2s ease}' +
      '#bgm-toggle:hover{background:var(--bg-glass-hover,rgba(255,255,255,.16))}' +
      '#bgm-toggle:active{transform:scale(.92)}' +
      '#bgm-toggle.off{opacity:.65}' +
      '#bgm-toggle.waiting{animation:bgmPulse 1.6s ease-in-out infinite}' +
      '#bgm-toggle.failed{opacity:.4}' +
      '@keyframes bgmPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,255,255,.35)}50%{box-shadow:0 0 0 7px rgba(255,255,255,0)}}';
    document.head.appendChild(st);
  }

  function renderBtn() {
    emit();
    if (!btn) return;
    btn.style.display = floatHidden ? 'none' : '';
    var on = isEnabled();
    btn.innerHTML = on ? ICON_ON : ICON_OFF;
    btn.classList.toggle('off', !on);
    btn.classList.toggle('waiting', on && blocked && !failed);
    btn.classList.toggle('failed', failed);
    var label = failed ? 'Backsound gagal dimuat' : on ? (blocked ? 'Ketuk untuk memutar backsound' : 'Matikan backsound') : 'Nyalakan backsound';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function mountBtn() {
    if (btn || !document.body) return;
    injectStyle();
    btn = document.createElement('button');
    btn.id = 'bgm-toggle';
    btn.type = 'button';
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle();
    });
    document.body.appendChild(btn);
    renderBtn();
  }

  // ─── Audio ───────────────────────────────────────────────────
  function savePos(force) {
    if (!audio || !started) return;
    var now = Date.now();
    if (!force && now - lastSave < 1000) return;
    lastSave = now;
    lsSet(KEY_POS, JSON.stringify({ url: audio.src ? curUrl : '', t: audio.currentTime || 0, ts: now }));
  }

  var resumeTries = 0;
  function ensureAudio() {
    if (audio && audio.dataset.src === curUrl) return audio;
    if (audio) { try { audio.pause(); } catch (e) { /* abaikan */ } }
    audio = new Audio();
    audio.dataset.src = curUrl;
    var me0 = audio;
    audio.loop = loopFlag();   // ulang satu lagu / satu lagu saja: loop; selain itu lanjut ke berikutnya
    audio.preload = (window.AMDataSaver && window.AMDataSaver.active()) ? 'none' : 'auto';
    audio.volume = VOLUME;
    failed = false;

    var pos = lsJson(KEY_POS);
    var resumeAt = (pos && pos.url === curUrl && Date.now() - (pos.ts || 0) < RESUME_MAX_AGE) ? Number(pos.t) || 0 : 0;
    if (resumeAt > 0) {
      audio.addEventListener('loadedmetadata', function onMeta() {
        audio.removeEventListener('loadedmetadata', onMeta);
        try { if (resumeAt < (audio.duration || Infinity)) audio.currentTime = resumeAt; } catch (e) { /* abaikan */ }
      });
    }
    audio.addEventListener('timeupdate', function () { savePos(false); });
    // Dijeda sistem (layar mati / pindah aplikasi) padahal user tidak mematikan: lanjutkan lagi
    audio.addEventListener('pause', function () {
      if (me0 !== audio || !isEnabled() || audio.ended) return;
      resumeTries = (resumeTries || 0) + 1;
      if (resumeTries > 6) return;
      setTimeout(function () { if (me0 === audio && isEnabled() && audio.paused && !audio.ended) { try { var r = audio.play(); if (r && r.catch) r.catch(function () {}); } catch (e) { /* abaikan */ } } }, 350);
    });
    audio.addEventListener('playing', function () { resumeTries = 0; });
    ['play', 'playing', 'pause', 'ended', 'waiting', 'stalled', 'loadstart', 'loadeddata', 'canplay', 'seeking', 'seeked'].forEach(function (ev) { audio.addEventListener(ev, emit); });
    audio.addEventListener('playing', function () { if (audio && !audio.paused) failCount = 0; });
    var me = audio;   // abaikan kejadian dari audio lama yang sudah diganti (mis. error terlambat)
    audio.addEventListener('ended', function () {
      if (me !== audio) return;
      var q = queue();
      if (repeatMode === 'off' && !shuffleOn && q.length && q[q.length - 1].url === curUrl) { emit(); return; }   // selesai di lagu terakhir
      if (q.length > 1) next();
    });
    ['timeupdate', 'durationchange', 'loadedmetadata'].forEach(function (ev) { audio.addEventListener(ev, function () { if (me === audio) updateProgress(); }); });
    audio.addEventListener('error', function () {
      if (me !== audio) return;
      // Lagu rusak: lompat ke lagu berikutnya; baru dianggap gagal kalau semua lagu di playlist gagal
      if (queue().length > 1 && ++failCount < queue().length) { next(); return; }
      failed = true; blocked = false; renderBtn();
    });
    audio.src = curUrl;
    return audio;
  }

  function onFirstGesture() {
    unbindGesture();
    if (isEnabled()) play();
  }
  var GESTURE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'click'];
  var extraDocs = []; // dokumen iframe (halaman menu) yang ikut dipantau

  function gestureDocs() {
    extraDocs = extraDocs.filter(function (d) { try { return !!d.defaultView; } catch (e) { return false; } });
    return [document].concat(extraDocs);
  }
  function bindGesture() {
    if (gestureBound) return;
    gestureBound = true;
    gestureDocs().forEach(function (d) {
      GESTURE_EVENTS.forEach(function (ev) { d.addEventListener(ev, onFirstGesture, { capture: true, passive: true }); });
    });
  }
  function unbindGesture() {
    if (!gestureBound) return;
    gestureBound = false;
    gestureDocs().forEach(function (d) {
      GESTURE_EVENTS.forEach(function (ev) { d.removeEventListener(ev, onFirstGesture, { capture: true }); });
    });
  }
  // Dipanggil shell setiap halaman di iframe selesai dimuat
  function attachGestureTo(doc) {
    if (!doc || extraDocs.indexOf(doc) !== -1) return;
    extraDocs.push(doc);
    if (gestureBound) {
      GESTURE_EVENTS.forEach(function (ev) { doc.addEventListener(ev, onFirstGesture, { capture: true, passive: true }); });
    }
  }

  function play() {
    if (!isEnabled()) return;
    var a = ensureAudio();
    var pr;
    try { pr = a.play(); } catch (e) { pr = null; }
    started = true;
    if (pr && typeof pr.then === 'function') {
      pr.then(function () {
        if (a !== audio) return;
        blocked = false;
        unbindGesture();
        renderBtn();
      }).catch(function (err) {
        if (a !== audio) return;   // lagu sudah diganti (mis. lompat dari lagu rusak)
        if (err && err.name === 'NotAllowedError') {
          blocked = true;     // butuh interaksi user dulu
          bindGesture();
        } else if (err && err.name !== 'AbortError') {
          // Banyak lagu: event 'error' pada audio yang akan melompat ke lagu berikutnya
          if (queue().length <= 1) failed = true;
        }
        renderBtn();
      });
    } else {
      blocked = false;
      renderBtn();
    }
  }

  function stop() {
    savePos(true);
    if (audio) { try { audio.pause(); } catch (e) { /* abaikan */ } }
    blocked = false;
    unbindGesture();
  }

  function apply() {
    if (isEnabled()) play(); else stop();
    renderBtn();
  }

  function toggle() {
    var next = !isEnabled();
    lsSet(KEY_PREF, next ? 'on' : 'off');
    if (next) { failed = false; blocked = false; }
    apply(); // dipanggil dari klik user, jadi lolos aturan autoplay
  }

  // ─── Setelan owner ───────────────────────────────────────────
  function setCfg(next) {
    var url = next && validUrl(next.url) ? next.url : DEFAULT_URL;
    var enabled = !next || next.enabled !== false;
    cfg = { enabled: enabled, url: url, playlist: cleanList(next && next.playlist) };
    lsSet(KEY_CFG, JSON.stringify(cfg));
    // Lagu yang sedang dipilih sudah tidak ada di playlist baru: ganti (acak) dan mulai dari awal
    var changed = !findSong(curUrl) || (audio && loopFlag() !== audio.loop);
    if (!findSong(curUrl)) {
      lsSet(KEY_POS, '');
      if (audio) { try { audio.pause(); } catch (e) { /* abaikan */ } audio = null; }
      curUrl = pickInitial();
      failed = false; failCount = 0;
    } else if (audio) {
      applyLoop();
    }
    return changed;
  }

  function fetchCfg(timeoutMs, bust) {
    var timer;
    var limit = new Promise(function (_, rej) { timer = setTimeout(rej, timeoutMs || 6000); });
    return Promise.race([window.amStatus(30000, bust), limit])
      .then(function (j) { return j && j.data && j.data.backsound ? j.data.backsound : null; })
      .catch(function () { return null; })
      .then(function (b) { clearTimeout(timer); return b; });
  }

  // Panggil setelah owner menyimpan setelan supaya langsung berlaku di halaman ini
  function refresh() {
    return fetchCfg(6000, true).then(function (b) {
      if (!b) return;
      setCfg(b);
      apply();
    });
  }

  // Sinkron setelan/playlist owner tanpa refresh halaman (lagu baru langsung muncul untuk user yang sedang membuka web).
  // Halaman induk (shell) tidak pernah dimuat ulang saat pindah menu, jadi harus disegarkan berkala.
  var syncing = false, lastSync = 0;
  function syncCfg(force) {
    if (syncing || (!force && Date.now() - lastSync < 20000)) return Promise.resolve();
    syncing = true; lastSync = Date.now();
    return fetchCfg(6000, false).then(function (nb) {
      syncing = false;
      if (!nb) return;
      var before = JSON.stringify(cfg), wasCur = curUrl, wasEnabled = cfg.enabled;
      setCfg(nb);
      if (JSON.stringify(cfg) === before) return;
      if (curUrl !== wasCur || nb.enabled !== wasEnabled) apply(); else { renderBtn(); }
    }).catch(function () { syncing = false; });
  }
  setInterval(function () { if (!document.hidden) syncCfg(false); }, 120000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) syncCfg(false); });

  // ─── Start ───────────────────────────────────────────────────
  function start() {
    setTimeout(function () { loadFavs(true); }, 4000);
    mountBtn();
    // Tanpa cache setelan owner (kunjungan pertama): tunggu sebentar supaya tidak sempat
    // memutar audio kalau owner menetapkan default nonaktif.
    var ready = hasCachedCfg ? Promise.resolve(null) : fetchCfg(2500);
    ready.then(function (b) {
      if (b) { setCfg(b); hasCachedCfg = true; }
      apply();
      // Segarkan setelan di belakang layar (halaman berikutnya memakai cache baru)
      if (hasCachedCfg && !b) {
        fetchCfg(6000).then(function (nb) {
          if (!nb) return;
          var before = JSON.stringify(cfg);
          var wasCur = curUrl;
          setCfg(nb);
          if (JSON.stringify(cfg) !== before && (curUrl !== wasCur || nb.enabled !== JSON.parse(before).enabled)) apply();
          else emit();
        });
      }
    });
  }

  // Simpan posisi saat halaman ditinggalkan / disembunyikan
  window.addEventListener('pagehide', function () { savePos(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { savePos(true); return; }
    // Kembali ke aplikasi: kalau musik dijeda sistem padahal masih nyala, lanjutkan
    if (started && isEnabled() && audio && audio.paused && !blocked) play();
  });

  // Sinkron antar tab: pilihan user berubah di tab lain
  window.addEventListener('storage', function (e) {
    if (e.key === KEY_PREF) apply();
  });


  // ─── Ganti lagu / playlist ───────────────────────────────────
  function setTrack(url, userPlay) {
    if (!findSong(url)) return;
    if (audio) { savePos(true); try { audio.pause(); } catch (e) { /* abaikan */ } audio = null; }
    curUrl = url;
    lsSet(KEY_POS, '');
    failed = false;
    if (userPlay) { lsSet(KEY_PREF, 'on'); blocked = false; }
    if (isEnabled()) play(); else emit();
    renderBtn();
  }
  function step(dir) {
    var q = queue();
    var pos = -1;
    for (var i = 0; i < q.length; i++) if (q[i].url === curUrl) { pos = i; break; }
    var n = q[(pos + dir + q.length) % q.length];
    if (shuffleOn && dir > 0 && q.length > 1) { do { n = randomSong(q); } while (n.url === curUrl); }
    if (q.length === 1 && audio) { try { audio.currentTime = 0; } catch (e) { /* abaikan */ } if (isEnabled()) play(); return; }
    setTrack(n.url, false);
  }
  function next() { step(1); }
  function prev() { step(-1); }
  function setCategory(c) {
    if (categories().indexOf(c) === -1) c = 'ALL';
    lsSet(KEY_CAT, c);
    var q = queue();
    var stay = q.some(function (s) { return s.url === curUrl; });
    applyLoop();
    if (!stay) setTrack(randomSong(q).url, false); else emit();
  }

  // ─── Progress & lirik ───────────────────────────────────────
  var lyrHold = 0, seeking = false, lyrOpen = false, lyr = { url: '', lines: null, timed: false, text: '', loading: false }, lyrCache = {};
  function fmtTime(n) { n = Math.max(0, Math.floor(n || 0)); return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2); }
  function parseLyrics(text) {
    var lines = [], timed = false;
    String(text || '').split('\n').forEach(function (raw) {
      var m = /^((?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/.exec(raw.trim());
      if (m) {
        timed = true;
        var re = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, t;
        while ((t = re.exec(m[1]))) lines.push({ t: Number(t[1]) * 60 + Number(t[2]) + (t[3] ? Number('0.' + t[3]) : 0), text: m[2].trim() });
      } else if (!/^\[[a-z]+:.*\]$/i.test(raw.trim())) lines.push({ t: -1, text: raw.trim() });
    });
    if (!lines.some(function (l) { return l.text; })) lines = [];
    if (timed) lines = lines.filter(function (l) { return l.t >= 0; }).sort(function (a, b) { return a.t - b.t; });
    return { lines: lines, timed: timed };
  }
  function loadLyrics() {
    if (!sheet || sheet.hidden) return;
    var box = sheet.querySelector('.bgm-lyr'); if (!box) return;
    box.hidden = !lyrOpen;
    if (!lyrOpen) return;
    if (lyr.url === curUrl && lyr.lines) return;
    lyr = { url: curUrl, lines: null, timed: false, loading: true };
    box.textContent = 'Memuat lirik…';
    var want = curUrl;
    var done = function (text) {
      lyrCache[want] = text;
      if (curUrl !== want) return;
      var p = parseLyrics(text);
      lyr = { url: want, lines: p.lines, timed: p.timed, loading: false };
      box.textContent = '';
      if (!p.lines.length) { box.textContent = 'Belum ada lirik untuk lagu ini.'; return; }
      var hold = function () { lyrHold = Date.now() + 3500; };
      box.onwheel = hold; box.ontouchstart = hold; box.ontouchmove = hold;
      p.lines.forEach(function (l, i) { var d = el('div', 'ln', l.text || ''); if (!l.text) d.appendChild(ic('music')); d.setAttribute('data-i', i); box.appendChild(d); });
      updateProgress();
    };
    if (lyrCache[want] != null) { done(lyrCache[want]); return; }
    fetch('/api/public/lyrics?u=' + encodeURIComponent(want)).then(function (r) { return r.json(); })
      .then(function (j) { done((j && j.data && j.data.text) || ''); }).catch(function () { if (curUrl === want) { box.textContent = 'Lirik gagal dimuat.'; lyr.lines = null; } });
  }
  function updateProgress() {
    if (!sheet || sheet.hidden || !audio) return;
    var d = audio.duration, t = audio.currentTime || 0;
    var seek = sheet.querySelector('.bgm-seek');
    sheet.querySelector('.bgm-tdur').textContent = isFinite(d) ? fmtTime(d) : '0:00';
    if (!seeking) {
      sheet.querySelector('.bgm-tcur').textContent = fmtTime(t);
      seek.value = isFinite(d) && d > 0 ? String(Math.round(t / d * 1000)) : '0';
    }
    if (lyrOpen && lyr.timed && lyr.lines && lyr.url === curUrl) {
      var idx = -1;
      for (var i = 0; i < lyr.lines.length; i++) { if (lyr.lines[i].t <= t + 0.15) idx = i; else break; }
      var box = sheet.querySelector('.bgm-lyr'), prev = box.querySelector('.ln.cur'), node = idx >= 0 ? box.querySelector('.ln[data-i="' + idx + '"]') : null;
      if (prev !== node) {
        if (prev) prev.classList.remove('cur');
        if (node) {
          node.classList.add('cur');
          // Pusatkan baris aktif di kotak lirik (dihitung dari posisi layar, bukan offsetTop yang bergantung elemen induk)
          if (Date.now() > lyrHold) {
            var br = box.getBoundingClientRect(), nr = node.getBoundingClientRect();
            var want = box.scrollTop + (nr.top - br.top) - (box.clientHeight - node.offsetHeight) / 2;
            var max = box.scrollHeight - box.clientHeight;
            want = Math.max(0, Math.min(max, want));
            var far = Math.abs(want - box.scrollTop) > box.clientHeight * 1.2;   // lompat jauh (seek / buka pertama): langsung, bukan meluncur
            try { box.scrollTo({ top: want, behavior: far ? 'auto' : 'smooth' }); } catch (e) { box.scrollTop = want; }
          }
        }
      }
    }
  }

  // ─── Panel playlist (bottom sheet, dibuka dengan menekan equalizer) ─────
  var sheet = null;
  var SHEET_CSS =
    '.bgm-sheet{position:fixed;inset:0;z-index:900;display:flex;align-items:flex-end;justify-content:center}' +
    '.bgm-sheet[hidden]{display:none}' +
    '.bgm-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.55);animation:bgmFade .2s ease}' +
    '.bgm-panel{position:relative;width:min(100%,520px);max-height:78vh;display:flex;flex-direction:column;gap:12px;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));' +
    'border-radius:24px 24px 0 0;background:var(--bg-secondary,#16161a);color:var(--text-primary,#fff);border:1px solid var(--border-glass,rgba(255,255,255,.2));border-bottom:0;' +
    '-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);animation:bgmUp .25s ease;font-family:inherit}' +
    '.bgm-head{display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:1rem}' +
    '.bgm-x{width:32px;height:32px;border-radius:50%;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;font-size:1rem;cursor:pointer}' +
    '.bgm-now{display:flex;flex-direction:column;gap:2px;min-width:0}' +
    '.bgm-now-title{font-weight:600;font-size:.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.bgm-now-sub{font-size:.75rem;color:var(--text-muted,#aaa)}' +
    '.bgm-ctrl{display:flex;align-items:center;justify-content:center;gap:14px}' +
    '.bgm-ctrl button{width:44px;height:44px;border-radius:50%;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform .12s}' +
    '.bgm-ctrl button:active{transform:scale(.9)}' +
    '.bgm-ctrl .bgm-pp{width:54px;height:54px}' +
    '.bgm-cats{display:flex;flex-wrap:wrap;gap:8px;max-height:132px;overflow-y:auto;padding-bottom:2px;scrollbar-width:none}' +
    '.bgm-cats::-webkit-scrollbar{display:none}' +
    '.bgm-chip{flex:0 0 auto;padding:7px 14px;border-radius:999px;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;font-size:.78rem;font-weight:700;letter-spacing:.5px;cursor:pointer}' +
    '.bgm-req{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap}.bgm-req[hidden]{display:none}.bgm-reqin{flex:1 1 120px;min-width:0;height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;font:inherit;font-size:.82rem}' +
    '.bgm-chip.active{background:var(--text-primary,#fff);color:var(--bg-primary,#000)}' +
    // Saat lagu banyak, hanya daftar yang boleh menyusut/scroll; judul, tombol, dan chip kategori tidak boleh gepeng
    '.bgm-panel>*{flex-shrink:0}.bgm-panel>.bgm-list{flex:1 1 auto;min-height:0}' +
    '.bgm-cats{min-height:44px;align-items:flex-start}.bgm-chip{height:36px;display:inline-flex;align-items:center}' +
    '.bgm-row{flex:0 0 auto}.bgm-item,.bgm-share{flex-shrink:0}.bgm-row .bgm-item{flex-shrink:1;min-height:44px}' +
    '.bgm-list{overflow-y:auto;display:flex;flex-direction:column;gap:6px;min-height:0;-webkit-overflow-scrolling:touch}' +
    '.bgm-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:10px 12px;border-radius:14px;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:transparent;color:inherit;cursor:pointer;font-size:.85rem}' +
    '.bgm-row{display:flex;align-items:center;gap:6px}.bgm-row .bgm-item{flex:1;min-width:0;width:auto}' +
    '.bgm-share{flex:0 0 40px;width:40px;height:40px;border-radius:50%;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center}.bgm-share:active{transform:scale(.9)}' +
    '.bgm-item.cur{background:var(--bg-glass-hover,rgba(255,255,255,.14))}' +
    '.bgm-item .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.bgm-item .c{font-size:.65rem;font-weight:700;letter-spacing:.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--border-glass,rgba(255,255,255,.2));color:var(--text-muted,#aaa)}' +
    '.bgm-item .n{width:18px;text-align:center;color:var(--text-muted,#aaa);font-size:.75rem}' +
    '.bgm-ctrl .bgm-mode{width:38px;height:38px;font-size:1rem;opacity:.55}.bgm-ctrl .bgm-mode.on{opacity:1;border-color:var(--neon-blue,#4da3ff);background:var(--bg-glass-hover,rgba(255,255,255,.14))}' +
    '.bgm-prog{display:flex;align-items:center;gap:8px;font-size:.7rem;font-family:var(--font-mono,monospace);color:var(--text-muted,#aaa)}' +
    '.bgm-prog input{flex:1;min-width:0;accent-color:var(--neon-blue,#4da3ff);height:22px}' +
    '.bgm-prog span{min-width:34px;text-align:center}' +
    '.bgm-tools{display:flex;gap:8px}' +
    '.bgm-lyr{position:relative;max-height:30vh;overflow-y:auto;overscroll-behavior:contain;padding:10px 12px;border-radius:14px;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.06));font-size:.88rem;line-height:1.7;text-align:center;white-space:pre-wrap}' +
    '.bgm-lyr[hidden]{display:none}' +
    '.bgm-lyr .ln{opacity:.55;transition:opacity .2s,transform .2s}.bgm-lyr .ln.cur{opacity:1;font-weight:700;transform:scale(1.04)}' +
    '.bgm-fav{flex:0 0 40px;width:40px;height:40px;border-radius:50%;border:1px solid var(--border-glass,rgba(255,255,255,.2));background:var(--bg-glass,rgba(255,255,255,.08));color:inherit;cursor:pointer;font-size:1.05rem;display:flex;align-items:center;justify-content:center}.bgm-fav.on{color:#ff4d6d}.bgm-fav:active{transform:scale(.9)}' +
    '@keyframes bgmUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}' +
    '@keyframes bgmFade{from{opacity:0}to{opacity:1}}';
  var I_PREV = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9.5 12z"/></svg>';
  var I_NEXT = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l10.5-7z"/></svg>';
  var I_SHARE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>';
  var I_PLAY = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
  var I_PAUSE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

  function ic(n) { var i = document.createElement('i'); i.className = 'ic ic-' + n; return i; }
  (function () { try { if (!document.querySelector('link[data-chat-icons]')) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/assets/css/chat-icons.css?v=1'; l.setAttribute('data-chat-icons', '1'); document.head.appendChild(l); } } catch (e) { /* abaikan */ } })();
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function renderSheet() {
    if (!sheet || sheet.hidden) return;
    var st = getState();
    sheet.querySelector('.bgm-now-title').textContent = st.track.title || '—';
    sheet.querySelector('.bgm-now-sub').textContent =
      (st.failed ? 'Gagal dimuat' : st.loading ? 'Memuat lagu…' : st.playing ? 'Sedang diputar' : st.blocked ? 'Ketuk untuk memutar' : 'Dijeda') + ' • ' + st.cat + ' • ' + st.count + ' lagu';
    sheet.querySelector('.bgm-pp').innerHTML = st.playing ? I_PAUSE : I_PLAY;
    var sb = sheet.querySelector('.bgm-shuf'), rb = sheet.querySelector('.bgm-rep');
    sb.classList.toggle('on', shuffleOn); sb.title = shuffleOn ? 'Acak: nyala' : 'Acak: mati';
    rb.classList.toggle('on', repeatMode !== 'off'); rb.textContent = ''; rb.appendChild(ic(repeatMode === 'one' ? 'repeat1' : 'repeat')); rb.title = repeatMode === 'one' ? 'Ulang 1 lagu' : repeatMode === 'all' ? 'Ulang semua' : 'Tidak mengulang';
    updateProgress(); loadLyrics();
    var chips = sheet.querySelector('.bgm-cats');
    chips.textContent = '';
    st.cats.forEach(function (c) {
      var b = el('button', 'bgm-chip' + (c === st.cat ? ' active' : ''), c);
      b.type = 'button';
      b.addEventListener('click', function () { setCategory(c); });
      chips.appendChild(b);
    });
    var list = sheet.querySelector('.bgm-list');
    list.textContent = '';
    queue().forEach(function (s, i) {
      var b = el('button', 'bgm-item' + (s.url === curUrl ? ' cur' : ''));
      b.type = 'button';
      var nn = el('span', 'n', s.url === curUrl && st.playing ? '' : String(i + 1)); if (s.url === curUrl && st.playing) nn.appendChild(ic('music')); b.appendChild(nn);
      b.appendChild(el('span', 't', s.title));
      if (s.cat) b.appendChild(el('span', 'c', s.cat));
      b.addEventListener('click', function () { setTrack(s.url, true); });
      var row = el('div', 'bgm-row');
      var sh = el('button', 'bgm-share'); sh.type = 'button'; sh.innerHTML = I_SHARE; sh.title = 'Teruskan ke Chat Global'; sh.setAttribute('aria-label', 'Teruskan ' + s.title + ' ke Chat Global');
      sh.addEventListener('click', function (e) { e.stopPropagation(); shareToChat(s.url); });
      var fv = el('button', 'bgm-fav' + (isFav(s.url) ? ' on' : '')); fv.appendChild(ic(isFav(s.url) ? 'heart-fill' : 'heart')); fv.type = 'button'; fv.title = isFav(s.url) ? 'Hapus dari favorit' : 'Tambah ke favorit'; fv.setAttribute('aria-label', fv.title);
      fv.addEventListener('click', function (e) { e.stopPropagation(); toggleFav(s.url); });
      row.appendChild(b); row.appendChild(fv); row.appendChild(sh);
      list.appendChild(row);
    });
  }
  function buildSheet() {
    if (sheet) return sheet;
    if (!document.getElementById('bgm-sheet-style')) {
      var st = document.createElement('style');
      st.id = 'bgm-sheet-style';
      st.textContent = SHEET_CSS;
      document.head.appendChild(st);
    }
    sheet = el('div', 'bgm-sheet');
    sheet.id = 'bgm-sheet';
    sheet.hidden = true;
    var backdrop = el('div', 'bgm-backdrop');
    var panel = el('div', 'bgm-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Playlist lagu');
    var head = el('div', 'bgm-head');
    head.appendChild(el('span', '', 'Playlist'));
    var x = el('button', 'bgm-x'); x.appendChild(ic('close')); x.type = 'button'; x.setAttribute('aria-label', 'Tutup');
    head.appendChild(x);
    var now = el('div', 'bgm-now');
    now.appendChild(el('div', 'bgm-now-title'));
    now.appendChild(el('div', 'bgm-now-sub'));
    var ctrl = el('div', 'bgm-ctrl');
    var bp = el('button', 'bgm-prev'); bp.type = 'button'; bp.innerHTML = I_PREV; bp.setAttribute('aria-label', 'Lagu sebelumnya');
    var pp = el('button', 'bgm-pp'); pp.type = 'button'; pp.setAttribute('aria-label', 'Putar / jeda');
    var bn = el('button', 'bgm-next'); bn.type = 'button'; bn.innerHTML = I_NEXT; bn.setAttribute('aria-label', 'Lagu berikutnya');
    var bsh = el('button', 'bgm-mode bgm-shuf'); bsh.appendChild(ic('shuffle')); bsh.type = 'button'; bsh.setAttribute('aria-label', 'Acak');
    var brp = el('button', 'bgm-mode bgm-rep'); brp.appendChild(ic('repeat')); brp.type = 'button'; brp.setAttribute('aria-label', 'Ulangi');
    ctrl.appendChild(bsh); ctrl.appendChild(bp); ctrl.appendChild(pp); ctrl.appendChild(bn); ctrl.appendChild(brp);
    var prog = el('div', 'bgm-prog');
    var tcur = el('span', 'bgm-tcur', '0:00');
    var seek = document.createElement('input'); seek.type = 'range'; seek.min = '0'; seek.max = '1000'; seek.value = '0'; seek.className = 'bgm-seek'; seek.setAttribute('aria-label', 'Posisi lagu');
    var tdur = el('span', 'bgm-tdur', '0:00');
    prog.appendChild(tcur); prog.appendChild(seek); prog.appendChild(tdur);
    seek.addEventListener('input', function () { seeking = true; if (audio && audio.duration) tcur.textContent = fmtTime(audio.duration * seek.value / 1000); });
    seek.addEventListener('change', function () { if (audio && audio.duration) { try { audio.currentTime = audio.duration * seek.value / 1000; } catch (e) { /* abaikan */ } } seeking = false; });
    var tools = el('div', 'bgm-tools');
    var lyrBtn = el('button', 'bgm-chip bgm-lyrbtn'); lyrBtn.appendChild(ic('mic')); lyrBtn.appendChild(document.createTextNode(' Lirik')); lyrBtn.type = 'button';
    lyrBtn.addEventListener('click', function () { lyrOpen = !lyrOpen; lyrBtn.classList.toggle('active', lyrOpen); loadLyrics(); });
    tools.appendChild(lyrBtn);
    var reqBtn = el('button', 'bgm-chip bgm-reqbtn'); reqBtn.appendChild(ic('music')); reqBtn.appendChild(document.createTextNode(' Request')); reqBtn.type = 'button';
    tools.appendChild(reqBtn);
    var reqBox = el('div', 'bgm-req'); reqBox.hidden = true;
    var rTitle = document.createElement('input'); rTitle.className = 'bgm-reqin'; rTitle.maxLength = 80; rTitle.placeholder = 'Judul lagu'; rTitle.setAttribute('aria-label', 'Judul lagu');
    var rArtist = document.createElement('input'); rArtist.className = 'bgm-reqin'; rArtist.maxLength = 60; rArtist.placeholder = 'Artis (opsional)'; rArtist.setAttribute('aria-label', 'Artis');
    var rSend = el('button', 'bgm-chip bgm-reqsend', 'Kirim'); rSend.type = 'button';
    reqBox.appendChild(rTitle); reqBox.appendChild(rArtist); reqBox.appendChild(rSend);
    reqBtn.addEventListener('click', function () { reqBox.hidden = !reqBox.hidden; reqBtn.classList.toggle('active', !reqBox.hidden); if (!reqBox.hidden) rTitle.focus(); });
    rSend.addEventListener('click', function () {
      var t = rTitle.value.trim(); if (t.length < 2 || rSend.disabled) return;
      rSend.disabled = true;
      api('POST', '/api/auth/song-request', { title: t, artist: rArtist.value.trim() }).then(function () {
        rSend.textContent = 'Terkirim'; rTitle.value = ''; rArtist.value = '';
        setTimeout(function () { rSend.textContent = 'Kirim'; rSend.disabled = false; reqBox.hidden = true; reqBtn.classList.remove('active'); }, 1500);
      }).catch(function (e) {
        rSend.textContent = (e && e.message) ? String(e.message).slice(0, 40) : 'Gagal';
        setTimeout(function () { rSend.textContent = 'Kirim'; rSend.disabled = false; }, 2500);
      });
    });
    var lyr = el('div', 'bgm-lyr'); lyr.hidden = true;
    panel.appendChild(head); panel.appendChild(now); panel.appendChild(ctrl); panel.appendChild(prog); panel.appendChild(tools); panel.appendChild(reqBox); panel.appendChild(lyr);
    panel.appendChild(el('div', 'bgm-cats')); panel.appendChild(el('div', 'bgm-list'));
    sheet.appendChild(backdrop); sheet.appendChild(panel);
    document.body.appendChild(sheet);
    backdrop.addEventListener('click', closePlaylist);
    x.addEventListener('click', closePlaylist);
    bp.addEventListener('click', prev);
    bn.addEventListener('click', next);
    bsh.addEventListener('click', toggleShuffle);
    brp.addEventListener('click', cycleRepeat);
    pp.addEventListener('click', function () { toggle(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePlaylist(); });
    subs.push(renderSheet);
    return sheet;
  }
  function openPlaylist() {
    if (!document.body) return;
    syncCfg(true);   // buka playlist = ambil daftar lagu terbaru
    loadFavs(false);
    buildSheet();
    sheet.hidden = false;
    renderSheet();
  }
  function closePlaylist() { if (sheet) sheet.hidden = true; }

  // ─── Teruskan lagu ke Global Chat ───────────────────────────
  // Lagu disimpan sementara; halaman Chat menampilkan pratinjau + tombol Kirim (bisa ditambah teks).
  function shareToChat(url) {
    var song = findSong(url || curUrl);
    if (!song) return false;
    lsSet('am_share_song', JSON.stringify({ url: song.url, title: song.title, cat: song.cat, ts: Date.now() }));
    closePlaylist();
    try {
      var fr = document.querySelector('iframe');
      var w = fr && fr.contentWindow;
      var onChat = w && /^\/(chat|pages\/chat\.html)\/?$/.test(w.location.pathname);
      if (onChat && w.AMChat && w.AMChat.checkShare) w.AMChat.checkShare();
      else if (w) w.location.assign('/chat');
      else window.location.assign('/chat');
    } catch (e) { window.location.assign('/chat'); }
    return true;
  }
  // Putar lagu kiriman dari chat. false = lagu sudah tidak ada di playlist.
  function playUrl(url) {
    if (!findSong(url)) return false;
    if (!queue().some(function (q) { return q.url === url; })) lsSet(KEY_CAT, 'ALL');
    setTrack(url, true);
    return true;
  }

  window.Backsound = {
    toggle: toggle,
    refresh: refresh,
    isEnabled: isEnabled,
    isPlaying: isPlaying,
    getState: getState,
    subscribe: subscribe,
    hideFloating: hideFloating,
    attachGestureTo: attachGestureTo,
    next: next,
    prev: prev,
    setCategory: setCategory,
    openPlaylist: openPlaylist,
    shareToChat: shareToChat,
    playUrl: playUrl,
    toggleShuffle: toggleShuffle,
    cycleRepeat: cycleRepeat,
    toggleFav: toggleFav,
    isFav: isFav,
    hasSong: function (u) { return !!findSong(u); },
    closePlaylist: closePlaylist,
    defaultUrl: DEFAULT_URL,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
