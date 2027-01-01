// Runtime bersama semua game: sesi ke server, HUD, jeda/ulang/keluar, layar selesai, suara, orientasi, layar penuh.
(function () {
  const registry = {};
  const META = { '2048': { name: '2048', orient: 'p' }, snake: { name: 'Snake', orient: 'l' }, watersort: { name: 'Water Sort', orient: 'p' }, blockblast: { name: 'Block Blast', orient: 'p' }, bubblepop: { name: 'Bubble Pop', orient: 'p' }, caring: { name: 'Caring Animals', orient: 'p', bgm: true, theme: 'cozy' }, miner: { name: 'Mining Tycoon', orient: 'p', idle: true, bgm: true, theme: 'mine' }, factory: { name: 'Idle Factory', orient: 'p', idle: true } };
  const KEEP = { watersort: 1, caring: 1 };   // game yang simpanannya (level/hewan) tidak dihapus saat selesai
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } } };

  // ---- suara (WebAudio, tanpa berkas) ----
  let ac = null, soundOn = ls.get('am_game_sound') !== '0', nbuf = null;
  const TONES = { move: [220, .04], merge: [440, .09], eat: [620, .07], pour: [330, .08], place: [260, .06], clear: [720, .16], over: [140, .35], win: [880, .25], tap: [300, .03] };
  function AC() {
    try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; }
    return ac;
  }
  function tone(f, d, o) {
    o = o || {}; const a = AC(); if (!a) return;
    const t0 = o.t0 || a.currentTime + (o.at || 0), os = a.createOscillator(), g = a.createGain();
    os.type = o.type || 'sine'; os.frequency.setValueAtTime(f, t0); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t0 + d);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(o.v || 0.06, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    if (o.lp) { const fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = o.lp; os.connect(fl); fl.connect(g); } else os.connect(g);
    g.connect(o.dest || a.destination); os.start(t0); os.stop(t0 + d + 0.03);
  }
  function noise(d, o) {
    o = o || {}; const a = AC(); if (!a) return;
    if (!nbuf) { nbuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const ch = nbuf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1; }
    const t0 = o.t0 || a.currentTime + (o.at || 0), src = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
    src.buffer = nbuf; src.loop = true; fl.type = o.ft || 'bandpass'; fl.frequency.value = o.f || 1500;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(o.v || 0.05, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    src.connect(fl); fl.connect(g); g.connect(o.dest || a.destination); src.start(t0, Math.random() * 0.5); src.stop(t0 + d + 0.03);
  }
  const rnd = (x, y) => x + Math.random() * (y - x);
  // efek khusus Mining Tycoon
  const FX = {
    pick() { noise(0.06, { ft: 'highpass', f: 1800, v: 0.05 }); tone(rnd(150, 210), 0.07, { type: 'square', to: 80, v: 0.022 }); },
    thud() { tone(95, 0.14, { to: 55, v: 0.08 }); noise(0.08, { ft: 'lowpass', f: 500, v: 0.05 }); },
    clunk() { tone(140, 0.12, { type: 'triangle', to: 70, v: 0.08 }); noise(0.05, { f: 900, v: 0.04 }); },
    ding() { tone(1568, 0.38, { v: 0.03 }); tone(2349, 0.26, { v: 0.012 }); },
    ore() { noise(0.26, { f: 3200, v: 0.04 }); for (let i = 0; i < 4; i++) tone(rnd(1800, 2800), 0.05, { at: i * 0.05, v: 0.014 }); },
    pour() { noise(0.9, { f: 2400, v: 0.035 }); for (let i = 0; i < 9; i++) tone(rnd(1500, 3000), 0.04, { at: i * 0.09, v: 0.012 }); },
    coin() { tone(988, 0.08, { type: 'square', v: 0.028 }); tone(1319, 0.22, { type: 'square', v: 0.028, at: 0.07 }); },
    up() { tone(392, 0.09, { type: 'triangle', v: 0.07 }); tone(523, 0.09, { type: 'triangle', v: 0.07, at: 0.08 }); tone(659, 0.18, { type: 'triangle', v: 0.07, at: 0.16 }); },
    hire() { [330, 440, 554, 660].forEach((f, i) => tone(f, i === 3 ? 0.28 : 0.1, { type: 'triangle', v: 0.06, at: i * 0.1 })); },
    unlock() { tone(200, 0.3, { type: 'sawtooth', to: 70, v: 0.04, lp: 700 }); noise(0.4, { ft: 'lowpass', f: 400, v: 0.07 }); tone(1046, 0.3, { v: 0.04, at: 0.28 }); },
    boost() { tone(220, 0.55, { type: 'sawtooth', to: 880, v: 0.035, lp: 1600 }); tone(1320, 0.2, { v: 0.03, at: 0.5 }); },
    munch() { for (let i = 0; i < 3; i++) { noise(0.05, { at: i * 0.11, ft: 'bandpass', f: 1800 + i * 300, v: 0.06 }); tone(rnd(180, 240), 0.05, { at: i * 0.11, type: 'square', v: 0.014, to: 110 }); } },
    boing() { tone(220, 0.22, { type: 'triangle', to: 620, v: 0.07 }); tone(620, 0.16, { type: 'triangle', to: 300, v: 0.05, at: 0.2 }); },
    splash() { noise(0.55, { f: 1800, v: 0.05 }); for (let i = 0; i < 5; i++) tone(rnd(700, 1500), 0.07, { at: 0.05 + i * 0.08, v: 0.03, to: rnd(1600, 2400) }); },
    lull() { [523, 440, 392].forEach((f, i) => tone(f, 0.5, { type: 'triangle', v: 0.045, at: i * 0.22, lp: 1500 })); },
    happy() { [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.14, { type: 'triangle', v: 0.05, at: i * 0.06 })); },
    golden() { [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.3, { v: 0.04, at: i * 0.07 })); noise(0.3, { ft: 'highpass', f: 6000, v: 0.02 }); },
    sad() { tone(420, 0.4, { type: 'sine', to: 170, v: 0.07 }); },
    combo() { tone(784, 0.07, { type: 'square', v: 0.02 }); tone(1175, 0.12, { type: 'square', v: 0.02, at: 0.06 }); },
    cash() { for (let i = 0; i < 4; i++) { tone(988 + i * 120, 0.08, { type: 'square', v: 0.026, at: i * 0.07 }); tone(1319 + i * 160, 0.16, { type: 'square', v: 0.026, at: i * 0.07 + 0.05 }); } },
  };
  function sfx(n) {
    if (!soundOn) return;
    try {
      if (FX[n]) { FX[n](); return; }
      const a = AC(); const t = TONES[n]; if (!a || !t) return;
      const o = a.createOscillator(), g = a.createGain();
      o.type = n === 'over' ? 'sawtooth' : 'sine'; o.frequency.value = t[0];
      g.gain.setValueAtTime(0.06, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + t[1]);
      o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + t[1]);
    } catch (e) { /* abaikan */ }
  }
  // dengung motor lift (terus-menerus selama lift bergerak)
  let hum = null;
  function humSet(on, rate) {
    try {
      if (!on || !soundOn) { if (hum && ac) hum.g.gain.setTargetAtTime(0, ac.currentTime, 0.08); return; }
      const a = AC(); if (!a) return;
      if (!hum) {
        const o1 = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(), lp = a.createBiquadFilter();
        o1.type = 'sawtooth'; o2.type = 'square'; lp.type = 'lowpass'; lp.frequency.value = 320; g.gain.value = 0;
        o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(a.destination); o1.start(); o2.start(); hum = { o1, o2, g };
      }
      hum.o1.frequency.setTargetAtTime(92 * rate, a.currentTime, 0.1); hum.o2.frequency.setTargetAtTime(46 * rate, a.currentTime, 0.1);
      hum.g.gain.setTargetAtTime(0.022, a.currentTime, 0.12);
    } catch (e) { /* abaikan */ }
  }

  // ---- backsound khusus game (dibuat lewat WebAudio, tanpa berkas): Am - F - C - G ----
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const PROG = [[45, 0], [41, 1], [48, 1], [43, 1]];   // [nada dasar, 0=minor / 1=mayor]
  const bgm = { timer: null, out: null, step: 0, next: 0 };
  // tema "cozy" (Caring Animals): C - Am - F - G, kotak musik + pad lembut
  const PROG2 = [[48, 1], [45, 0], [41, 1], [43, 1]];
  function bgmCozy(a, st, t0) {
    const bar = Math.floor(st / 16) % 4, s16 = st % 16, big = Math.floor(st / 64) % 2, root = PROG2[bar][0], tri = PROG2[bar][1] ? [0, 4, 7] : [0, 3, 7], d = bgm.out;
    if (s16 === 0) tri.forEach((x) => tone(mtof(root + 12 + x), 1.5, { t0, type: 'triangle', v: 0.016, lp: 1800, dest: d }));
    if (s16 === 0 || s16 === 10) tone(mtof(root), 0.55, { t0, v: 0.06, dest: d });
    if (s16 % 2 === 0) { const f = mtof(root + 36 + tri[[0, 1, 2, 1, 2, 1, 0, 1][(s16 / 2) % 8]]); tone(f, 0.4, { t0, v: 0.026, dest: d }); tone(f * 2, 0.18, { t0, v: 0.008, dest: d }); }
    const lead = big ? { 0: 2, 3: 1, 6: 0, 8: 1, 12: 2, 14: 1 } : { 0: 2, 8: 1 };
    if (lead[s16] != null) tone(mtof(root + 48 + tri[lead[s16]]), 0.5, { t0, v: 0.02, dest: d });
    if (s16 === 4 || s16 === 12) noise(0.1, { t0, ft: 'highpass', f: 5000, v: 0.008, dest: d });
  }
  function bgmStep(a, st, t0) {
    if (bgm.theme === 'cozy') return bgmCozy(a, st, t0);
    const bar = Math.floor(st / 16) % 4, s16 = st % 16, big = Math.floor(st / 64) % 2, root = PROG[bar][0], tri = PROG[bar][1] ? [0, 4, 7] : [0, 3, 7], d = bgm.out;
    if (s16 % 8 === 0) { tone(mtof(root), 0.34, { t0, type: 'triangle', v: 0.07, dest: d }); }
    if (s16 === 6 || s16 === 14) tone(mtof(root + 12), 0.2, { t0, type: 'triangle', v: 0.04, dest: d });
    if (s16 === 0 || s16 === 8) { tone(120, 0.12, { t0, to: 45, v: 0.09, dest: d }); }
    if (s16 === 4 || s16 === 12) noise(0.12, { t0, ft: 'bandpass', f: 1400, v: 0.035, dest: d });
    if (s16 % 2 === 0) noise(0.03, { t0, ft: 'highpass', f: 6500, v: s16 % 4 === 2 ? 0.02 : 0.012, dest: d });
    if (s16 === 6 || s16 === 14) tone(1180, 0.04, { t0, type: 'square', v: 0.012, dest: d });   // ketukan beliung
    const arp = [0, 1, 2, 1, 2, 1, 0, 1][s16 % 8]; tone(mtof(root + 24 + tri[arp]), 0.12, { t0, type: 'triangle', v: 0.028, dest: d });
    const lead = big ? { 0: 2, 3: 1, 6: 2, 8: 0, 10: 1, 12: 2, 14: 1 } : { 0: 2, 6: 1, 12: 0 };
    if (lead[s16] != null) tone(mtof(root + 36 + tri[lead[s16]]), 0.22, { t0, type: 'square', v: 0.016, lp: 2400, dest: d });
  }
  function bgmStart(theme) {
    const a = AC(); if (!a || bgm.timer) return;
    bgm.theme = theme || 'mine';
    bgm.out = a.createGain(); bgm.out.gain.value = 0.0001; bgm.out.gain.setTargetAtTime(0.9, a.currentTime, 0.5); bgm.out.connect(a.destination);
    bgm.step = 0; bgm.next = a.currentTime + 0.1;
    const SD = 60 / (bgm.theme === 'cozy' ? 88 : 104) / 4;
    bgm.timer = setInterval(() => { try { while (bgm.next < a.currentTime + 0.3) { bgmStep(a, bgm.step++, bgm.next); bgm.next += SD; } } catch (e) { /* abaikan */ } }, 60);
  }
  function bgmStop() {
    if (!bgm.timer) return; clearInterval(bgm.timer); bgm.timer = null;
    const o = bgm.out; bgm.out = null; if (o && ac) { o.gain.setTargetAtTime(0, ac.currentTime, 0.12); setTimeout(() => { try { o.disconnect(); } catch (e) { /* abaikan */ } }, 900); }
  }
  document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) { humSet(false); ac.suspend().catch(() => {}); } else ac.resume().catch(() => {}); });
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { if (ac && ac.state === 'suspended' && !document.hidden) ac.resume().catch(() => {}); }, { passive: true }));

  // tombol mode backsound: game (musik buatan sendiri, sesuai tema) -> lagu (pemutar situs) -> mati
  function setupBgm(meta, $, toast) {
      // mode backsound: game (musik buatan sendiri) -> lagu (pemutar situs) -> mati
      const MODES = ['game', 'song', 'off'], ICON = { game: 'gamepad', song: 'note', off: 'ban' }, NAME = { game: 'Backsound game', song: 'Backsound lagu', off: 'Backsound mati' };
      const prevPref = ls.get('bgm_pref'); let mode = MODES.indexOf(ls.get('am_game_bgm')) >= 0 ? ls.get('am_game_bgm') : 'game', songTouched = false;
      const bb = $('#gk-bgm'); bb.hidden = false;
      const paint = () => { bb.innerHTML = GI.svg(ICON[mode]); bb.title = NAME[mode]; };
      const songStop = () => { try { if (window.Backsound && window.Backsound.isEnabled()) window.Backsound.toggle(); } catch (e) { /* abaikan */ } };
      const songStart = async (say) => {
        if (!window.Backsound) await new Promise((ok) => { const sc = document.createElement('script'); sc.src = '/assets/js/backsound.js?v=10'; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
        const B = window.Backsound; if (mode !== 'song') { songStop(); return; }
        if (!B) { toast('Lagu gagal dimuat'); return; }
        songTouched = true; try { if (B.hideFloating) B.hideFloating(true); if (!B.isEnabled()) B.toggle(); } catch (e) { /* abaikan */ }
        if (say) setTimeout(() => { try { const tt = B.getState().track.title; toast(tt ? 'Lagu: ' + tt : NAME.song); } catch (e) { /* abaikan */ } }, 700);
      };
      const apply = (say) => {
        paint(); ls.set('am_game_bgm', mode);
        if (mode === 'game') { songStop(); bgmStart(meta.theme); } else if (mode === 'song') { bgmStop(); songStart(say); } else { bgmStop(); songStop(); }
        if (say && mode !== 'song') toast(NAME[mode]);
      };
      bb.onclick = () => { mode = MODES[(MODES.indexOf(mode) + 1) % 3]; AC(); apply(true); };
      window.addEventListener('pagehide', () => { if (songTouched) ls.set('bgm_pref', prevPref == null ? '' : prevPref); });
      apply(false);
  }

  async function boot(id, uid) {
    const root = $('#gk'), meta = META[id];
    if (!meta) { root.innerHTML = '<div class="gk-msg">Game tidak ditemukan</div><a class="gk-btn" href="/games">Kembali</a>'; return; }
    document.title = meta.name + ' - AM Premium Generator';
    root.innerHTML = `
      <div class="gk-top">
        <button class="gk-ic" id="gk-exit" aria-label="Keluar">&#x2039;</button>
        <div class="gk-title">${esc(meta.name)}</div>
        <div class="gk-hud"><div><span id="gk-lbl">Skor</span><b id="gk-score">0</b></div><div><span>Terbaik</span><b id="gk-best">0</b></div></div>
        <button class="gk-ic" id="gk-bgm" aria-label="Backsound" hidden></button>
        <button class="gk-ic" id="gk-snd" aria-label="Suara"></button>
        <button class="gk-ic" id="gk-fs" aria-label="Layar penuh">${GI.svg('expand')}</button>
        <button class="gk-ic" id="gk-pause" aria-label="Jeda">${GI.svg('pause')}</button>
      </div>
      <div class="gk-stage" id="gk-stage"></div>
      <div class="gk-toast" id="gk-toast"></div>
      <div class="gk-ov" id="gk-pov" hidden><div class="gk-card"><h2>Jeda</h2>
        <button class="gk-btn" id="gk-resume">Lanjut</button><button class="gk-btn alt" id="gk-restart">Mulai Ulang</button><button class="gk-btn alt" id="gk-leave">Keluar</button></div></div>
      <div class="gk-ov" id="gk-oov" hidden></div>
      <div class="gk-ov" id="gk-rot" hidden><div class="gk-card"><div class="gk-rot-ic">${GI.svg('phone')}</div><h2>Putar perangkat ke ${meta.orient === 'l' ? 'mendatar' : 'tegak'}</h2>
        <button class="gk-btn alt" id="gk-stay">Tetap main</button></div></div>`;
    const stage = $('#gk-stage');
    let wsLevel = 0, paused = false, over = false, inst = null, sid = null, stay = false, best = 0, saved = null, eq = {};
    const saveKey = 'am_gs_' + uid + '_' + id;

    const api = (m, u, b) => AMApp.apiCall(m, u, b);
    const snd = () => { $('#gk-snd').innerHTML = GI.svg(soundOn ? 'spkon' : 'spkoff'); };
    snd();
    const toast = (t) => { const e = $('#gk-toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1100); };
    const setScore = (n, label) => { $('#gk-score').textContent = Number(n).toLocaleString('id-ID'); if (label) $('#gk-lbl').textContent = label; };

    if (meta.idle) {   // game idle: tanpa sesi/skor, server yang menghitung produksi
      $('#gk-pause').hidden = true; $('#gk-fs').hidden = true; $('.gk-hud').hidden = true;
      $('#gk-exit').onclick = () => { location.href = '/games'; };
      $('#gk-snd').onclick = () => { soundOn = !soundOn; ls.set('am_game_sound', soundOn ? '1' : '0'); snd(); if (!soundOn) humSet(false); sfx('tap'); };
      if (meta.bgm) setupBgm(meta, $, toast);
      if (!window.MineArt) await new Promise((ok) => { const sc = document.createElement('script'); sc.src = '/assets/js/games/mine-art.js?v=1'; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
      if (!registry[id]) await new Promise((ok) => { const sc = document.createElement('script'); sc.src = id === 'miner' ? '/assets/js/games/g-mine.js?v=1' : '/assets/js/games/g-idle.js?v=1'; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
      if (!registry[id]) { stage.innerHTML = '<div class="gk-msg">Gagal memuat game</div>'; return; }
      const board = async () => {
        const old = stage.querySelector('.gk-lb'); if (old) old.remove();
        const ov = document.createElement('div'); ov.className = 'gk-ov gk-lb';
        const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const nf = (n) => (n >= 1e15 ? n.toExponential(2) : Math.floor(n).toLocaleString('id-ID'));
        ov.innerHTML = '<div class="gk-lbx"><div class="gk-lbh"><b>Peringkat</b><button data-x>Tutup</button></div><div class="gk-lbl">Memuat...</div></div>';
        stage.appendChild(ov);
        ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-x]')) ov.remove(); });
        const box = ov.querySelector('.gk-lbl');
        try {
          const r = (await api('GET', '/api/games/board?cat=' + id)).data;
          box.innerHTML = (r.rows.length ? r.rows.map((x) => '<div class="gk-lbr' + (x.me ? ' me' : '') + '"><i>' + x.rank + '</i><span>' + esc(x.name) + '</span><b>' + nf(x.score) + '</b></div>').join('') : '<div class="gk-lbe">Belum ada pemain</div>') +
            (r.me && r.me.rank > 20 ? '<div class="gk-lbr me"><i>' + r.me.rank + '</i><span>Kamu</span><b>' + nf(r.me.score) + '</b></div>' : '');
        } catch (e) { box.innerHTML = '<div class="gk-lbe">Gagal memuat</div>'; }
      };
      registry[id].create({ stage, api, toast, sfx, id, board, hum: humSet });
      return;
    }
    try { const r = await api('GET', '/api/games/cosmetics'); eq = (r.data && r.data.eq) || {}; } catch (e) { /* skin bawaan */ }
    try { const r = await api('GET', '/api/games/overview'); const gm = (r.data.games || []).find((x) => x.id === id); best = gm ? gm.best : 0; if (gm && !gm.enabled) { root.innerHTML = '<div class="gk-msg">Game sedang dinonaktifkan</div><a class="gk-btn" href="/games">Kembali</a>'; return; } } catch (e) { /* lanjut */ }
    $('#gk-best').textContent = Number(best).toLocaleString('id-ID');
    try { const r = await api('GET', '/api/games/save?g=' + id); if (r.data && r.data.save) saved = JSON.parse(r.data.save); } catch (e) { /* tanpa simpanan */ }
    if (id === 'watersort' && saved && saved.level) wsLevel = saved.level;
    if (!saved) { try { const l = ls.get(saveKey); if (l) saved = JSON.parse(l); } catch (e) { /* abaikan */ } }

    function persist(obj) { const s = JSON.stringify(obj); ls.set(saveKey, s); api('PUT', '/api/games/save', { game: id, data: s }).catch(() => {}); }
    function saveNow() {
      if (!inst || over) return;
      const snap = inst.snapshot && inst.snapshot();
      if (snap) persist(snap);
    }
    async function newSession() {
      sid = null;
      try { const r = await api('POST', '/api/games/start', { game: id }); sid = r.data.sid; } catch (e) { if (e && /nonaktif/i.test(e.message || '')) toast('Game dinonaktifkan'); }
    }
    const ctx = {
      stage, get eq() { return eq; }, get saved() { return saved; }, paused: () => paused, sfx, toast, setScore, persist,
      over: (res) => finish(res),
    };
    async function mount(useSaved) {
      if (inst) { inst.destroy(); inst = null; }
      if (!useSaved) saved = (id === 'watersort' && wsLevel) ? { level: wsLevel } : (id === 'caring' ? saved : null);
      over = false; paused = false; $('#gk-oov').hidden = true; $('#gk-pov').hidden = true;
      await newSession();
      inst = registry[id].create(ctx);
    }
    async function finish(res) {
      if (over) return; over = true;
      if (!KEEP[id]) ls.set(saveKey, '');
      if (!KEEP[id]) api('DELETE', '/api/games/save?g=' + id).catch(() => {});
      const ov = $('#gk-oov'); ov.hidden = false;
      ov.innerHTML = '<div class="gk-card"><h2>' + (res.won ? 'Menang!' : 'Selesai') + '</h2><div class="gk-sc">' + Number(res.score).toLocaleString('id-ID') + '</div><div class="gk-sub" id="gk-res">Menyimpan skor...</div></div>';
      sfx(res.won ? 'win' : 'over');
      let r = null;
      if (sid) { try { r = (await api('POST', '/api/games/submit', { sid, score: res.score, won: !!res.won })).data; } catch (e) { r = { error: e.message }; } }
      const lines = [];
      if (r && !r.error) {
        if (r.newBest) lines.push('<div class="gk-chip best">Rekor baru!</div>');
        if (r.xp) lines.push('<div class="gk-chip">+' + r.xp + ' XP</div>');
        if (r.coins) lines.push('<div class="gk-chip coin">+' + r.coins + ' Coins</div>');
        if (r.leveled) lines.push('<div class="gk-chip lvl">Naik ke Level ' + r.level + '</div>');
        (r.achievements || []).forEach((a) => lines.push('<div class="gk-chip ach">' + esc(a.name) + (a.coins ? ' +' + a.coins : '') + '</div>'));
        if (r.best != null) { best = Math.max(best, r.best); $('#gk-best').textContent = Number(best).toLocaleString('id-ID'); }
      } else if (r && r.error) lines.push('<div class="gk-chip err">' + esc(r.error) + '</div>');
      $('#gk-res').innerHTML = (lines.join('') || '') + '<div class="gk-row"><button class="gk-btn" id="gk-again">' + (id === 'watersort' && res.won ? 'Level berikutnya' : 'Main Lagi') + '</button><button class="gk-btn alt" id="gk-out">Keluar</button></div>';
      $('#gk-again').onclick = () => { if (id === 'watersort') saved = { level: wsLevel || 1 }; mount(id === 'watersort'); };
      $('#gk-out').onclick = leave;
    }
    // Water Sort melaporkan levelnya lewat persist(); dipakai untuk "Level berikutnya"
    const _persist = ctx.persist; ctx.persist = (o) => { if (o && o.level) wsLevel = o.level; _persist(o); };

    function leave() { saveNow(); location.href = '/games'; }
    function setPause(p) { if (over) return; paused = p; $('#gk-pov').hidden = !p; if (p) saveNow(); }
    $('#gk-exit').onclick = () => { if (over) leave(); else setPause(true); };
    $('#gk-pause').onclick = () => setPause(!paused);
    $('#gk-resume').onclick = () => setPause(false);
    $('#gk-restart').onclick = () => { if (!KEEP[id]) { ls.set(saveKey, ''); api('DELETE', '/api/games/save?g=' + id).catch(() => {}); } mount(false); };
    $('#gk-leave').onclick = leave;
    $('#gk-snd').onclick = () => { soundOn = !soundOn; ls.set('am_game_sound', soundOn ? '1' : '0'); snd(); sfx('tap'); };
    if (meta.bgm) { $('#gk-fs').hidden = true; setupBgm(meta, $, toast); }
    $('#gk-fs').onclick = async () => {
      try {
        const d = document;
        if (!d.fullscreenElement) { await d.documentElement.requestFullscreen(); try { await screen.orientation.lock(meta.orient === 'l' ? 'landscape' : 'portrait'); } catch (e) { /* tidak didukung */ } }
        else await d.exitFullscreen();
      } catch (e) { toast('Layar penuh tidak didukung'); }
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
    window.addEventListener('pagehide', saveNow);
    function checkRot() {
      const land = window.innerWidth > window.innerHeight;
      $('#gk-rot').hidden = stay || (meta.orient === 'l') === land;
      if (!$('#gk-rot').hidden && inst) paused = true; else if ($('#gk-pov').hidden && !over) paused = false;
    }
    $('#gk-stay').onclick = () => { stay = true; checkRot(); };
    window.addEventListener('resize', checkRot);

    if (id === 'caring' && !window.CaringArt) await new Promise((ok) => { const sc = document.createElement('script'); sc.src = '/assets/js/games/caring-art.js?v=1'; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
    if (!registry[id]) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/assets/js/games/g-' + id + '.js?v=1'; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
    if (!registry[id]) { stage.innerHTML = '<div class="gk-msg">Gagal memuat game</div>'; return; }
    await mount(true);
    checkRot();
  }

  window.GameKit = { register(id, g) { registry[id] = g; }, boot, META };
})();
