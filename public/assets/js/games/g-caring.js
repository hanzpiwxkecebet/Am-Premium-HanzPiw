// Caring Animals — rawat hewan: penuhi kebutuhan yang muncul sebelum waktu habis. Ikatan (bond) tersimpan.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GCaring = api; if (root.GameKit) root.GameKit.register('caring', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const NEEDS = ['eat', 'play', 'wash', 'sleep'];
  const ANIMALS = { cat: '\u{1F431}', dog: '\u{1F436}', rabbit: '\u{1F430}' };
  const ICON = { eat: '\u{1F356}', play: '\u{1F3BE}', wash: '\u{1F6C1}', sleep: '\u{1F6CF}' };
  const LABEL = { eat: 'Makan', play: 'Main', wash: 'Mandi', sleep: 'Tidur' };
  const STAGES = [[0, 'Anak'], [300, 'Remaja'], [1200, 'Dewasa'], [4000, 'Sahabat']];
  const stageOf = (bond) => STAGES.filter((s) => bond >= s[0]).pop()[1];
  const timeLimit = (score) => Math.max(1400, 4200 - score * 12);   // ms
  const nextNeed = (rnd, prev) => { let n; do { n = NEEDS[Math.floor(rnd() * NEEDS.length)]; } while (n === prev && rnd() < 0.7); return n; };
  // Hasil satu aksi: 'ok' bila cocok, 'miss' bila salah/terlambat
  const resolve = (need, action) => (need === action ? 'ok' : 'miss');
  const points = (streak) => 10 + Math.min(10, Math.floor(streak / 5) * 2);

  const game = {
    create(ctx) {
      const el = document.createElement('div'); el.className = 'gca';
      const sv = ctx.saved || {};
      let animal = ANIMALS[sv.animal] ? sv.animal : 'cat', bond = Math.max(0, Number(sv.bond) || 0);
      el.innerHTML = '<div class="gca-pick"></div><div class="gca-pet"></div><div class="gca-info"></div><div class="gca-need"><b></b><i></i></div><div class="gca-hearts"></div><div class="gca-acts"></div>';
      ctx.stage.appendChild(el);
      const $ = (s) => el.querySelector(s);
      $('.gca-pick').innerHTML = Object.keys(ANIMALS).map((k) => '<button data-a="' + k + '">' + ANIMALS[k] + '</button>').join('');
      $('.gca-acts').innerHTML = NEEDS.map((n) => '<button data-n="' + n + '"><span>' + ICON[n] + '</span>' + LABEL[n] + '</button>').join('');
      let score, hearts, streak, need, deadline, over, timer = 0, started, lastNeed;
      const rnd = Math.random;
      function paint() {
        $('.gca-pet').textContent = ANIMALS[animal];
        $('.gca-info').textContent = stageOf(bond) + ' \u00b7 Ikatan ' + bond;
        $('.gca-hearts').textContent = '\u2764\uFE0F'.repeat(hearts) + '\u{1F5A4}'.repeat(3 - hearts);
        el.querySelectorAll('.gca-pick button').forEach((b) => b.classList.toggle('on', b.dataset.a === animal));
      }
      function newNeed() {
        need = nextNeed(rnd, lastNeed); lastNeed = need;
        deadline = performance.now() + timeLimit(score);
        $('.gca-need b').textContent = ICON[need] + ' ' + LABEL[need] + '!';
      }
      function miss() {
        hearts--; streak = 0; ctx.sfx('over'); paint();
        el.querySelector('.gca-pet').classList.add('shake'); setTimeout(() => el.querySelector('.gca-pet').classList.remove('shake'), 250);
        if (hearts <= 0) { over = true; bond += score; ctx.persist({ animal, bond }); ctx.over({ score, won: score >= 120 }); return; }
        newNeed();
      }
      function act(a) {
        if (over || ctx.paused()) return;
        started = true;
        if (resolve(need, a) === 'ok') {
          streak++; score += points(streak); ctx.setScore(score); ctx.sfx('merge');
          const p = $('.gca-pet'); p.classList.add('happy'); setTimeout(() => p.classList.remove('happy'), 220);
          newNeed();
        } else miss();
      }
      function loop(t) {
        timer = requestAnimationFrame(loop);
        if (over) return;
        if (ctx.paused() || !started) { deadline = deadline && started ? deadline + 16 : deadline; return; }
        const left = deadline - t, lim = timeLimit(score);
        $('.gca-need i').style.width = Math.max(0, Math.min(100, left / lim * 100)) + '%';
        if (left <= 0) miss();
      }
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.n) act(b.dataset.n);
        else if (b.dataset.a && !started) { animal = b.dataset.a; ctx.persist({ animal, bond }); paint(); ctx.sfx('tap'); }
      });
      function init() { score = 0; hearts = 3; streak = 0; over = false; started = false; lastNeed = null; ctx.setScore(0); newNeed(); deadline = performance.now() + 1e9; paint(); $('.gca-need i').style.width = '100%'; }
      init(); timer = requestAnimationFrame(loop);
      return {
        restart() { init(); }, snapshot() { return null },
        destroy() { cancelAnimationFrame(timer); el.remove(); },
      };
    },
  };
  return { NEEDS, ANIMALS, stageOf, timeLimit, nextNeed, resolve, points, game };
});
