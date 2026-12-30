// 2048 — logika murni (bisa dites di Node) + tampilan DOM.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.G2048 = api; if (root.GameKit) root.GameKit.register('2048', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const N = 4;
  const empty = () => Array.from({ length: N }, () => Array(N).fill(0));
  function slideRow(row) {
    const a = row.filter(Boolean), out = []; let score = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === a[i + 1]) { out.push(a[i] * 2); score += a[i] * 2; i++; } else out.push(a[i]);
    }
    while (out.length < N) out.push(0);
    return { row: out, score };
  }
  // dir: 0 kiri, 1 atas, 2 kanan, 3 bawah
  function move(b, dir) {
    const g = b.map((r) => r.slice()); let score = 0, moved = false;
    for (let i = 0; i < N; i++) {
      let line = [];
      for (let j = 0; j < N; j++) line.push(dir === 0 ? g[i][j] : dir === 2 ? g[i][N - 1 - j] : dir === 1 ? g[j][i] : g[N - 1 - j][i]);
      const r = slideRow(line); score += r.score;
      for (let j = 0; j < N; j++) {
        const v = r.row[j];
        const [y, x] = dir === 0 ? [i, j] : dir === 2 ? [i, N - 1 - j] : dir === 1 ? [j, i] : [N - 1 - j, i];
        if (g[y][x] !== v) moved = true;
        g[y][x] = v;
      }
    }
    return { board: g, score, moved };
  }
  function spawn(b, rnd) {
    const cells = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!b[y][x]) cells.push([y, x]);
    if (!cells.length) return null;
    const [y, x] = cells[Math.floor(rnd() * cells.length)];
    b[y][x] = rnd() < 0.9 ? 2 : 4;
    return [y, x];
  }
  function canMove(b) { return [0, 1, 2, 3].some((d) => move(b, d).moved); }
  const maxTile = (b) => Math.max.apply(null, [].concat.apply([], b));

  const game = {
    create(ctx) {
      const el = document.createElement('div'); el.className = 'g2048';
      el.innerHTML = '<div class="g2048-board"></div>';
      ctx.stage.appendChild(el);
      const boardEl = el.firstChild;
      let b, score, over, won, keep;
      const rnd = Math.random;
      function render(newCell, merged) {
        boardEl.innerHTML = '';
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const v = b[y][x], c = document.createElement('div');
          c.className = 'g2048-cell' + (v ? ' t' + Math.min(v, 4096) : '');
          if (v) { c.textContent = v; if (newCell && newCell[0] === y && newCell[1] === x) c.classList.add('new'); else if (merged && merged.has(y * N + x)) c.classList.add('merge'); }
          boardEl.appendChild(c);
        }
      }
      function init(saved) {
        over = false; won = false; keep = false;
        if (saved && Array.isArray(saved.b)) { b = saved.b; score = saved.s || 0; }
        else { b = empty(); score = 0; spawn(b, rnd); spawn(b, rnd); }
        ctx.setScore(score); render();
      }
      function act(dir) {
        if (over || ctx.paused()) return;
        const prev = b, r = move(b, dir);
        if (!r.moved) return;
        const merged = new Set();
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (r.board[y][x] > prev[y][x] && r.board[y][x] > 2 && r.score) merged.add(y * N + x);
        b = r.board; score += r.score;
        const nc = spawn(b, rnd);
        ctx.setScore(score); render(nc, merged);
        ctx.sfx(r.score ? 'merge' : 'move');
        if (!won && maxTile(b) >= 2048) { won = true; ctx.toast('2048!'); }
        if (!canMove(b)) { over = true; ctx.over({ score, won }); }
      }
      let sx = 0, sy = 0, active = false;
      const down = (e) => { const t = e.touches ? e.touches[0] : e; sx = t.clientX; sy = t.clientY; active = true; };
      const up = (e) => {
        if (!active) return; active = false;
        const t = e.changedTouches ? e.changedTouches[0] : e, dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 0) : (dy > 0 ? 3 : 1));
      };
      const key = (e) => { const m = { ArrowLeft: 0, ArrowUp: 1, ArrowRight: 2, ArrowDown: 3, a: 0, w: 1, d: 2, s: 3 }[e.key]; if (m !== undefined) { e.preventDefault(); act(m); } };
      ctx.stage.addEventListener('touchstart', down, { passive: true });
      ctx.stage.addEventListener('touchend', up);
      ctx.stage.addEventListener('mousedown', down); window.addEventListener('mouseup', up);
      window.addEventListener('keydown', key);
      init(ctx.saved);
      return {
        restart() { init(null); },
        snapshot() { return over ? null : { b, s: score }; },
        destroy() { window.removeEventListener('keydown', key); window.removeEventListener('mouseup', up); el.remove(); },
      };
    },
  };
  return { N, slideRow, move, spawn, canMove, maxTile, empty, game };
});
