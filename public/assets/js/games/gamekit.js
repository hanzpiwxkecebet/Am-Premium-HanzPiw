// Runtime bersama semua game: sesi ke server, HUD, jeda/ulang/keluar, layar selesai, suara, orientasi, layar penuh.
(function () {
  const registry = {};
  const META = { '2048': { name: '2048', orient: 'p' }, snake: { name: 'Snake', orient: 'l' }, watersort: { name: 'Water Sort', orient: 'p' }, blockblast: { name: 'Block Blast', orient: 'p' }, bubblepop: { name: 'Bubble Pop', orient: 'p' }, caring: { name: 'Caring Animals', orient: 'p' }, miner: { name: 'Mining Tycoon', orient: 'p', idle: true }, factory: { name: 'Idle Factory', orient: 'p', idle: true } };
  const KEEP = { watersort: 1, caring: 1 };   // game yang simpanannya (level/hewan) tidak dihapus saat selesai
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } } };

  // ---- suara (WebAudio, tanpa berkas) ----
  let ac = null, soundOn = ls.get('am_game_sound') !== '0';
  const TONES = { move: [220, .04], merge: [440, .09], eat: [620, .07], pour: [330, .08], place: [260, .06], clear: [720, .16], over: [140, .35], win: [880, .25], tap: [300, .03] };
  function sfx(n) {
    if (!soundOn) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const t = TONES[n]; if (!t) return;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = n === 'over' ? 'sawtooth' : 'sine'; o.frequency.value = t[0];
      g.gain.setValueAtTime(0.06, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t[1]);
      o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + t[1]);
    } catch (e) { /* abaikan */ }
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
        <button class="gk-ic" id="gk-snd" aria-label="Suara"></button>
        <button class="gk-ic" id="gk-fs" aria-label="Layar penuh">&#x26F6;</button>
        <button class="gk-ic" id="gk-pause" aria-label="Jeda">&#x23F8;</button>
      </div>
      <div class="gk-stage" id="gk-stage"></div>
      <div class="gk-toast" id="gk-toast"></div>
      <div class="gk-ov" id="gk-pov" hidden><div class="gk-card"><h2>Jeda</h2>
        <button class="gk-btn" id="gk-resume">Lanjut</button><button class="gk-btn alt" id="gk-restart">Mulai Ulang</button><button class="gk-btn alt" id="gk-leave">Keluar</button></div></div>
      <div class="gk-ov" id="gk-oov" hidden></div>
      <div class="gk-ov" id="gk-rot" hidden><div class="gk-card"><div class="gk-rot-ic">&#x1F4F1;</div><h2>Putar perangkat ke ${meta.orient === 'l' ? 'mendatar' : 'tegak'}</h2>
        <button class="gk-btn alt" id="gk-stay">Tetap main</button></div></div>`;
    const stage = $('#gk-stage');
    let wsLevel = 0, paused = false, over = false, inst = null, sid = null, stay = false, best = 0, saved = null, eq = {};
    const saveKey = 'am_gs_' + uid + '_' + id;

    const api = (m, u, b) => AMApp.apiCall(m, u, b);
    const snd = () => { $('#gk-snd').textContent = soundOn ? '\u{1F50A}' : '\u{1F507}'; };
    snd();
    const toast = (t) => { const e = $('#gk-toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1100); };
    const setScore = (n, label) => { $('#gk-score').textContent = Number(n).toLocaleString('id-ID'); if (label) $('#gk-lbl').textContent = label; };

    if (meta.idle) {   // game idle: tanpa sesi/skor, server yang menghitung produksi
      $('#gk-pause').hidden = true; $('#gk-fs').hidden = true; $('.gk-hud').hidden = true;
      $('#gk-exit').onclick = () => { location.href = '/games'; };
      $('#gk-snd').onclick = () => { soundOn = !soundOn; ls.set('am_game_sound', soundOn ? '1' : '0'); snd(); sfx('tap'); };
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
      registry[id].create({ stage, api, toast, sfx, id, board });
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

    if (!registry[id]) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/assets/js/games/g-' + id + '.js?v=1'; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
    if (!registry[id]) { stage.innerHTML = '<div class="gk-msg">Gagal memuat game</div>'; return; }
    await mount(true);
    checkRot();
  }

  window.GameKit = { register(id, g) { registry[id] = g; }, boot, META };
})();
