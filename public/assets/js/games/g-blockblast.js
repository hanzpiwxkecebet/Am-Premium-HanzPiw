// Block Blast — logika murni + tampilan canvas dengan seret-lepas.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GBlock = api; if (root.GameKit) root.GameKit.register('blockblast', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const N = 8;
  const SHAPES = [
    [[0, 0]], [[0, 0], [0, 1]], [[0, 0], [1, 0]], [[0, 0], [0, 1], [0, 2]], [[0, 0], [1, 0], [2, 0]],
    [[0, 0], [0, 1], [0, 2], [0, 3]], [[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
    [[0, 0], [0, 1], [1, 0], [1, 1]], [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]],
    [[0, 0], [1, 0], [1, 1]], [[0, 1], [1, 0], [1, 1]], [[0, 0], [0, 1], [1, 0]], [[0, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [2, 0], [2, 1]], [[0, 1], [1, 1], [2, 1], [2, 0]], [[0, 0], [0, 1], [0, 2], [1, 0]], [[0, 0], [0, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [0, 2], [1, 1]], [[0, 1], [1, 0], [1, 1], [1, 2]], [[0, 0], [1, 0], [2, 0], [1, 1]], [[0, 1], [1, 0], [1, 1], [2, 1]],
    [[0, 0], [0, 1], [1, 1], [1, 2]], [[0, 1], [0, 2], [1, 0], [1, 1]],
    [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]], [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  ];
  const emptyGrid = () => Array.from({ length: N }, () => Array(N).fill(0));
  function canPlace(g, shape, r, c) {
    return shape.every(([dy, dx]) => { const y = r + dy, x = c + dx; return y >= 0 && x >= 0 && y < N && x < N && !g[y][x]; });
  }
  // Menempatkan blok lalu menghapus baris/kolom penuh. Mengembalikan { grid, lines, cells, cleared:[...] }.
  function place(g, shape, r, c, color) {
    const n = g.map((row) => row.slice());
    shape.forEach(([dy, dx]) => { n[r + dy][c + dx] = color; });
    const rows = [], cols = [];
    for (let y = 0; y < N; y++) if (n[y].every(Boolean)) rows.push(y);
    for (let x = 0; x < N; x++) if (n.every((row) => row[x])) cols.push(x);
    rows.forEach((y) => { for (let x = 0; x < N; x++) n[y][x] = 0; });
    cols.forEach((x) => { for (let y = 0; y < N; y++) n[y][x] = 0; });
    return { grid: n, lines: rows.length + cols.length, cells: shape.length, rows, cols };
  }
  function fits(g, shape) { for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (canPlace(g, shape, r, c)) return true; return false; }
  const anyFit = (g, shapes) => shapes.some((s) => s && fits(g, s));
  const gain = (cells, lines, combo) => cells + (lines ? 10 * lines * lines + 5 * combo : 0);
  function deal(g, rnd) {
    // usahakan minimal satu blok muat agar tidak langsung mati
    for (let t = 0; t < 20; t++) {
      const set = [0, 1, 2].map(() => SHAPES[Math.floor(rnd() * SHAPES.length)]);
      if (anyFit(g, set)) return set;
    }
    return [0, 1, 2].map(() => SHAPES[Math.floor(rnd() * SHAPES.length)]);
  }
  const THEMES = {
    bb_classic: { kind: 'flat', colors: ['#ff5b6e', '#ffa62b', '#ffd93d', '#4cd964', '#2bc4e0', '#4a7dff', '#a45cff'] },
    bb_jelly: { kind: 'jelly', colors: ['#ff7aa8', '#ffb86b', '#ffe27a', '#7be09a', '#6fd8ee', '#8aa8ff', '#c79bff'] },
    bb_fruit: { kind: 'fruit', colors: ['#ff5b6e', '#ffa62b', '#ffd93d', '#4cd964', '#9b59b6', '#ff7a9e', '#3b6df0'], emoji: ['\u{1F34E}', '\u{1F34A}', '\u{1F34B}', '\u{1F34F}', '\u{1F347}', '\u{1F353}', '\u{1FAD0}'] },
  };

  const game = {
    create(ctx) {
      const cv = document.createElement('canvas'); cv.className = 'gbb'; ctx.stage.appendChild(cv);
      const g = cv.getContext('2d'), th = THEMES[ctx.eq.bb] || THEMES.bb_classic;
      let grid, pieces, score, combo, over, W = 300, H = 500, cs = 30, bx = 0, by = 0, drag = null, flash = [];
      const rnd = Math.random;
      function layout() {
        W = ctx.stage.clientWidth; H = ctx.stage.clientHeight;
        const board = Math.min(W - 12, H * 0.64); cs = Math.floor(board / N); bx = Math.floor((W - cs * N) / 2); by = 6;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
      }
      const slotBox = (i) => { const sw = W / 3, top = by + cs * N + 14, h = H - top - 4; return { x: i * sw, y: top, w: sw, h }; };
      const pieceDims = (s) => ({ h: Math.max.apply(null, s.map((p) => p[0])) + 1, w: Math.max.apply(null, s.map((p) => p[1])) + 1 });
      function cellDraw(x, y, size, color, idx) {
        if (th.kind === 'fruit') {
          g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 1, y + 1, size - 2, size - 2);
          g.font = Math.floor(size * 0.78) + 'px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(th.emoji[idx % th.emoji.length], x + size / 2, y + size / 2 + 1); return;
        }
        g.fillStyle = color; g.beginPath();
        const r = th.kind === 'jelly' ? size * 0.32 : 3;
        g.roundRect ? g.roundRect(x + 1, y + 1, size - 2, size - 2, r) : g.rect(x + 1, y + 1, size - 2, size - 2); g.fill();
        if (th.kind === 'jelly') { g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(x + size * .34, y + size * .3, size * .2, size * .1, -0.5, 0, 6.3); g.fill(); }
        else { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 3, y + 3, size - 6, 3); }
      }
      function draw() {
        g.clearRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(bx - 3, by - 3, cs * N + 6, cs * N + 6);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(bx + x * cs + 1, by + y * cs + 1, cs - 2, cs - 2);
          if (grid[y][x]) cellDraw(bx + x * cs, by + y * cs, cs, th.colors[(grid[y][x] - 1) % th.colors.length], grid[y][x] - 1);
        }
        if (drag) {
          const sn = snapTo();
          if (sn && canPlace(grid, drag.shape, sn.r, sn.c)) {
            g.globalAlpha = 0.35; drag.shape.forEach(([dy, dx]) => cellDraw(bx + (sn.c + dx) * cs, by + (sn.r + dy) * cs, cs, th.colors[drag.color - 1], drag.color - 1)); g.globalAlpha = 1;
          }
        }
        flash = flash.filter((f) => Date.now() - f.t < 220);
        flash.forEach((f) => { g.fillStyle = 'rgba(255,255,255,' + (0.6 * (1 - (Date.now() - f.t) / 220)) + ')'; g.fillRect(f.x, f.y, f.w, f.h); });
        pieces.forEach((p, i) => {
          if (!p || (drag && drag.i === i)) return;
          const b = slotBox(i), d = pieceDims(p.shape), s = Math.min(cs * 0.62, b.w / (d.w + 0.6), b.h / (d.h + 0.4));
          const ox = b.x + (b.w - d.w * s) / 2, oy = b.y + (b.h - d.h * s) / 2;
          p.shape.forEach(([dy, dx]) => cellDraw(ox + dx * s, oy + dy * s, s, th.colors[p.color - 1], p.color - 1));
        });
        if (drag) { const d = pieceDims(drag.shape); drag.shape.forEach(([dy, dx]) => cellDraw(drag.x - d.w * cs / 2 + dx * cs, drag.y - d.h * cs / 2 - 56 + dy * cs, cs, th.colors[drag.color - 1], drag.color - 1)); }
        if (flash.length || drag) requestAnimationFrame(draw);
      }
      function snapTo() {
        if (!drag) return null;
        const d = pieceDims(drag.shape);
        const left = drag.x - d.w * cs / 2, top = drag.y - d.h * cs / 2 - 56;
        return { c: Math.round((left - bx) / cs), r: Math.round((top - by) / cs) };
      }
      function newPieces() { pieces = deal(grid, rnd).map((s) => ({ shape: s, color: 1 + Math.floor(rnd() * 7) })); }
      function init(saved) {
        over = false; combo = 0; flash = [];
        if (saved && saved.g) { grid = saved.g; score = saved.s || 0; pieces = saved.p; combo = saved.c || 0; }
        else { grid = emptyGrid(); score = 0; newPieces(); }
        ctx.setScore(score); draw();
      }
      const pos = (e) => { const r = cv.getBoundingClientRect(); const t = e.touches ? e.touches[0] || e.changedTouches[0] : e; return { x: t.clientX - r.left, y: t.clientY - r.top }; };
      function down(e) {
        if (over || ctx.paused()) return;
        const p = pos(e);
        for (let i = 0; i < 3; i++) {
          const b = slotBox(i);
          if (pieces[i] && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y - 20) { drag = { i, shape: pieces[i].shape, color: pieces[i].color, x: p.x, y: p.y }; e.preventDefault(); draw(); return; }
        }
      }
      function move(e) { if (!drag) return; const p = pos(e); drag.x = p.x; drag.y = p.y; e.preventDefault(); }
      function up() {
        if (!drag) return;
        const sn = snapTo(), d = drag; drag = null;
        if (sn && canPlace(grid, d.shape, sn.r, sn.c)) {
          const r = place(grid, d.shape, sn.r, sn.c, d.color);
          grid = r.grid; pieces[d.i] = null;
          combo = r.lines ? combo + 1 : 0;
          const add = gain(r.cells, r.lines, combo); score += add;
          r.rows.forEach((y) => flash.push({ t: Date.now(), x: bx, y: by + y * cs, w: cs * N, h: cs }));
          r.cols.forEach((x) => flash.push({ t: Date.now(), x: bx + x * cs, y: by, w: cs, h: cs * N }));
          ctx.sfx(r.lines ? 'clear' : 'place'); if (r.lines > 1) ctx.toast('Kombo x' + r.lines);
          if (pieces.every((p) => !p)) newPieces();
          ctx.setScore(score);
          if (!anyFit(grid, pieces.map((p) => p && p.shape))) { over = true; ctx.sfx('over'); setTimeout(() => ctx.over({ score, won: score >= 1500 }), 350); }
        }
        draw();
      }
      cv.addEventListener('touchstart', down, { passive: false }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
      cv.addEventListener('mousedown', down); window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      window.addEventListener('resize', layout);
      init(ctx.saved); layout();
      return {
        restart() { init(null); },
        snapshot() { return over ? null : { g: grid, s: score, p: pieces, c: combo }; },
        destroy() { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('resize', layout); cv.remove(); },
      };
    },
  };
  return { N, SHAPES, emptyGrid, canPlace, place, fits, anyFit, gain, deal, game };
});
