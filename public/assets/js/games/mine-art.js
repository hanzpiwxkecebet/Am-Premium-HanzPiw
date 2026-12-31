// Gambar & animasi tambang (kanvas, gambar sendiri): penambang menggali, mengangkut karung ke peti,
// elevator naik-turun, pengangkut mendorong gerobak ke gudang. Semua fungsi murni terhadap waktu t (detik).
(function (root) {
  const W = 360, H = 104;                       // ruang logis tiap kanvas
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => k * k * (3 - 2 * k);
  const rr = (g, x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
  const seeded = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  const LAYER = [   // warna dinding batu & bijih per tambang
    { rock: '#7a5236', rock2: '#5e3d27', ore: '#2e2a2a' }, { rock: '#6e4a33', rock2: '#523524', ore: '#d4782f' },
    { rock: '#585360', rock2: '#403b48', ore: '#aeb4c2' }, { rock: '#7b6430', rock2: '#5a4821', ore: '#ffd23f' },
    { rock: '#2f5870', rock2: '#1f4254', ore: '#5be4ff' }, { rock: '#69317a', rock2: '#4a2259', ore: '#d48bff' },
  ];
  const HELM = ['#2bb3a3', '#f08a24', '#4a7dff', '#e0486a', '#8c5cff', '#2da25a'];

  // ---- tokoh (digambar dari bentuk dasar; rangka sederhana dengan ayunan tangan/kaki) ----
  // o: { dir, s, walk (rad), arm (sudut tangan depan), armB, tool: 'pick'|'drill'|null, sack: 0..1, helm, shirt, hair, suit }
  function person(g, x, y, o) {
    const s = o.s || 1, d = o.dir || 1, w = o.walk || 0, moving = o.moving ? 1 : 0;
    const bob = Math.abs(Math.sin(w)) * 1.4 * moving;
    g.save(); g.translate(x, y); g.scale(d * s, s); g.lineCap = 'round';
    const skin = o.skin || '#f2c19b', pants = o.pants || '#3b4a63', shirt = o.shirt || '#e8b83a';
    // kaki
    g.strokeStyle = pants; g.lineWidth = 3.6;
    for (const k of [-1, 1]) { const sw = Math.sin(w + (k > 0 ? 0 : Math.PI)) * 0.75 * moving; g.beginPath(); g.moveTo(k * 2.6, -10 - bob); g.lineTo(k * 2.6 + Math.sin(sw) * 8, -1 - Math.max(0, Math.cos(sw)) * 0); g.stroke(); g.fillStyle = '#2a2a33'; g.beginPath(); g.ellipse(k * 2.6 + Math.sin(sw) * 8 + 1.5, -0.8, 3.2, 1.7, 0, 0, TAU); g.fill(); }
    // karung di punggung
    if (o.sack > 0) { g.fillStyle = '#a9794a'; g.beginPath(); g.ellipse(-7, -19 - bob, 6.5 * o.sack, 7.5 * o.sack, 0.3, 0, TAU); g.fill(); g.fillStyle = '#8a5e36'; g.fillRect(-9, -26 - bob, 5, 2); }
    // badan
    g.fillStyle = shirt; rr(g, -6.5, -23 - bob, 13, 14, 4); g.fill();
    if (o.suit) { g.fillStyle = o.suit; g.beginPath(); g.moveTo(-1.5, -23 - bob); g.lineTo(1.5, -23 - bob); g.lineTo(0, -14 - bob); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-6.5, -12.5 - bob, 13, 1.8);
    // tangan belakang
    const arm = (ang, front) => {
      const sx = front ? 4 : -3, sy = -21 - bob, L = 9;
      const ex = sx + Math.sin(ang) * L, ey = sy + Math.cos(ang) * L;
      g.strokeStyle = shirt; g.lineWidth = 3.4; g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
      g.fillStyle = skin; g.beginPath(); g.arc(ex, ey, 2, 0, TAU); g.fill();
      return [ex, ey];
    };
    arm(o.armB == null ? -0.3 + Math.sin(w) * 0.5 * moving : o.armB, false);
    // kepala
    g.fillStyle = skin; g.beginPath(); g.arc(0, -30 - bob, 8.2, 0, TAU); g.fill();
    if (o.hair) { g.fillStyle = o.hair; g.beginPath(); g.arc(-1, -32 - bob, 8.4, Math.PI * 0.95, TAU * 0.98); g.fill(); }
    g.fillStyle = '#222'; g.beginPath(); g.arc(3.4, -30.5 - bob, 1.05, 0, TAU); g.fill(); g.beginPath(); g.arc(-0.6, -30.5 - bob, 1.05, 0, TAU); g.fill();
    g.strokeStyle = '#8a3b2c'; g.lineWidth = 1.1; g.beginPath(); g.arc(1.6, -28 - bob, 2.4, 0.15, Math.PI - 0.15); g.stroke();
    if (o.helm) {   // helm + lampu
      g.fillStyle = o.helm; g.beginPath(); g.arc(0, -32.4 - bob, 8.9, Math.PI, TAU); g.fill();
      g.fillRect(-9.6, -32.6 - bob, 19.2, 2.2);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-3, -37 - bob, 3, Math.PI * 1.1, Math.PI * 1.7); g.fill();
      g.fillStyle = '#fff6b0'; g.beginPath(); g.arc(4.6, -37 - bob, 2.1, 0, TAU); g.fill();
    }
    // tangan depan + alat
    const hand = arm(o.arm == null ? 0.3 : o.arm, true);
    if (o.tool) {
      g.save(); g.translate(hand[0], hand[1]); g.rotate(-(o.arm == null ? 0.3 : o.arm) + (o.toolRot || 0));
      if (o.tool === 'pick') {
        g.strokeStyle = '#8b5a2b'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, 5); g.lineTo(0, -15); g.stroke();
        g.strokeStyle = '#c9d0d8'; g.lineWidth = 2.6; g.beginPath(); g.arc(0, -13, 7, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      } else {
        g.fillStyle = '#d9483b'; rr(g, -3, -14, 6, 14, 2); g.fill(); g.fillStyle = '#9aa3ad'; g.beginPath(); g.moveTo(-1.8, -14); g.lineTo(1.8, -14); g.lineTo(0, -24); g.fill();
      }
      g.restore();
    }
    g.restore();
  }

  // ---- latar & benda ----
  function crate(g, x, y, fill) {   // peti penampung bijih
    g.fillStyle = '#7a5a3a'; rr(g, x - 13, y - 14, 26, 14, 2); g.fill();
    g.strokeStyle = '#4a3622'; g.lineWidth = 1.4; g.strokeRect(x - 13, y - 14, 26, 14); g.beginPath(); g.moveTo(x - 13, y - 7); g.lineTo(x + 13, y - 7); g.stroke();
    if (fill > 0) { g.fillStyle = fill.c || '#ffd23f'; for (let i = 0; i < Math.round(fill.n || 5); i++) { g.beginPath(); g.arc(x - 9 + (i % 6) * 3.6, y - 15 - Math.floor(i / 6) * 3, 2.2, 0, TAU); g.fill(); } }
  }
  function cart(g, x, y, load, col) {
    g.fillStyle = '#56616e'; g.beginPath(); g.moveTo(x - 10, y - 12); g.lineTo(x + 10, y - 12); g.lineTo(x + 7, y - 3); g.lineTo(x - 7, y - 3); g.fill();
    if (load > 0) { g.fillStyle = col; for (let i = 0; i < Math.round(load * 7); i++) { g.beginPath(); g.arc(x - 7 + i * 2.4, y - 13 - (i % 2) * 2, 2.3, 0, TAU); g.fill(); } }
    g.fillStyle = '#2d343b'; for (const k of [-5.5, 5.5]) { g.beginPath(); g.arc(x + k, y - 2, 2.6, 0, TAU); g.fill(); }
  }
  function badge(g, x, y, txt) {
    g.fillStyle = '#2f7de0'; rr(g, x - 17, y - 8, 34, 15, 5); g.fill(); g.strokeStyle = '#bfe0ff'; g.lineWidth = 1.2; rr(g, x - 17, y - 8, 34, 15, 5); g.stroke();
    g.fillStyle = '#fff'; g.font = '800 9px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y); g.textAlign = 'start';
  }

  // ---- adegan tambang (satu lapisan) ----
  // o: { k, level, manager, stored (0..1), boost, active }
  function drawShaft(g, t, o) {
    const L = LAYER[o.k % LAYER.length];
    const sp = o.boost ? 2 : 1, n = clamp(1 + Math.floor(o.level / 30), 1, 3);
    const floorY = 88;
    // dinding
    let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, L.rock); gr.addColorStop(1, L.rock2); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,.28)'; rr(g, 8, 10, 250, floorY - 8, 22); g.fill();                  // lorong gelap
    g.fillStyle = 'rgba(255,230,160,.10)'; g.beginPath(); g.moveTo(130, 6); g.lineTo(100, floorY); g.lineTo(170, floorY); g.fill();   // cahaya lampu gantung
    g.fillStyle = '#8b6a43'; for (const x of [56, 150, 240]) { g.fillRect(x, 10, 5, floorY - 10); } g.fillRect(50, 10, 200, 5);        // penyangga kayu
    g.fillStyle = '#ffe9a0'; g.beginPath(); g.arc(150, 20, 3, 0, TAU); g.fill();
    // lantai
    g.fillStyle = '#3a2a1e'; g.fillRect(0, floorY, W, H - floorY); g.fillStyle = '#6b4c33'; g.fillRect(0, floorY, W, 3);
    // sisi bijih (kanan)
    g.fillStyle = L.rock2; g.beginPath(); g.moveTo(262, 4); g.lineTo(W, 0); g.lineTo(W, floorY); g.lineTo(250, floorY); g.fill();
    for (let i = 0; i < 16; i++) { const px = 268 + seeded(i + o.k * 9) * 84, py = 10 + seeded(i * 3 + o.k) * 70; g.fillStyle = L.ore; g.beginPath(); g.moveTo(px, py - 4); g.lineTo(px + 4, py); g.lineTo(px, py + 4); g.lineTo(px - 4, py); g.fill(); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(px - 1, py - 2, 2, 2); }
    // peti + manajer
    const fill = { n: Math.round(clamp(o.stored, 0, 1) * 12), c: L.ore === '#2e2a2a' ? '#555' : L.ore };
    crate(g, 40, floorY, fill.n ? fill : 0);
    if (o.manager) person(g, 108, floorY, { dir: -1, s: 1.05, arm: 0.15 + Math.sin(t * 1.4) * 0.12, armB: -0.2, shirt: '#7c4dff', suit: '#fff', hair: '#cfd3da', skin: '#efc3a0', pants: '#2b2f45' });
    // penambang
    for (let i = 0; i < n; i++) {
      const cyc = Math.max(1.8, 4.2 - o.level / 70) / sp, ph = ((t / cyc) + i / n) % 1;
      const digX = 250 - i * 14, crateX = 44;
      let x, pose = {};
      const common = { s: 1, helm: HELM[o.k % HELM.length], shirt: ['#e8b83a', '#e07a4a', '#5cb0ff'][i % 3], pants: '#3b4a63' };
      if (!o.active) { x = digX; pose = { dir: 1, arm: 0.5, tool: 'pick', toolRot: 0.2 }; }
      else if (ph < 0.42) {   // menggali
        x = digX; const sw = Math.sin((ph / 0.42) * TAU * 3 + i);
        pose = { dir: 1, arm: 0.9 + sw * 0.9, tool: o.k >= 3 ? 'drill' : 'pick', toolRot: o.k >= 3 ? 1.1 : 0.6, walk: 0, moving: 0 };
        const hit = sw > 0.92; if (hit) pose.hit = true;
        // serpihan batu: tiap ayunan melontarkan 4 serpihan
        const f = ((ph / 0.42) * 3 + i * 0.3) % 1;
        for (let c = 0; c < 4; c++) { const a = -0.9 + c * 0.5, v = 22 + seeded(c + i) * 14, px = digX + 20 + Math.cos(a) * v * f, py = floorY - 14 + Math.sin(a) * v * f + 60 * f * f; g.fillStyle = c % 2 ? L.ore : '#a58863'; g.globalAlpha = 1 - f; g.fillRect(px, py, 2.4, 2.4); g.globalAlpha = 1; }
        pose.sack = 0;
      } else if (ph < 0.7) {    // mengangkut ke peti
        const k = (ph - 0.42) / 0.28; x = lerp(digX, crateX + 24, ease(k)); pose = { dir: -1, arm: -0.6, walk: t * 9 * sp, moving: 1, sack: 1, tool: null };
      } else if (ph < 0.78) {   // melempar karung
        const k = (ph - 0.7) / 0.08; x = crateX + 24; pose = { dir: -1, arm: -1.2 + k * 1.2, sack: 1 - k, moving: 0 };
        g.fillStyle = '#a9794a'; g.beginPath(); g.arc(lerp(x - 6, crateX, k), floorY - 24 - Math.sin(k * Math.PI) * 14 + k * 10, 5, 0, TAU); g.fill();
      } else {                  // kembali
        const k = (ph - 0.78) / 0.22; x = lerp(crateX + 24, digX, ease(k)); pose = { dir: 1, arm: 0.5, walk: t * 9 * sp, moving: 1, tool: 'pick', toolRot: 0.3, sack: 0 };
      }
      person(g, x, floorY, Object.assign(common, pose));
    }
  }

  // ---- adegan permukaan: elevator (kiri) -> gerobak -> gudang (kanan) ----
  // o: { elev, ware, flow (0..1), boost, limit, mgrE, mgrW }
  function drawSurface(g, t, o) {
    const gy = 84, sp = o.boost ? 1.6 : 1;
    let gr = g.createLinearGradient(0, 0, 0, gy); gr.addColorStop(0, '#6fbcff'); gr.addColorStop(1, '#cdeaff'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#eaf6ff'; g.beginPath(); g.moveTo(110, gy); g.lineTo(160, 36); g.lineTo(215, gy); g.fill(); g.fillStyle = '#bcd9ef'; g.beginPath(); g.moveTo(180, gy); g.lineTo(235, 46); g.lineTo(290, gy); g.fill();
    g.fillStyle = '#4fb04a'; g.fillRect(0, gy, W, 8); g.fillStyle = '#7a5236'; g.fillRect(0, gy + 8, W, H - gy - 8);
    for (let i = 0; i < 22; i++) { g.fillStyle = 'rgba(0,0,0,.15)'; g.beginPath(); g.arc(seeded(i) * W, gy + 12 + seeded(i + 40) * 8, 2, 0, TAU); g.fill(); }
    // menara elevator
    const tower = (x, label, warn, mgr) => {
      g.fillStyle = '#4d7384'; rr(g, x, 22, 52, gy - 22, 3); g.fill(); g.fillStyle = '#6b97a9'; g.fillRect(x, 22, 52, 5);
      g.fillStyle = '#c4452d'; g.beginPath(); g.moveTo(x - 4, 22); g.lineTo(x + 56, 22); g.lineTo(x + 48, 12); g.lineTo(x + 4, 12); g.fill();
      badge(g, x + 26, 36, label); if (warn) { g.fillStyle = '#ff3b5c'; g.beginPath(); g.arc(x + 46, 36, 6, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.font = '900 9px sans-serif'; g.textAlign = 'center'; g.fillText('!', x + 46, 37); g.textAlign = 'start'; }
    };
    // poros elevator ke bawah + kandang
    g.fillStyle = '#1d2530'; g.fillRect(24, gy, 30, H - gy);
    const cyc = 5.2 / sp, k = (t / cyc) % 1;
    let cy = k < 0.35 ? lerp(gy - 22, H + 6, ease(k / 0.35)) : k < 0.65 ? H + 20 : lerp(H + 6, gy - 22, ease((k - 0.65) / 0.35));
    const loaded = k > 0.5;
    tower(14, 'Lv ' + o.elev, o.limit === 'el');
    // pipa & corong
    g.strokeStyle = '#6a7d8a'; g.lineWidth = 4; g.beginPath(); g.moveTo(66, 42); g.lineTo(88, 42); g.lineTo(88, 50); g.stroke();
    g.fillStyle = '#c4452d'; g.beginPath(); g.moveTo(80, 50); g.lineTo(96, 50); g.lineTo(92, 55); g.lineTo(84, 55); g.fill();
    // kandang elevator (terlihat di jendela menara)
    g.save(); g.beginPath(); g.rect(24, 40, 32, gy - 40 + (H - gy)); g.clip();
    g.fillStyle = '#f0b84a'; rr(g, 28, cy, 24, 22, 4); g.fill(); g.strokeStyle = '#7a5a1e'; g.lineWidth = 1.6; rr(g, 28, cy, 24, 22, 4); g.stroke();
    person(g, 40, cy + 21, { s: 0.55, helm: '#2bb3a3', shirt: '#e8b83a', moving: 0, arm: 0.2 });
    if (loaded) { g.fillStyle = '#ffd23f'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(32 + i * 4, cy + 20 - (i % 2) * 2, 2, 0, TAU); g.fill(); } }
    g.restore();
    // bijih jatuh dari corong saat kandang di atas
    const pouring = k > 0.9 || k < 0.04;
    if (pouring && o.flow > 0) for (let i = 0; i < 6; i++) { const f = ((t * 3 * sp + i / 6) % 1); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(88 + Math.sin(i * 2 + t * 5) * 3, 55 + f * 22, 2, 0, TAU); g.fill(); }
    // gudang
    tower(292, 'Lv ' + o.ware, o.limit === 'wa');
    g.fillStyle = '#1b2430'; rr(g, 302, gy - 22, 22, 22, 3); g.fill();
    // pengangkut + gerobak
    const nT = clamp(1 + Math.floor(o.ware / 40), 1, 3), x0 = 92, x1 = 280;
    for (let i = 0; i < nT; i++) {
      const c2 = 6.4 / sp, ph = ((t / c2) + i / nT) % 1; let x, loadF, dir, mv = 1;
      if (ph < 0.12) { x = x0; loadF = ph / 0.12; dir = 1; mv = 0; }
      else if (ph < 0.55) { const q = (ph - 0.12) / 0.43; x = lerp(x0, x1, ease(q)); loadF = 1; dir = 1; }
      else if (ph < 0.62) { x = x1; loadF = 1 - (ph - 0.55) / 0.07; dir = 1; mv = 0; }
      else { const q = (ph - 0.62) / 0.38; x = lerp(x1, x0, ease(q)); loadF = 0; dir = -1; }
      const lf = o.flow > 0 ? loadF : 0;
      cart(g, x + dir * 18, gy + 3, lf, '#ffd23f');
      person(g, x, gy + 3, { dir, s: 0.95, helm: '#f08a24', shirt: '#e07a4a', moving: mv, walk: t * 8 * sp, arm: dir * 0.9, armB: dir * 0.9 });
    }
  }


  // ---- adegan pabrik (satu stasiun): pekerja merakit di meja, kotak berjalan di ban, pekerja lain mengangkut ke peti ----
  const FAC = [
    { wall: '#6a4a2e', wall2: '#4c3320', prod: '#d9a25f', shape: 'plank' }, { wall: '#4d5a6a', wall2: '#37414d', prod: '#b9c3cf', shape: 'bolt' },
    { wall: '#2f6678', wall2: '#204a58', prod: '#8fe3f2', shape: 'pane' }, { wall: '#5a4a2a', wall2: '#40351e', prod: '#d6d6d6', shape: 'gear' },
    { wall: '#3a4f6e', wall2: '#283850', prod: '#6bd36b', shape: 'chip' }, { wall: '#5a3060', wall2: '#3e2044', prod: '#ff7b5c', shape: 'rocket' },
  ];
  function product(g, x, y, kind, col, sc) {
    g.save(); g.translate(x, y); g.scale(sc, sc); g.fillStyle = col; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
    if (kind === 'plank') { g.fillRect(-7, -3, 14, 5); g.strokeRect(-7, -3, 14, 5); }
    else if (kind === 'bolt') { g.beginPath(); g.arc(0, -3, 4, 0, TAU); g.fill(); g.fillRect(-1.2, 0, 2.4, 6); }
    else if (kind === 'pane') { g.globalAlpha = .85; g.fillRect(-6, -8, 12, 12); g.globalAlpha = 1; g.strokeRect(-6, -8, 12, 12); }
    else if (kind === 'gear') { g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; g.lineTo(Math.cos(a) * 6.5, -3 + Math.sin(a) * 6.5); g.lineTo(Math.cos(a + 0.2) * 4.6, -3 + Math.sin(a + 0.2) * 4.6); } g.fill(); }
    else if (kind === 'chip') { g.fillRect(-6, -7, 12, 9); g.fillStyle = '#d4d4d4'; for (let i = -4; i <= 4; i += 4) { g.fillRect(i - .7, -9, 1.4, 2); g.fillRect(i - .7, 2, 1.4, 2); } }
    else { g.beginPath(); g.moveTo(0, -12); g.lineTo(4, 0); g.lineTo(-4, 0); g.fill(); g.fillStyle = '#fff'; g.fillRect(-1, -6, 2, 3); }
    g.restore();
  }
  // o: { k, level, manager, stored (0..1), boost, active }
  function drawStation(g, t, o) {
    const F = FAC[o.k % FAC.length], sp = o.boost ? 2 : 1, n = clamp(1 + Math.floor(o.level / 40), 1, 3), floorY = 90;
    let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, F.wall); gr.addColorStop(1, F.wall2); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.05)'; for (let x = 0; x < W; x += 30) g.fillRect(x, 0, 2, floorY);
    g.fillStyle = '#26303a'; g.fillRect(0, 8, W, 8); g.fillStyle = '#ffe9a0'; for (const x of [70, 180, 290]) { g.beginPath(); g.arc(x, 18, 3, 0, TAU); g.fill(); }
    g.fillStyle = '#c9c1b4'; g.fillRect(0, floorY, W, H - floorY); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, floorY, W, 3);
    // ban berjalan (kanan -> kiri) + kotak produk
    g.fillStyle = '#3a424a'; rr(g, 120, floorY - 12, 150, 11, 4); g.fill();
    g.strokeStyle = '#6b7783'; g.lineWidth = 1.4; for (let x = 124 - ((t * 22 * sp) % 10); x < 268; x += 10) { if (x > 120) { g.beginPath(); g.moveTo(x, floorY - 11); g.lineTo(x, floorY - 2); g.stroke(); } }
    for (let i = 0; i < 4; i++) { const px = 262 - (((t * 22 * sp) + i * 38) % 150); if (px > 124 && o.active) { g.fillStyle = '#b98b52'; g.fillRect(px - 6, floorY - 22, 12, 10); g.strokeStyle = '#7a5a30'; g.strokeRect(px - 6, floorY - 22, 12, 10); product(g, px, floorY - 20, F.shape, F.prod, 0.7); } }
    // meja kerja + mesin (kanan)
    g.fillStyle = '#7a8793'; rr(g, 276, floorY - 34, 70, 34, 4); g.fill(); g.fillStyle = '#56626e'; g.fillRect(276, floorY - 34, 70, 6);
    g.fillStyle = F.prod; g.globalAlpha = .9; product(g, 311, floorY - 38, F.shape, F.prod, 1.3); g.globalAlpha = 1;
    // peti tujuan + manajer
    const fill = Math.round(clamp(o.stored, 0, 1) * 6);
    g.fillStyle = '#9b7447'; rr(g, 18, floorY - 17, 32, 17, 2); g.fill(); g.strokeStyle = '#5e4527'; g.lineWidth = 1.4; g.strokeRect(18, floorY - 17, 32, 17);
    for (let i = 0; i < fill; i++) product(g, 24 + (i % 3) * 10, floorY - 18 - Math.floor(i / 3) * 5, F.shape, F.prod, 0.55);
    if (o.manager) person(g, 96, floorY, { dir: 1, s: 1.05, arm: 0.1 + Math.sin(t * 1.3) * 0.1, armB: -0.3, shirt: '#2a9d8f', suit: '#fff', hair: '#2d2d2d', pants: '#2b2f45' });
    // pekerja perakit (di meja) + pengangkut
    for (let i = 0; i < n; i++) {
      const cyc = Math.max(2, 4.4 - o.level / 90) / sp, ph = ((t / cyc) + i / n) % 1, col = { helm: null, shirt: ['#f08a24', '#4a7dff', '#e0486a'][i % 3], pants: '#3b4a63', hair: ['#4b2e1e', '#1f1f1f', '#a0522d'][i % 3] };
      let x, pose;
      if (!o.active) { x = 262 - i * 14; pose = { dir: 1, arm: 0.4 }; }
      else if (ph < 0.4) { x = 262 - i * 14; const sw = Math.sin((ph / 0.4) * TAU * 3); pose = { dir: 1, arm: 0.9 + sw * 0.8, tool: 'pick', toolRot: 0.9 };
        if (sw > 0.8) { g.fillStyle = '#ffe08a'; for (let c = 0; c < 4; c++) { g.fillRect(x + 24 + c * 3 + seeded(c + i) * 4, floorY - 26 - c * 3, 2, 2); } } }
      else if (ph < 0.68) { const k = (ph - 0.4) / 0.28; x = lerp(262 - i * 14, 62, ease(k)); pose = { dir: -1, arm: -0.8, walk: t * 9 * sp, moving: 1, sack: 0 }; product(g, x - 12, floorY - 24, F.shape, F.prod, 1); g.fillStyle = '#b98b52'; g.globalAlpha = .0; }
      else if (ph < 0.76) { x = 62; pose = { dir: -1, arm: -1.0, moving: 0 }; }
      else { const k = (ph - 0.76) / 0.24; x = lerp(62, 262 - i * 14, ease(k)); pose = { dir: 1, arm: 0.4, walk: t * 9 * sp, moving: 1 }; }
      person(g, x, floorY, Object.assign({ s: 1 }, col, pose));
    }
  }


  // ================= Tambang v2: lift menerus di sisi kiri =================
  // Jadwal lift: turun ke lapisan terdalam, lalu naik sambil berhenti & memuat di tiap lapisan, bongkar di permukaan.
  const liftCache = {};
  function liftPlan(n, sp) {
    const key = n + ':' + sp; if (liftCache[key]) return liftCache[key];
    const TR = 0.5 / sp, DW = 0.55 / sp, UN = 1.0 / sp, DESC = (0.7 + 0.42 * n) / sp, segs = []; let at = 0;
    segs.push({ t0: at, t1: at + DESC, from: -1, to: n - 1, kind: 'move', load0: 0 }); at += DESC;
    let load = 0;
    for (let r = n - 1; r >= 0; r--) {
      if (r < n - 1) { segs.push({ t0: at, t1: at + TR, from: r + 1, to: r, kind: 'move', load0: load }); at += TR; }
      segs.push({ t0: at, t1: at + DW, from: r, to: r, kind: 'load', row: r, load0: load }); at += DW; load++;
    }
    segs.push({ t0: at, t1: at + TR * 1.5, from: 0, to: -1, kind: 'move', load0: load }); at += TR * 1.5;
    segs.push({ t0: at, t1: at + UN, from: -1, to: -1, kind: 'unload', load0: load }); at += UN;
    return (liftCache[key] = { segs, total: at, n });
  }
  function liftState(t, n, sp) {
    n = Math.max(1, n); const P = liftPlan(n, sp || 1), tt = t % P.total;
    for (const sg of P.segs) if (tt < sg.t1) {
      const k = clamp((tt - sg.t0) / (sg.t1 - sg.t0), 0, 1), e = sg.kind === 'move' ? ease(k) : k;
      const pos = lerp(sg.from, sg.to, e);
      const load = sg.kind === 'load' ? sg.load0 + k : sg.kind === 'unload' ? sg.load0 * (1 - k) : sg.load0;
      return { pos, load, kind: sg.kind, row: sg.row, k, n, full: P.n };
    }
    return { pos: -1, load: 0, kind: 'move', k: 0, n };
  }

  function mineShaft(g, t, o) {
    const L = LAYER[o.k % LAYER.length], sp = o.boost ? 2 : 1, nW = clamp(1 + Math.floor(o.level / 30), 1, 3), floorY = 88;
    const ls = liftState(t, o.nRows || 1, sp);
    let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, L.rock); gr.addColorStop(1, L.rock2); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // retakan & kerikil latar
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(0,0,0,.10)'; g.beginPath(); g.arc(seeded(i + o.k * 31) * W, seeded(i * 7 + o.k) * H, 1 + seeded(i) * 2.2, 0, TAU); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.30)'; rr(g, 52, 8, 214, floorY - 6, 20); g.fill();                              // lorong
    g.fillStyle = 'rgba(255,226,150,.12)'; g.beginPath(); g.moveTo(150, 6); g.lineTo(112, floorY); g.lineTo(190, floorY); g.fill();
    g.fillStyle = '#8b6a43'; for (const x of [112, 178, 244]) { g.fillRect(x, 8, 5, floorY - 8); } g.fillRect(56, 8, 208, 5);
    g.fillStyle = '#ffe9a0'; g.beginPath(); g.arc(150, 18, 3, 0, TAU); g.fill(); g.strokeStyle = '#444'; g.lineWidth = 1; g.beginPath(); g.moveTo(150, 13); g.lineTo(150, 15); g.stroke();
    g.fillStyle = '#3a2a1e'; g.fillRect(0, floorY, W, H - floorY); g.fillStyle = '#6b4c33'; g.fillRect(52, floorY, W - 52, 3);
    // dinding bijih
    g.fillStyle = L.rock2; g.beginPath(); g.moveTo(266, 4); g.lineTo(W, 0); g.lineTo(W, floorY); g.lineTo(254, floorY); g.fill();
    for (let i = 0; i < 20; i++) { const px = 272 + seeded(i + o.k * 9) * 80, py = 10 + seeded(i * 3 + o.k) * 72; g.fillStyle = L.ore; g.beginPath(); g.moveTo(px, py - 4); g.lineTo(px + 4, py); g.lineTo(px, py + 4); g.lineTo(px - 4, py); g.fill(); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(px - 1, py - 2, 2, 2); }
    // peti penampung di samping lift
    const ore = L.ore === '#2e2a2a' ? '#6a6a6a' : L.ore, fillN = Math.round(clamp(o.stored, 0, 1) * 12);
    crate(g, 78, floorY, fillN ? { n: fillN, c: ore } : 0);
    // bijih berpindah dari peti ke lift saat lift memuat di lapisan ini
    if (ls.kind === 'load' && ls.row === o.idx) for (let i = 0; i < 5; i++) { const f = clamp(ls.k * 1.4 - i * 0.12, 0, 1); if (f > 0 && f < 1) { g.fillStyle = ore; g.beginPath(); g.arc(lerp(68, 44, f), floorY - 18 - Math.sin(f * Math.PI) * 10, 2.2, 0, TAU); g.fill(); } }
    if (o.manager) person(g, 136, floorY, { dir: -1, s: 1.05, arm: 0.15 + Math.sin(t * 1.4) * 0.12, armB: -0.2, shirt: '#7c4dff', suit: '#fff', hair: '#cfd3da', skin: '#efc3a0', pants: '#2b2f45' });
    for (let i = 0; i < nW; i++) {
      const cyc = Math.max(1.8, 4.4 - o.level / 70) / sp, ph = ((t / cyc) + i / nW) % 1, digX = 250 - i * 14, dropX = 100;
      let x, pose; const common = { s: 1, helm: HELM[o.k % HELM.length], shirt: ['#e8b83a', '#e07a4a', '#5cb0ff'][i % 3], pants: '#3b4a63' };
      if (!o.active) { x = digX; pose = { dir: 1, arm: 0.5, tool: 'pick', toolRot: 0.2 }; }
      else if (ph < 0.42) {
        x = digX; const sw = Math.sin((ph / 0.42) * TAU * 3 + i);
        pose = { dir: 1, arm: 0.9 + sw * 0.9, tool: o.k >= 3 ? 'drill' : 'pick', toolRot: o.k >= 3 ? 1.1 : 0.6, moving: 0, sack: 0 };
        const f = ((ph / 0.42) * 3 + i * 0.3) % 1;
        for (let c = 0; c < 4; c++) { const a = -0.9 + c * 0.5, v = 22 + seeded(c + i) * 14, px = digX + 20 + Math.cos(a) * v * f, py = floorY - 14 + Math.sin(a) * v * f + 60 * f * f; g.fillStyle = c % 2 ? ore : '#a58863'; g.globalAlpha = 1 - f; g.fillRect(px, py, 2.4, 2.4); g.globalAlpha = 1; }
      } else if (ph < 0.7) { const k = (ph - 0.42) / 0.28; x = lerp(digX, dropX, ease(k)); pose = { dir: -1, arm: -0.6, walk: t * 9 * sp, moving: 1, sack: 1 }; }
      else if (ph < 0.78) { const k = (ph - 0.7) / 0.08; x = dropX; pose = { dir: -1, arm: -1.2 + k * 1.2, sack: 1 - k };
        g.fillStyle = '#a9794a'; g.beginPath(); g.arc(lerp(x - 6, 78, k), floorY - 24 - Math.sin(k * Math.PI) * 14 + k * 10, 5, 0, TAU); g.fill(); }
      else { const k = (ph - 0.78) / 0.22; x = lerp(dropX, digX, ease(k)); pose = { dir: 1, arm: 0.5, walk: t * 9 * sp, moving: 1, tool: 'pick', toolRot: 0.3, sack: 0 }; }
      person(g, x, floorY, Object.assign(common, pose));
    }
  }

  // Permukaan: awan, gunung, pohon, menara lift (kiri), gudang (kanan), gerobak
  function mineSurface(g, t, o) {
    const gy = 84, sp = o.boost ? 1.6 : 1, ls = liftState(t, o.nRows || 1, o.boost ? 2 : 1);
    let gr = g.createLinearGradient(0, 0, 0, gy); gr.addColorStop(0, '#58b0ff'); gr.addColorStop(1, '#d6efff'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.9)'; for (let i = 0; i < 3; i++) { const cx = ((t * (4 + i * 2) + i * 130) % (W + 80)) - 40, cy = 18 + i * 14; g.beginPath(); g.arc(cx, cy, 8, 0, TAU); g.arc(cx + 10, cy - 3, 10, 0, TAU); g.arc(cx + 21, cy, 7, 0, TAU); g.fill(); }
    g.fillStyle = '#9fc2dc'; g.beginPath(); g.moveTo(90, gy); g.lineTo(150, 34); g.lineTo(215, gy); g.fill(); g.fillStyle = '#eaf6ff'; g.beginPath(); g.moveTo(135, 50); g.lineTo(150, 34); g.lineTo(165, 50); g.lineTo(156, 46); g.lineTo(148, 52); g.fill();
    g.fillStyle = '#b4d2e8'; g.beginPath(); g.moveTo(170, gy); g.lineTo(235, 44); g.lineTo(300, gy); g.fill();
    for (const x of [118, 128, 214, 226, 262]) { g.fillStyle = '#2f7d3a'; g.beginPath(); g.moveTo(x, gy); g.lineTo(x + 6, gy - 20); g.lineTo(x + 12, gy); g.fill(); g.fillStyle = '#6b4a2a'; g.fillRect(x + 5, gy - 2, 2, 3); }
    g.fillStyle = '#4fb04a'; g.fillRect(0, gy, W, 9); g.fillStyle = '#3e9a3a'; g.fillRect(0, gy, W, 2); g.fillStyle = '#7a5236'; g.fillRect(0, gy + 9, W, H - gy - 9);
    for (let i = 0; i < 20; i++) { g.fillStyle = 'rgba(0,0,0,.15)'; g.beginPath(); g.arc(60 + seeded(i) * 300, gy + 14 + seeded(i + 40) * 8, 2, 0, TAU); g.fill(); }
    // menara lift
    g.fillStyle = '#4a6f82'; rr(g, 4, 18, 54, gy - 18, 3); g.fill(); g.fillStyle = '#6a97aa'; g.fillRect(4, 18, 54, 5);
    g.fillStyle = '#c4452d'; g.beginPath(); g.moveTo(0, 18); g.lineTo(62, 18); g.lineTo(54, 6); g.lineTo(8, 6); g.fill();
    g.fillStyle = '#10171f'; rr(g, 12, gy - 36, 38, 36, 4); g.fill();                              // pintu lift
    // roda kabel: searah jarum jam saat lift turun, berlawanan saat naik, diam saat lift berhenti
    g.save(); g.translate(31, 36); g.rotate(ls.pos * 3.4); g.strokeStyle = '#d0d8de'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.moveTo(-8, 0); g.lineTo(8, 0); g.moveTo(0, -8); g.lineTo(0, 8); g.stroke(); g.restore();
    badge(g, 31, 52, 'Lv ' + o.elev); if (o.limit === 'el') { g.fillStyle = '#ff3b5c'; g.beginPath(); g.arc(54, 52, 6, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.font = '900 9px sans-serif'; g.textAlign = 'center'; g.fillText('!', 54, 53); g.textAlign = 'start'; }
    // pipa curah dari menara ke gerobak
    g.strokeStyle = '#6a7d8a'; g.lineWidth = 5; g.beginPath(); g.moveTo(58, 34); g.lineTo(96, 34); g.lineTo(96, 48); g.stroke();
    g.fillStyle = '#c4452d'; g.beginPath(); g.moveTo(88, 48); g.lineTo(104, 48); g.lineTo(100, 54); g.lineTo(92, 54); g.fill();
    const pouring = ls.kind === 'unload' && ls.load > 0.05;
    if (pouring && o.flow > 0) for (let i = 0; i < 7; i++) { const f = ((t * 3.4 * sp + i / 7) % 1); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(96 + Math.sin(i * 2.1 + t * 5) * 3, 54 + f * 24, 2.1, 0, TAU); g.fill(); }
    // gudang
    g.fillStyle = '#4a6f82'; rr(g, 296, 18, 58, gy - 18, 3); g.fill(); g.fillStyle = '#6a97aa'; g.fillRect(296, 18, 58, 5);
    g.fillStyle = '#c4452d'; g.beginPath(); g.moveTo(292, 18); g.lineTo(358, 18); g.lineTo(350, 6); g.lineTo(300, 6); g.fill();
    g.fillStyle = '#10171f'; rr(g, 308, gy - 28, 34, 28, 3); g.fill(); g.fillStyle = 'rgba(255,210,63,.25)'; rr(g, 310, gy - 26, 30, 24, 3); g.fill();
    badge(g, 325, 44, 'Lv ' + o.ware); if (o.limit === 'wa') { g.fillStyle = '#ff3b5c'; g.beginPath(); g.arc(348, 44, 6, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.font = '900 9px sans-serif'; g.textAlign = 'center'; g.fillText('!', 348, 45); g.textAlign = 'start'; }
    // pengangkut + gerobak
    const nT = clamp(1 + Math.floor(o.ware / 40), 1, 3), x0 = 98, x1 = 296;
    for (let i = 0; i < nT; i++) {
      const c2 = 6.6 / sp, ph = ((t / c2) + i / nT) % 1; let x, loadF, dir, mv = 1;
      if (ph < 0.12) { x = x0; loadF = ph / 0.12; dir = 1; mv = 0; }
      else if (ph < 0.55) { const q = (ph - 0.12) / 0.43; x = lerp(x0, x1, ease(q)); loadF = 1; dir = 1; }
      else if (ph < 0.62) { x = x1; loadF = 1 - (ph - 0.55) / 0.07; dir = 1; mv = 0; }
      else { const q = (ph - 0.62) / 0.38; x = lerp(x1, x0, ease(q)); loadF = 0; dir = -1; }
      cart(g, x + dir * 18, gy + 3, o.flow > 0 ? loadF : 0, '#ffd23f');
      person(g, x, gy + 3, { dir, s: 0.95, helm: '#f08a24', shirt: '#e07a4a', moving: mv, walk: t * 8 * sp, arm: dir * 0.9, armB: dir * 0.9 });
    }
  }

  // Lapisan lift: satu kanvas tinggi di sisi kiri; stops = posisi y (px) lantai: [permukaan, lapisan0, lapisan1, ...]
  function mineLift(g, t, o) {
    const sc = o.sc, n = o.stops.length - 1, ls = liftState(t, n, o.boost ? 2 : 1);
    g.save(); g.scale(sc, sc);
    const y = (px) => px / sc, top = y(o.stops[0]), bot = o.h / sc;
    // poros
    g.fillStyle = '#0f151c'; g.fillRect(10, top, 40, bot - top);
    g.strokeStyle = '#3d4b58'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, top); g.lineTo(14, bot); g.moveTo(46, top); g.lineTo(46, bot); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; for (let yy = top; yy < bot; yy += 9) { g.beginPath(); g.moveTo(14, yy); g.lineTo(46, yy); g.stroke(); }
    // peron & lampu tiap lapisan
    for (let i = 1; i < o.stops.length; i++) { const fy = y(o.stops[i]); g.fillStyle = '#566472'; g.fillRect(8, fy, 44, 3); const act = ls.kind === 'load' && ls.row === i - 1; g.fillStyle = act ? '#6ee08a' : '#c8a64a'; g.beginPath(); g.arc(54, fy - 18, 2.6, 0, TAU); g.fill(); }
    // posisi kandang (interpolasi antar peron)
    const idx = ls.pos, a = Math.floor(idx), b = Math.min(n - 1, Math.ceil(idx)), kf = idx - a;
    const ya = y(o.stops[a + 1]), yb = y(o.stops[b + 1]), cyb = lerp(ya, yb, a === b ? 0 : kf);   // y lantai di bawah kandang
    // kabel
    g.strokeStyle = '#98a4ad'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(30, y(o.stops[0]) - 46); g.lineTo(30, cyb - 30); g.stroke();
    // kandang
    g.fillStyle = '#f0b84a'; rr(g, 15, cyb - 29, 30, 28, 4); g.fill(); g.fillStyle = 'rgba(0,0,0,.35)'; rr(g, 18, cyb - 24, 24, 21, 2); g.fill();
    g.strokeStyle = '#8a6420'; g.lineWidth = 1.6; rr(g, 15, cyb - 29, 30, 28, 4); g.stroke();
    const frac = n ? ls.load / n : 0, oreN = Math.round(frac * 12);
    g.fillStyle = '#ffd23f'; for (let i = 0; i < oreN; i++) { g.beginPath(); g.arc(21 + (i % 5) * 4.4, cyb - 5 - Math.floor(i / 5) * 4, 2.1, 0, TAU); g.fill(); }
    person(g, 30, cyb - 3, { s: 0.55, helm: '#2bb3a3', shirt: '#e8b83a', moving: 0, arm: 0.25 + Math.sin(t * 3) * 0.1 });
    g.fillStyle = '#f0b84a'; g.fillRect(15, cyb - 29, 30, 3);
    g.restore();
  }

  // ---- pengatur animasi: satu loop untuk semua kanvas yang terlihat ----
  const items = new Set(); let raf = 0, last = 0, still = false;
  function add(canvas, kind, getOpts) {
    const it = { canvas, kind, getOpts, g: canvas.getContext('2d'), vis: true };
    if ('IntersectionObserver' in window) { const io = new IntersectionObserver((e) => { it.vis = e[0].isIntersecting; }, { threshold: 0 }); io.observe(canvas); it.io = io; }
    items.add(it); start(); return it;
  }
  function remove(it) { if (it.io) it.io.disconnect(); items.delete(it); }
  function clear() { items.forEach((i) => i.io && i.io.disconnect()); items.clear(); }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const lite = document.documentElement.classList.contains('lite') || document.documentElement.classList.contains('datasaver');
    if (document.hidden || now - last < (lite ? 120 : 33)) return;
    last = now; const t = now / 1000;
    items.forEach((it) => {
      if (!it.vis || !it.canvas.isConnected) return;
      const c = it.canvas, dpr = Math.min(2, window.devicePixelRatio || 1), cw = c.clientWidth;
      if (!cw) return;
      const g = it.g, T = lite ? 0 : t;
      if (it.kind === 'lift') {
        const ch = c.clientHeight, pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
        if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
        const o = it.getOpts(); o.sc = (o.mineW || cw * 360 / 56) / 360; o.h = ch;
        try { mineLift(g, T, o); } catch (e) { /* abaikan */ } return;
      }
      const pw = Math.round(cw * dpr), ph = Math.round(cw * (H / W) * dpr);
      if (c.width !== pw) { c.width = pw; c.height = ph; }
      g.setTransform(pw / W, 0, 0, pw / W, 0, 0);
      g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
      const fn = { surface: drawSurface, station: drawStation, mshaft: mineShaft, msurface: mineSurface }[it.kind] || drawShaft;
      try { fn(g, T, it.getOpts()); } catch (e) { /* abaikan */ }
      g.restore();
    });
  }
  function start() { if (!raf) raf = requestAnimationFrame(frame); }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  root.MineArt = { mineShaft, mineSurface, mineLift, liftState, W, H, add, remove, clear, stop, drawShaft, drawSurface, drawStation, person };
})(typeof self !== 'undefined' ? self : this);
