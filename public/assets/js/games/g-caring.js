// Caring Animals — rawat hewan: penuhi kebutuhan yang muncul sebelum waktu habis. Ikatan (bond), nama, warna, dan koleksi hewan tersimpan.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GCaring = api; if (root.GameKit) root.GameKit.register('caring', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const NEEDS = ['eat', 'play', 'wash', 'sleep'];
  const ANIMALS = { cat: 'Kucing', dog: 'Anjing', rabbit: 'Kelinci', duck: 'Bebek', hamster: 'Hamster' };
  const UNLOCK = { cat: 0, dog: 0, rabbit: 0, duck: 300, hamster: 1200 };       // ikatan minimal untuk membuka hewan
  const COLOR_UNLOCK = [0, 150, 600];                                          // ikatan minimal untuk membuka warna
  const LABEL = { eat: 'Makan', play: 'Main', wash: 'Mandi', sleep: 'Tidur' };
  const STAGES = [[0, 'Anak'], [300, 'Remaja'], [1200, 'Dewasa'], [4000, 'Sahabat']];
  const GOLD_EVERY = 8;
  const stageIdx = (bond) => { let i = 0; STAGES.forEach((s, n) => { if (bond >= s[0]) i = n; }); return i; };
  const stageOf = (bond) => STAGES[stageIdx(bond)][1];
  const progress = (bond) => { const i = stageIdx(bond), nx = STAGES[i + 1]; return { idx: i, name: STAGES[i][1], next: nx ? nx[0] : null, frac: nx ? (bond - STAGES[i][0]) / (nx[0] - STAGES[i][0]) : 1 }; };
  const unlocked = (animal, bond) => ANIMALS[animal] != null && bond >= UNLOCK[animal];
  const colorUnlocked = (c, bond) => c >= 0 && c < COLOR_UNLOCK.length && bond >= COLOR_UNLOCK[c];
  const cleanName = (s, animal) => { const t = String(s == null ? '' : s).replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().substring(0, 12); return t || ANIMALS[animal] || 'Hewan'; };
  const timeLimit = (score) => Math.max(1400, 4200 - score * 12);   // ms
  const nextNeed = (rnd, prev) => { let n; do { n = NEEDS[Math.floor(rnd() * NEEDS.length)]; } while (n === prev && rnd() < 0.7); return n; };
  // Hasil satu aksi: 'ok' bila cocok, 'miss' bila salah/terlambat
  const resolve = (need, action) => (need === action ? 'ok' : 'miss');
  const isGolden = (count) => count > 0 && count % GOLD_EVERY === 0;       // permintaan emas: nilai 3x, waktu lebih singkat
  const points = (streak, golden) => (10 + Math.min(10, Math.floor(streak / 5) * 2)) * (golden ? 3 : 1);

  const SVG = {
    eat: '<svg viewBox="-20 -14 40 28" width="38" height="26"><ellipse cx="-2" cy="0" rx="13" ry="8" fill="#5db7e8"/><path d="M9 0 18 -8 18 8z" fill="#5db7e8"/><circle cx="-8" cy="-2" r="2.6" fill="#fff"/><circle cx="-8" cy="-2" r="1.2" fill="#1b2a3a"/></svg>',
    play: '<svg viewBox="-16 -16 32 32" width="32" height="32"><circle r="13" fill="#ff6b6b"/><path d="M-13 0A11 11 0 0 0-3.2 8.7M13 0A11 11 0 0 1 3.2-8.7" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/><ellipse cx="-4" cy="-5" rx="3.4" ry="2.2" fill="rgba(255,255,255,.55)"/></svg>',
    wash: '<svg viewBox="-16 -18 32 32" width="32" height="32"><rect x="-11" y="-2" width="22" height="13" rx="4" fill="#7ee0c3"/><circle cx="-6" cy="-9" r="5" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="5" cy="-12" r="4" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="10" cy="-5" r="3" fill="none" stroke="#fff" stroke-width="1.6"/></svg>',
    sleep: '<svg viewBox="-16 -16 32 32" width="32" height="32"><path d="M2 -12A12 12 0 1 0 12 7 9.5 9.5 0 0 1 2 -12z" fill="#ffd86b"/><path d="M8 -12H15L8 -5H15" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const LOCK = '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
  const SWATCH = { cat: ['#f0a458', '#8f9cab', '#3d3a4b'], dog: ['#c99663', '#f0e6d6', '#5b4a43'], rabbit: ['#f4eee6', '#b9a28b', '#9aa5b8'], duck: ['#ffd84a', '#ffffff', '#7cc6e6'], hamster: ['#e7b27a', '#d8d1c8', '#a9744a'] };

  const game = {
    create(ctx) {
      const el = document.createElement('div'); el.className = 'gca';
      const sv = ctx.saved || {};
      let bond = Math.max(0, Number(sv.bond) || 0);
      let animal = unlocked(sv.animal, bond) ? sv.animal : 'cat';
      let color = Number.isInteger(sv.color) && colorUnlocked(sv.color, bond) ? sv.color : 0;
      let pname = cleanName(sv.name, animal);
      el.innerHTML = '<div class="gca-top"><div class="gca-who"><b class="gca-name"></b><span class="gca-st"></span></div><div class="gca-hearts"></div></div>' +
        '<div class="gca-bar"><i></i></div><div class="gca-cvw"><canvas class="gca-cv"></canvas></div>' +
        '<div class="gca-set"><div class="gca-pick"></div><div class="gca-cols"></div><input class="gca-nm" maxlength="12" aria-label="Nama"></div>' +
        '<div class="gca-acts"></div>';
      ctx.stage.appendChild(el);
      const $ = (s) => el.querySelector(s), cv = $('.gca-cv'), g = cv.getContext('2d');
      $('.gca-acts').innerHTML = NEEDS.map((n) => '<button data-n="' + n + '">' + SVG[n] + '<em>' + LABEL[n] + '</em></button>').join('');
      let score, hearts, streak, need, remain, lim, over, timer = 0, started, lastNeed, count, golden, needT0 = 0, pose = 'idle', poseT0 = 0, poseUntil = 0, lastTs = 0, lastDraw = 0;
      const rnd = Math.random;
      const now = () => performance.now() / 1000;
      function setPose(p, dur) { pose = p; poseT0 = now(); poseUntil = poseT0 + dur; }

      function paintSet() {
        const open = !started && !over;
        $('.gca-set').style.display = open ? '' : 'none';
        $('.gca-pick').innerHTML = Object.keys(ANIMALS).map((k) => '<button data-a="' + k + '" class="' + (k === animal ? 'on' : '') + (unlocked(k, bond) ? '' : ' lk') + '" aria-label="' + ANIMALS[k] + '"><i style="background:' + SWATCH[k][0] + '"></i><span>' + (unlocked(k, bond) ? ANIMALS[k] : LOCK + UNLOCK[k]) + '</span></button>').join('');
        $('.gca-cols').innerHTML = SWATCH[animal].map((c, i) => '<button data-c="' + i + '" class="' + (i === color ? 'on' : '') + (colorUnlocked(i, bond) ? '' : ' lk') + '" style="background:' + c + '" aria-label="Warna ' + (i + 1) + '">' + (colorUnlocked(i, bond) ? '' : LOCK) + '</button>').join('');
        const nm = $('.gca-nm'); if (document.activeElement !== nm) nm.value = pname;
      }
      function paint() {
        const p = progress(bond);
        $('.gca-name').textContent = pname;
        $('.gca-st').textContent = p.name + ' \u00b7 Ikatan ' + bond + (p.next ? '/' + p.next : '');
        $('.gca-bar i').style.width = Math.round(p.frac * 100) + '%';
        $('.gca-hearts').innerHTML = '<u>' + GI.svg('heart') + '</u>'.repeat(Math.max(0, hearts)) + '<u class="off">' + GI.svg('heart') + '</u>'.repeat(Math.max(0, 3 - hearts));
        paintSet();
      }
      function newNeed() {
        count++; golden = isGolden(count);
        need = nextNeed(rnd, lastNeed); lastNeed = need;
        lim = timeLimit(score) * (golden ? 0.8 : 1); remain = lim; needT0 = now();
      }
      function end() { over = true; bond += score; ctx.persist({ animal, bond, color, name: pname }); ctx.over({ score, won: score >= 120 }); const nu = Object.keys(UNLOCK).filter((k) => UNLOCK[k] > bond - score && UNLOCK[k] <= bond); if (nu.length) setTimeout(() => ctx.toast('Terbuka: ' + ANIMALS[nu[0]]), 700); }
      function miss() {
        hearts--; streak = 0; ctx.sfx('sad'); setPose('miss', 0.8); paint();
        if (hearts <= 0) { end(); return; }
        newNeed();
      }
      function act(a) {
        if (over || ctx.paused()) return;
        if (!started) { started = true; paintSet(); }
        if (resolve(need, a) === 'ok') {
          const gold = golden;
          streak++; score += points(streak, gold); ctx.setScore(score);
          ctx.sfx({ eat: 'munch', play: 'boing', wash: 'splash', sleep: 'lull' }[a]);
          setTimeout(() => ctx.sfx(gold ? 'golden' : 'happy'), 260);
          if (streak % 5 === 0) setTimeout(() => ctx.sfx('combo'), 520);
          setPose(a, a === 'sleep' ? 1 : 0.85);
          newNeed();
        } else miss();
      }
      function loop(ts) {
        timer = requestAnimationFrame(loop);
        const dt = lastTs ? Math.min(100, ts - lastTs) : 16; lastTs = ts;
        if (!over && started && !ctx.paused()) { remain -= dt; if (remain <= 0) miss(); }
        const lite = document.documentElement.classList.contains('lite') || document.documentElement.classList.contains('datasaver');
        if (document.hidden || ts - lastDraw < (lite ? 120 : 33)) return;
        lastDraw = ts; render();
      }
      function render() {
        const wr = cv.parentNode; if (!wr.clientWidth || !window.CaringArt) return;
        const A = window.CaringArt, cw = Math.floor(Math.min(wr.clientWidth, wr.clientHeight * A.W / A.H)); if (cw < 40) return;
        cv.style.width = cw + 'px'; cv.style.height = Math.round(cw * A.H / A.W) + 'px';
        const dpr = Math.min(2, window.devicePixelRatio || 1), pw = Math.round(cw * dpr), ph = Math.round(cw * A.H / A.W * dpr);
        if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
        g.setTransform(pw / A.W, 0, 0, pw / A.W, 0, 0); g.clearRect(0, 0, A.W, A.H);
        const t = now(); let ps = pose, k = t - poseT0; if (t > poseUntil && ps !== 'idle') { ps = 'idle'; k = 0; }
        const frac = lim ? Math.max(0, remain / lim) : 1;
        try {
          A.draw(g, t, { animal, color, stage: stageIdx(bond), pose: ps, k, need: over ? null : need, needAge: t - needT0, frac, golden, hour: new Date().getHours(), mood: hearts === 1 && !over ? 'sad' : '', urgency: started ? 1 - frac : 0, streak });
        } catch (e) { /* abaikan */ }
      }
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.n) act(b.dataset.n);
        else if (!started) {
          if (b.dataset.a) { if (!unlocked(b.dataset.a, bond)) { ctx.toast('Butuh Ikatan ' + UNLOCK[b.dataset.a]); return; } const old = pname === cleanName('', animal); animal = b.dataset.a; if (old) pname = cleanName('', animal); color = 0; ctx.persist({ animal, bond, color, name: pname }); paint(); ctx.sfx('tap'); }
          else if (b.dataset.c != null) { const c = Number(b.dataset.c); if (!colorUnlocked(c, bond)) { ctx.toast('Butuh Ikatan ' + COLOR_UNLOCK[c]); return; } color = c; ctx.persist({ animal, bond, color, name: pname }); paint(); ctx.sfx('tap'); }
        }
      });
      $('.gca-nm').addEventListener('change', (e) => { pname = cleanName(e.target.value, animal); e.target.value = pname; ctx.persist({ animal, bond, color, name: pname }); paint(); });
      function init() { score = 0; hearts = 3; streak = 0; over = false; started = false; lastNeed = null; count = 0; ctx.setScore(0); pose = 'idle'; poseUntil = 0; newNeed(); remain = lim; paint(); }
      init(); timer = requestAnimationFrame(loop);
      return {
        restart() { init(); }, snapshot() { return null; },
        destroy() { cancelAnimationFrame(timer); el.remove(); },
      };
    },
  };
  return { NEEDS, ANIMALS, UNLOCK, COLOR_UNLOCK, STAGES, GOLD_EVERY, stageOf, stageIdx, progress, unlocked, colorUnlocked, cleanName, timeLimit, nextNeed, resolve, isGolden, points, game };
});
