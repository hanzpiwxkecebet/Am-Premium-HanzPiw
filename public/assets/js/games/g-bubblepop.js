// Bubble Pop — logika murni (grid heksagonal) + tampilan canvas.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.GBubble = api; if (root.GameKit) root.GameKit.register('bubblepop', api.game); }
})(typeof self !== 'undefined' ? self : this, function () {
  const COLS = 10, ROWS = 16, LOSE_ROW = 12, NCOL = 5;
  const empty = () => Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  function neighbors(r, c) {
    const odd = r % 2, d = odd ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
    return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([y, x]) => y >= 0 && y < ROWS && x >= 0 && x < COLS);
  }
  function cluster(g, r, c) {
    const col = g[r][c], seen = new Set([r * COLS + c]), out = [[r, c]];
    for (let i = 0; i < out.length; i++) for (const [y, x] of neighbors(out[i][0], out[i][1])) {
      const k = y * COLS + x;
      if (!seen.has(k) && g[y][x] === col) { seen.add(k); out.push([y, x]); }
    }
    return out;
  }
  // Setelah bola menempel di (r,c): hapus kelompok >= 3 lalu bola yang menggantung. Mengembalikan { popped, dropped }.
  function resolve(g, r, c) {
    const grp = cluster(g, r, c); let popped = 0, dropped = 0;
    if (grp.length >= 3) {
      grp.forEach(([y, x]) => { g[y][x] = 0; }); popped = grp.length;
      const keep = new Set(), q = [];
      for (let x = 0; x < COLS; x++) if (g[0][x]) { keep.add(x); q.push([0, x]); }
      for (let i = 0; i < q.length; i++) for (const [y, x] of neighbors(q[i][0], q[i][1])) {
        const k = y * COLS + x; if (g[y][x] && !keep.has(k)) { keep.add(k); q.push([y, x]); }
      }
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (g[y][x] && !keep.has(y * COLS + x)) { g[y][x] = 0; dropped++; }
    }
    return { popped, dropped };
  }
  const gain = (popped, dropped) => (popped ? popped * 10 + dropped * 20 : 0);
  function fill(g, rows, rnd) { for (let y = 0; y < rows; y++) for (let x = 0; x < COLS; x++) g[y][x] = 1 + Math.floor(rnd() * NCOL); }
  function addRows(g, n, rnd) {   // n genap supaya pola selang-seling tetap
    for (let i = 0; i < n; i++) { g.pop(); g.unshift(Array.from({ length: COLS }, () => 1 + Math.floor(rnd() * NCOL))); }
  }
  const lost = (g) => g.some((row, y) => y >= LOSE_ROW && row.some(Boolean));
  const colorsIn = (g) => { const s = new Set(); g.forEach((r) => r.forEach((v) => v && s.add(v))); return [...s]; };
  const cleared = (g) => g.every((r) => r.every((v) => !v));
  // Cari sel kosong terdekat untuk posisi (x,y) dalam satuan jari-jari
  function snap(g, x, y, rad) {
    const rr = Math.max(0, Math.min(ROWS - 1, Math.round((y - rad) / (rad * Math.sqrt(3)))));
    let best = null;
    for (let r = Math.max(0, rr - 1); r <= Math.min(ROWS - 1, rr + 1); r++) for (let c = 0; c < COLS; c++) {
      if (g[r][c]) continue;
      const cx = rad + c * 2 * rad + (r % 2 ? rad : 0), cy = rad + r * rad * Math.sqrt(3), d = (cx - x) ** 2 + (cy - y) ** 2;
      if (!best || d < best.d) best = { r, c, d };
    }
    return best;
  }
  const PAL = ['#ff5b6e', '#ffa62b', '#ffd93d', '#4cd964', '#4a9bff', '#b06cff'];

  const game = {
    create(ctx) {
      const cv = document.createElement('canvas'); cv.className = 'gbp'; ctx.stage.appendChild(cv);
      const g2 = cv.getContext('2d');
      let g, score, over, rad, W, H, cur, nxt, shot, aim = -Math.PI / 2, miss, timer = 0, pops = [];
      const rnd = Math.random;
      const pick = () => { const c = colorsIn(g); return c.length ? c[Math.floor(rnd() * c.length)] : 1 + Math.floor(rnd() * NCOL); };
      const posOf = (r, c) => [rad + c * 2 * rad + (r % 2 ? rad : 0), rad + r * rad * Math.sqrt(3)];
      function size() {
        const w = ctx.stage.clientWidth, h = ctx.stage.clientHeight;
        rad = Math.floor(Math.min(w / (2 * COLS + 1), h / (LOSE_ROW * 1.75 + 4)));
        W = rad * (2 * COLS + 1); H = h;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv.width = W * dpr; cv.height = H * dpr; g2.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      const shooter = () => [W / 2, H - rad * 3];
      function ball(x, y, col, a) {
        g2.fillStyle = PAL[(col - 1) % PAL.length]; g2.globalAlpha = a || 1; g2.beginPath(); g2.arc(x, y, rad * 0.92, 0, 6.3); g2.fill();
        g2.fillStyle = 'rgba(255,255,255,.35)'; g2.beginPath(); g2.arc(x - rad * .3, y - rad * .3, rad * .28, 0, 6.3); g2.fill(); g2.globalAlpha = 1;
      }
      function draw() {
        g2.clearRect(0, 0, W, H);
        g2.strokeStyle = 'rgba(255,90,110,.35)'; g2.setLineDash([6, 6]); const ly = posOf(LOSE_ROW, 0)[1] - rad; g2.beginPath(); g2.moveTo(0, ly); g2.lineTo(W, ly); g2.stroke(); g2.setLineDash([]);
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (g[r][c]) { const p = posOf(r, c); ball(p[0], p[1], g[r][c]); }
        pops = pops.filter((p) => Date.now() - p.t < 260);
        pops.forEach((p) => { const k = (Date.now() - p.t) / 260; ball(p.x, p.y + k * rad * 2, p.col, 1 - k); });
        const [sx, sy] = shooter();
        if (!shot && !over) {
          g2.strokeStyle = 'rgba(255,255,255,.25)'; g2.setLineDash([4, 8]); g2.beginPath(); g2.moveTo(sx, sy);
          let x = sx, y = sy, dx = Math.cos(aim), dy = Math.sin(aim);
          for (let i = 0; i < 90 && y > rad; i++) { x += dx * rad * .6; y += dy * rad * .6; if (x < rad || x > W - rad) dx = -dx; }
          g2.lineTo(x, y); g2.stroke(); g2.setLineDash([]);
        }
        if (cur) ball(sx, sy, cur);
        if (nxt) ball(sx - rad * 3.2, sy + rad * .8, nxt, .8);
        if (shot) ball(shot.x, shot.y, shot.col);
      }
      function land(x, y, col) {
        const s = snap(g, x, y, rad); if (!s) return;
        g[s.r][s.c] = col;
        const r = resolve(g, s.r, s.c);
        if (r.popped) {
          score += gain(r.popped, r.dropped); miss = 0; ctx.sfx('clear'); ctx.setScore(score);
          const [px, py] = posOf(s.r, s.c); pops.push({ t: Date.now(), x: px, y: py, col });
          if (r.dropped) ctx.toast('+' + r.dropped + ' jatuh');
        } else { miss++; ctx.sfx('place'); if (miss >= 6) { addRows(g, 2, rnd); miss = 0; ctx.toast('Baris baru'); } }
        if (cleared(g)) { score += 200; ctx.setScore(score); ctx.toast('Bersih! +200'); fill(g, 4, rnd); }
        if (lost(g)) { over = true; ctx.sfx('over'); setTimeout(() => ctx.over({ score, won: score >= 800 }), 300); return; }
        cur = nxt; nxt = pick(); if (!colorsIn(g).includes(cur)) cur = pick();
      }
      function loop() {
        timer = requestAnimationFrame(loop);
        if (shot && !ctx.paused()) {
          const steps = 3;
          for (let i = 0; i < steps && shot; i++) {
            shot.x += shot.dx * rad * .55; shot.y += shot.dy * rad * .55;
            if (shot.x < rad) { shot.x = rad; shot.dx = -shot.dx; } if (shot.x > W - rad) { shot.x = W - rad; shot.dx = -shot.dx; }
            let hit = shot.y <= rad;
            if (!hit) outer: for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (g[r][c]) { const p = posOf(r, c); if ((p[0] - shot.x) ** 2 + (p[1] - shot.y) ** 2 < (rad * 1.75) ** 2) { hit = true; break outer; } }
            if (hit) { const s = shot; shot = null; land(s.x, s.y, s.col); }
          }
        }
        draw();
      }
      function aimAt(e) {
        const r = cv.getBoundingClientRect(), t = e.touches ? (e.touches[0] || e.changedTouches[0]) : e;
        const [sx, sy] = shooter(); let a = Math.atan2(t.clientY - r.top - sy, t.clientX - r.left - sx);
        aim = Math.max(-Math.PI + 0.18, Math.min(-0.18, a));
      }
      const down = (e) => { if (over || ctx.paused()) return; aimAt(e); e.preventDefault(); aiming = true; };
      const mv = (e) => { if (aiming) { aimAt(e); e.preventDefault(); } };
      let aiming = false;
      const up = (e) => {
        if (!aiming) return; aiming = false;
        if (over || ctx.paused() || shot) return;
        aimAt(e); const [sx, sy] = shooter();
        shot = { x: sx, y: sy, dx: Math.cos(aim), dy: Math.sin(aim), col: cur }; ctx.sfx('tap');
      };
      cv.addEventListener('touchstart', down, { passive: false }); cv.addEventListener('touchmove', mv, { passive: false }); cv.addEventListener('touchend', up);
      cv.addEventListener('mousedown', down); window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      window.addEventListener('resize', size);
      function init() { g = empty(); fill(g, 5, rnd); score = 0; over = false; miss = 0; shot = null; cur = pick(); nxt = pick(); ctx.setScore(0); }
      size(); init(); timer = requestAnimationFrame(loop);
      return {
        restart() { init(); }, snapshot() { return null; },
        destroy() { cancelAnimationFrame(timer); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); window.removeEventListener('resize', size); cv.remove(); },
      };
    },
  };
  return { COLS, ROWS, LOSE_ROW, empty, neighbors, cluster, resolve, gain, fill, addRows, lost, snap, cleared, game };
});
