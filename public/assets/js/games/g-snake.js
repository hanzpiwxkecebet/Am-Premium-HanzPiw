// Snake — logika murni + tampilan canvas (landscape).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GSnake = api; if (root.GameKit) root.GameKit.register('snake', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const COLS = 24, ROWS = 14;
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // atas, kanan, bawah, kiri
  function newState(rnd) {
    const s = { snake: [[8, 7], [7, 7], [6, 7]], dir: 1, next: 1, food: null, score: 0, dead: false };
    s.food = placeFood(s, rnd); return s;
  }
  function placeFood(s, rnd) {
    const taken = new Set(s.snake.map((p) => p[1] * COLS + p[0])), free = [];
    for (let i = 0; i < COLS * ROWS; i++) if (!taken.has(i)) free.push(i);
    if (!free.length) return null;
    const i = free[Math.floor(rnd() * free.length)]; return [i % COLS, Math.floor(i / COLS)];
  }
  function turn(s, d) { if (d !== (s.dir + 2) % 4) s.next = d; }
  function step(s, rnd) {
    if (s.dead) return s;
    s.dir = s.next;
    const h = s.snake[0], d = DIRS[s.dir], nx = h[0] + d[0], ny = h[1] + d[1];
    const ate = s.food && nx === s.food[0] && ny === s.food[1];
    const body = ate ? s.snake : s.snake.slice(0, -1);
    if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || body.some((p) => p[0] === nx && p[1] === ny)) { s.dead = true; return s; }
    s.snake.unshift([nx, ny]);
    if (ate) { s.score += 1; s.food = placeFood(s, rnd); if (!s.food) s.dead = true; } else s.snake.pop();
    return s;
  }
  const SKINS = {
    snk_classic: { head: '#7CFC8A', body: '#2ecc71', food: '#ff5b6e' },
    snk_neon: { head: '#00f0ff', body: '#7a5cff', food: '#ff4fd8' },
    snk_gold: { head: '#fff3a0', body: '#f5b82e', food: '#ff7043' },
  };

  const game = {
    create(ctx) {
      const cv = document.createElement('canvas'); cv.className = 'gsnake';
      ctx.stage.appendChild(cv);
      const g = cv.getContext('2d'), skin = SKINS[ctx.eq.snake] || SKINS.snk_classic;
      let s, timer = 0, cell = 16, last = 0;
      const speed = () => Math.max(70, 150 - s.score * 3);
      function size() {
        const w = ctx.stage.clientWidth, h = ctx.stage.clientHeight;
        cell = Math.max(8, Math.floor(Math.min(w / COLS, h / ROWS)));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.style.width = cell * COLS + 'px'; cv.style.height = cell * ROWS + 'px';
        cv.width = cell * COLS * dpr; cv.height = cell * ROWS * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
      }
      function draw() {
        g.fillStyle = '#0b1220'; g.fillRect(0, 0, cell * COLS, cell * ROWS);
        g.fillStyle = 'rgba(255,255,255,.035)';
        for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if ((x + y) % 2) g.fillRect(x * cell, y * cell, cell, cell);
        if (s.food) { g.fillStyle = skin.food; g.beginPath(); g.arc((s.food[0] + .5) * cell, (s.food[1] + .5) * cell, cell * .36, 0, 6.3); g.fill(); }
        s.snake.forEach((p, i) => {
          g.fillStyle = i ? skin.body : skin.head;
          const r = i ? 3 : 5; g.beginPath(); g.roundRect ? g.roundRect(p[0] * cell + 1, p[1] * cell + 1, cell - 2, cell - 2, r) : g.rect(p[0] * cell + 1, p[1] * cell + 1, cell - 2, cell - 2); g.fill();
        });
      }
      function loop(t) {
        timer = requestAnimationFrame(loop);
        if (ctx.paused() || s.dead) return;
        if (t - last < speed()) return;
        last = t;
        const before = s.score; step(s, Math.random); draw();
        if (s.score !== before) { ctx.setScore(s.score); ctx.sfx('eat'); }
        if (s.dead) { ctx.sfx('over'); ctx.over({ score: s.score, won: s.score >= 20 }); }
      }
      function init() { s = newState(Math.random); ctx.setScore(0); last = 0; draw(); }
      const map = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3 };
      const key = (e) => { if (map[e.key] !== undefined) { e.preventDefault(); turn(s, map[e.key]); } };
      let sx = 0, sy = 0;
      const ts = (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; };
      const tm = (e) => {
        const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
        turn(s, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      };
      window.addEventListener('keydown', key);
      ctx.stage.addEventListener('touchstart', ts, { passive: true });
      ctx.stage.addEventListener('touchmove', tm, { passive: true });
      window.addEventListener('resize', size);
      init(); size(); timer = requestAnimationFrame(loop);
      return {
        restart() { init(); },
        snapshot() { return null; },
        destroy() { cancelAnimationFrame(timer); window.removeEventListener('keydown', key); window.removeEventListener('resize', size); cv.remove(); },
      };
    },
  };
  return { COLS, ROWS, newState, placeFood, turn, step, game };
});
