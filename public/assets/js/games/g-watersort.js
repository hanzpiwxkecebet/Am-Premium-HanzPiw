// Water Sort — logika murni (generator dijamin bisa diselesaikan, dicek solver) + tampilan DOM.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GWater = api; if (root.GameKit) root.GameKit.register('watersort', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const CAP = 4;
  const COLORS = ['#ff4d6d', '#ffa62b', '#ffe14d', '#5bd75b', '#27c7b8', '#3d8bff', '#8a5cff', '#ff6fd8', '#b5895a', '#e8e8f0'];
  const clone = (t) => t.map((x) => x.slice());
  const isDone = (t) => t.every((x) => x.length === 0 || (x.length === CAP && x.every((c) => c === x[0])));
  const run = (tube) => { let n = 0; const c = tube[tube.length - 1]; for (let i = tube.length - 1; i >= 0 && tube[i] === c; i--) n++; return n; };
  function canPour(t, a, b) {
    if (a === b || !t[a].length || t[b].length >= CAP) return false;
    if (t[b].length && t[b][t[b].length - 1] !== t[a][t[a].length - 1]) return false;
    if (!t[b].length && t[a].length === run(t[a]) && t[a].length === CAP) return false;
    return true;
  }
  function pour(t, a, b) {
    if (!canPour(t, a, b)) return null;
    const g = clone(t), n = Math.min(run(g[a]), CAP - g[b].length), c = g[a][g[a].length - 1];
    for (let i = 0; i < n; i++) { g[a].pop(); g[b].push(c); }
    return { tubes: g, from: a, to: b, n };
  }
  const keyOf = (t) => t.map((x) => x.join('')).sort().join('|');
  // DFS dengan batas simpul. Mengembalikan daftar langkah [a,b] atau null.
  function solve(start, limit = 40000) {
    const seen = new Set([keyOf(start)]); let nodes = 0;
    function dfs(t, path) {
      if (isDone(t)) return path;
      if (++nodes > limit) return null;
      const moves = [];
      for (let a = 0; a < t.length; a++) for (let b = 0; b < t.length; b++) {
        if (!canPour(t, a, b)) continue;
        const ta = t[a];
        if (!t[b].length && ta.length === run(ta)) continue;   // memindahkan tabung seragam ke kosong: percuma
        moves.push([a, b, t[b].length ? 0 : 1]);
      }
      moves.sort((x, y) => x[2] - y[2]);
      for (const [a, b] of moves) {
        const r = pour(t, a, b), k = keyOf(r.tubes);
        if (seen.has(k)) continue;
        seen.add(k);
        const res = dfs(r.tubes, path.concat([[a, b]]));
        if (res) return res;
        if (nodes > limit) return null;
      }
      return null;
    }
    return dfs(start, []);
  }
  const colorsFor = (level) => Math.min(10, 3 + Math.floor((level - 1) / 2));
  function gen(level, rnd) {
    const n = colorsFor(level);
    for (let tries = 0; tries < 60; tries++) {
      const units = [];
      for (let c = 0; c < n; c++) for (let i = 0; i < CAP; i++) units.push(c);
      for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [units[i], units[j]] = [units[j], units[i]]; }
      const t = [];
      for (let i = 0; i < n; i++) t.push(units.slice(i * CAP, i * CAP + CAP));
      t.push([], []);
      if (isDone(t)) continue;
      if (solve(t, 25000)) return t;
    }
    // cadangan: susunan sederhana yang pasti bisa
    const t = [];
    for (let c = 0; c < n; c++) t.push([c, (c + 1) % n, c, (c + 1) % n].map((x) => x));
    return t.concat([[], []]);
  }
  const scoreOf = (level, moves) => 50 + level * 10 + Math.max(0, 40 - moves);

  const game = {
    create(ctx) {
      const el = document.createElement('div'); el.className = 'gws';
      el.innerHTML = '<div class="gws-tubes"></div><div class="gws-bar"><button data-a="undo">Urungkan</button><button data-a="hint">Petunjuk</button><button data-a="reset">Ulang</button><button data-a="tube">+ Tabung</button></div>';
      ctx.stage.appendChild(el);
      const wrap = el.querySelector('.gws-tubes');
      let level = Math.max(1, (ctx.saved && ctx.saved.level) || 1), tubes, start, hist, sel = -1, moves, over, extra, hintMv = null;
      function render() {
        wrap.innerHTML = '';
        tubes.forEach((t, i) => {
          const d = document.createElement('div');
          d.className = 'gws-tube' + (i === sel ? ' sel' : '') + (hintMv && (hintMv[0] === i || hintMv[1] === i) ? ' hint' : '');
          t.forEach((c) => { const u = document.createElement('i'); u.style.background = COLORS[c]; d.appendChild(u); });
          d.addEventListener('click', () => tap(i));
          wrap.appendChild(d);
        });
        ctx.setScore(level, 'Level');
      }
      function load(t) { tubes = clone(t); start = clone(t); hist = []; sel = -1; moves = 0; over = false; extra = false; hintMv = null; render(); }
      function tap(i) {
        if (over || ctx.paused()) return;
        hintMv = null;
        if (sel < 0) { if (tubes[i].length) sel = i; render(); return; }
        if (sel === i) { sel = -1; render(); return; }
        const r = pour(tubes, sel, i);
        if (r) {
          hist.push(clone(tubes)); tubes = r.tubes; moves++; sel = -1; ctx.sfx('pour');
          render();
          if (isDone(tubes)) { over = true; const sc = scoreOf(level, moves); level++; ctx.persist({ level }); ctx.over({ score: sc, won: true }); }
        } else { sel = tubes[i].length ? i : -1; render(); }
      }
      el.querySelector('.gws-bar').addEventListener('click', (e) => {
        const a = e.target.dataset && e.target.dataset.a; if (!a || over || ctx.paused()) return;
        if (a === 'undo' && hist.length) { tubes = hist.pop(); sel = -1; hintMv = null; moves = Math.max(0, moves - 1); render(); }
        else if (a === 'reset') load(start);
        else if (a === 'tube' && !extra) { extra = true; tubes.push([]); render(); }
        else if (a === 'hint') {
          const sol = solve(tubes, 20000);
          if (sol && sol.length) hintMv = sol[0];
          else { outer: for (let x = 0; x < tubes.length; x++) for (let y = 0; y < tubes.length; y++) if (canPour(tubes, x, y)) { hintMv = [x, y]; break outer; } }
          render();
        }
      });
      if (ctx.saved && Array.isArray(ctx.saved.tubes)) { load(ctx.saved.tubes); } else load(gen(level, Math.random));
      return {
        restart() { load(gen(level, Math.random)); },
        snapshot() { return over ? { level } : { level, tubes }; },
        destroy() { el.remove(); },
      };
    },
  };
  return { CAP, canPour, pour, isDone, solve, gen, colorsFor, scoreOf, game };
});
