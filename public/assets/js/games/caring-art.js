// Caring Animals: seluruh gambar (ruangan, hewan, properti, efek) digambar dengan canvas. Semua desain orisinal.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.CaringArt = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TAU = Math.PI * 2, W = 300, H = 330, FLOOR = 292;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const seeded = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const SCALE = [0.8, 0.9, 1, 1.08];
  // warna bulu [badan, perut, bayangan/telinga dalam, bercak]
  const COLORS = {
    cat: [['#f0a458', '#fff0d9', '#e08a8a', '#c9782f'], ['#8f9cab', '#eaf0f4', '#e59aa8', '#6b7885'], ['#3d3a4b', '#8e8aa3', '#d98aa3', '#26232f']],
    dog: [['#c99663', '#f6e3c8', '#a87644', '#8a5a30'], ['#f0e6d6', '#ffffff', '#d4b896', '#c9a47a'], ['#5b4a43', '#cdb9a8', '#42352f', '#3a2d28']],
    rabbit: [['#f4eee6', '#ffffff', '#f2a9b8', '#d8cbbd'], ['#b9a28b', '#f1e6da', '#eaa0ae', '#977f69'], ['#9aa5b8', '#e6ebf3', '#eaa0b4', '#7d889c']],
    duck: [['#ffd84a', '#fff3b8', '#f59a2e', '#e8b92a'], ['#ffffff', '#f2f2f2', '#f59a2e', '#dcdcdc'], ['#7cc6e6', '#dcf2fb', '#f59a2e', '#5aa9cc']],
    hamster: [['#e7b27a', '#fff2e0', '#f0a0a0', '#c98b52'], ['#d8d1c8', '#ffffff', '#f0a0a0', '#b5ada3'], ['#a9744a', '#f0d8bd', '#e49a9a', '#855530']],
  };
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function ell(g, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, TAU); }
  function star(g, x, y, r, col, a) { g.save(); g.globalAlpha = a == null ? 1 : a; g.fillStyle = col; g.beginPath(); for (let i = 0; i < 8; i++) { const rad = i % 2 ? r * 0.28 : r, an = i * Math.PI / 4 - Math.PI / 2; g.lineTo(x + Math.cos(an) * rad, y + Math.sin(an) * rad); } g.closePath(); g.fill(); g.restore(); }
  function heart(g, x, y, s, col, a) { g.save(); g.globalAlpha = a == null ? 1 : a; g.translate(x, y); g.scale(s, s); g.fillStyle = col; g.beginPath(); g.moveTo(0, 4); g.bezierCurveTo(-9, -3, -5, -10, 0, -5); g.bezierCurveTo(5, -10, 9, -3, 0, 4); g.fill(); g.restore(); }

  // ---------- ikon kebutuhan (vektor) ----------
  function icon(g, kind, x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, s); g.lineCap = 'round'; g.lineJoin = 'round';
    if (kind === 'eat') {   // ikan
      g.fillStyle = '#5db7e8'; ell(g, -2, 0, 13, 8); g.fill();
      g.beginPath(); g.moveTo(9, 0); g.lineTo(18, -8); g.lineTo(18, 8); g.closePath(); g.fill();
      g.fillStyle = '#fff'; ell(g, -8, -2, 2.6, 2.6); g.fill(); g.fillStyle = '#1b2a3a'; ell(g, -8, -2, 1.2, 1.2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(1, -5); g.quadraticCurveTo(4, 0, 1, 5); g.stroke();
    } else if (kind === 'play') {   // bola
      g.fillStyle = '#ff6b6b'; ell(g, 0, 0, 13, 13); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 2.2; g.beginPath(); g.arc(-13, 0, 11, -0.9, 0.9); g.stroke(); g.beginPath(); g.arc(13, 0, 11, Math.PI - 0.9, Math.PI + 0.9); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.55)'; ell(g, -4, -5, 3.4, 2.2, -0.6); g.fill();
    } else if (kind === 'wash') {   // sabun + gelembung
      g.fillStyle = '#7ee0c3'; rr(g, -11, -2, 22, 13, 4); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1.6; for (const b of [[-6, -9, 5], [5, -12, 4], [10, -5, 3]]) { ell(g, b[0], b[1], b[2], b[2]); g.stroke(); }
    } else {   // tidur: bulan sabit + z
      g.fillStyle = '#ffd86b'; g.beginPath(); g.arc(-2, 0, 12, 0.55, TAU - 0.55); g.arc(4, 0, 9.5, TAU - 0.9, 0.9, true); g.closePath(); g.fill();
      g.strokeStyle = '#7c6bd6'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(8, -12); g.lineTo(15, -12); g.lineTo(8, -5); g.lineTo(15, -5); g.stroke();
    }
    g.restore();
  }

  // ---------- ruangan ----------
  function room(g, t, hour, hasLamp) {
    const night = hour >= 18 || hour < 5, dusk = (hour >= 17 && hour < 19) || (hour >= 5 && hour < 7);
    const wall = g.createLinearGradient(0, 0, 0, FLOOR);
    if (night) { wall.addColorStop(0, '#2a2f55'); wall.addColorStop(1, '#3b3f6b'); } else if (dusk) { wall.addColorStop(0, '#ffd2a8'); wall.addColorStop(1, '#ffb88a'); } else { wall.addColorStop(0, '#ffe9c9'); wall.addColorStop(1, '#ffd6a0'); }
    g.fillStyle = wall; g.fillRect(0, 0, W, FLOOR);
    g.fillStyle = night ? 'rgba(255,255,255,.04)' : 'rgba(255,255,255,.22)'; for (let x = 10; x < W; x += 38) g.fillRect(x, 0, 14, FLOOR);   // motif garis dinding
    // lantai kayu
    const fl = g.createLinearGradient(0, FLOOR - 10, 0, H); fl.addColorStop(0, night ? '#6a4b3a' : '#c98f5a'); fl.addColorStop(1, night ? '#4d352a' : '#a86f3f'); g.fillStyle = fl; g.fillRect(0, FLOOR - 10, W, H - FLOOR + 10);
    g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, FLOOR - 10, W, 4);
    g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = 1; for (let i = 0; i < 4; i++) { const y = FLOOR + 6 + i * 11; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    for (let i = 0; i < 9; i++) { const x = ((i * 53) % W), y0 = FLOOR - 4 + (i % 4) * 11; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + 11); g.stroke(); }
    // karpet
    g.fillStyle = night ? '#7b4f7a' : '#e5748a'; ell(g, 150, FLOOR + 14, 112, 20); g.fill(); g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; ell(g, 150, FLOOR + 14, 100, 15); g.stroke();
    // jendela
    g.save(); g.translate(26, 26);
    g.fillStyle = night ? '#101637' : dusk ? '#ffb18a' : '#8fd0ff'; rr(g, 0, 0, 92, 84, 8); g.fill();
    g.save(); rr(g, 0, 0, 92, 84, 8); g.clip();
    if (night) { for (let i = 0; i < 9; i++) { const tw = 0.5 + 0.5 * Math.sin(t * 2 + i * 1.7); star(g, 8 + seeded(i) * 76, 8 + seeded(i + 9) * 60, 1.6 + tw * 1.4, '#fff7c4', 0.5 + tw * 0.5); } g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(66, 24, 11, 0, TAU); g.fill(); g.fillStyle = '#101637'; g.beginPath(); g.arc(71, 21, 10, 0, TAU); g.fill(); }
    else { g.fillStyle = dusk ? '#ffe27a' : '#fff2a0'; g.beginPath(); g.arc(66, 24, 11, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,255,255,.95)'; for (let i = 0; i < 2; i++) { const cx = ((t * (5 + i * 3) + i * 60) % 130) - 20; g.beginPath(); g.arc(cx, 34 + i * 18, 9, 0, TAU); g.arc(cx + 11, 31 + i * 18, 11, 0, TAU); g.arc(cx + 23, 34 + i * 18, 8, 0, TAU); g.fill(); } g.fillStyle = '#7ccf6a'; g.fillRect(0, 66, 92, 18); }
    g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 5; rr(g, 0, 0, 92, 84, 8); g.stroke(); g.lineWidth = 3; g.beginPath(); g.moveTo(46, 0); g.lineTo(46, 84); g.moveTo(0, 42); g.lineTo(92, 42); g.stroke();
    g.fillStyle = night ? '#6b5a8f' : '#ff9eb0'; g.beginPath(); g.moveTo(-4, -4); g.lineTo(18, -4); g.quadraticCurveTo(10, 40, 18, 88); g.lineTo(-4, 88); g.fill(); g.beginPath(); g.moveTo(96, -4); g.lineTo(74, -4); g.quadraticCurveTo(82, 40, 74, 88); g.lineTo(96, 88); g.fill();
    g.restore();
    // lampu & pot tanaman
    g.fillStyle = '#6b4a2f'; g.fillRect(266, FLOOR - 58, 4, 58); g.fillStyle = night || hasLamp ? '#ffe9a0' : '#f4d98c'; g.beginPath(); g.moveTo(252, FLOOR - 58); g.lineTo(284, FLOOR - 58); g.lineTo(276, FLOOR - 82); g.lineTo(260, FLOOR - 82); g.closePath(); g.fill();
    if (night) { const gl = g.createRadialGradient(268, FLOOR - 70, 4, 268, FLOOR - 70, 70); gl.addColorStop(0, 'rgba(255,230,150,.45)'); gl.addColorStop(1, 'rgba(255,230,150,0)'); g.fillStyle = gl; g.fillRect(190, FLOOR - 140, 110, 140); }
    g.fillStyle = '#c0704a'; g.beginPath(); g.moveTo(130, 60); g.lineTo(166, 60); g.lineTo(160, 80); g.lineTo(136, 80); g.closePath(); g.fill();
    g.strokeStyle = '#4caf6a'; g.lineWidth = 3; g.lineCap = 'round'; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(148, 60); g.quadraticCurveTo(148 + i * 10, 42 + Math.abs(i) * 4, 148 + i * 15 + Math.sin(t + i) * 1.5, 36 + Math.abs(i) * 8); g.stroke(); }
  }

  // ---------- properti ----------
  function bowl(g, x, y, s, food, hot, t) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (hot) { g.fillStyle = 'rgba(255,230,120,' + (0.28 + 0.18 * Math.sin(t * 6)) + ')'; ell(g, 0, -8, 40, 22); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.18)'; ell(g, 0, 2, 32, 7); g.fill();
    g.fillStyle = '#e8645c'; g.beginPath(); g.moveTo(-30, -16); g.lineTo(30, -16); g.quadraticCurveTo(26, 2, 0, 2); g.quadraticCurveTo(-26, 2, -30, -16); g.fill();
    g.fillStyle = '#ffd1ca'; ell(g, 0, -16, 30, 7); g.fill();
    if (food > 0) { g.fillStyle = '#b5762f'; for (let i = 0; i < 7; i++) { ell(g, -18 + i * 6 + (i % 2) * 2, -19 - (i % 3) * 2, 3.2, 2.4, i); g.fill(); } }
    g.fillStyle = '#fff'; g.font = '700 9px sans-serif'; g.textAlign = 'center'; g.fillText('\u25CF', 0, -14);
    g.restore();
  }
  function ball(g, x, y, r, rot) {
    g.save(); g.translate(x, y); g.rotate(rot || 0);
    g.fillStyle = '#ff6b6b'; ell(g, 0, 0, r, r); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.17; g.beginPath(); g.arc(-r, 0, r * 0.84, -0.9, 0.9); g.stroke(); g.beginPath(); g.arc(r, 0, r * 0.84, Math.PI - 0.9, Math.PI + 0.9); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.5)'; ell(g, -r * 0.3, -r * 0.4, r * 0.28, r * 0.18, -0.6); g.fill();
    g.restore();
  }
  function bed(g, x, y, s, hot, t) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (hot) { g.fillStyle = 'rgba(160,190,255,' + (0.28 + 0.18 * Math.sin(t * 6)) + ')'; ell(g, 0, -10, 56, 26); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,.16)'; ell(g, 0, 2, 50, 8); g.fill();
    g.fillStyle = '#7c6bd6'; rr(g, -46, -24, 92, 26, 13); g.fill();
    g.fillStyle = '#a99cf0'; ell(g, 0, -22, 40, 9); g.fill();
    g.fillStyle = '#fff'; rr(g, -42, -32, 30, 14, 7); g.fill(); g.strokeStyle = 'rgba(124,107,214,.5)'; g.lineWidth = 1.2; rr(g, -42, -32, 30, 14, 7); g.stroke();
    g.restore();
  }
  function tub(g, x, y, s, front) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (!front) { g.fillStyle = '#9fd6f5'; ell(g, 0, -8, 70, 16); g.fill(); g.fillStyle = '#c9ecfb'; ell(g, 0, -10, 62, 11); g.fill(); }
    else {
      g.fillStyle = '#7cc3ec'; g.beginPath(); g.moveTo(-70, -10); g.lineTo(70, -10); g.quadraticCurveTo(62, 22, 0, 22); g.quadraticCurveTo(-62, 22, -70, -10); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(-60, -4); g.quadraticCurveTo(-50, 14, -20, 16); g.lineTo(-30, 6); g.closePath(); g.fill();
      g.fillStyle = '#fff'; for (let i = -3; i <= 3; i++) { ell(g, i * 20, -11 + Math.sin(i) * 2, 11, 6); g.fill(); }
    }
    g.restore();
  }

  // ---------- hewan ----------
  function eyes(g, kind, o) {
    const ex = 17, ey = -114;
    for (const sx of [-1, 1]) {
      g.save(); g.translate(sx * ex, ey);
      if (kind === 'sleep' || kind === 'happy' || kind === 'chew') {
        g.strokeStyle = '#2b2230'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath();
        if (kind === 'sleep') { g.arc(0, -2, 6.5, 0.15 * Math.PI, 0.85 * Math.PI); } else { g.arc(0, 3, 6.5, 1.15 * Math.PI, 1.85 * Math.PI); }
        g.stroke();
      } else {
        const blink = o.blink, sad = kind === 'sad', big = kind === 'want' || kind === 'worry';
        g.fillStyle = '#2b2230'; ell(g, o.look * 2.2, 0, big ? 7.2 : 6.2, (big ? 8.6 : 7.4) * blink); g.fill();
        if (blink > 0.4) { g.fillStyle = '#fff'; ell(g, o.look * 2.2 - 2.2, -2.8, 2.5, 2.5); g.fill(); ell(g, o.look * 2.2 + 2, 2.2, 1.2, 1.2); g.fill(); }
        if (sad || kind === 'worry') { g.strokeStyle = '#2b2230'; g.lineWidth = 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(sx * 9, -13); g.lineTo(-sx * 9, -18 - (sad ? 2 : 0)); g.stroke(); g.moveTo(0, 0); }
        if (sad) { g.fillStyle = 'rgba(120,200,255,.9)'; const k = (o.tm * 1.2 + (sx > 0 ? 0.4 : 0)) % 1; ell(g, sx * 3, 10 + k * 16, 2.4, 3.4); g.fill(); }
      }
      g.restore();
    }
  }
  function ears(g, a, col, o) {
    const c = COLORS[a][col], wig = Math.sin(o.tm * 3) * 0.04 + o.earDrop;
    if (a === 'cat') {
      for (const sx of [-1, 1]) { g.save(); g.scale(sx, 1); g.rotate(sx * wig * 0.6);
        g.fillStyle = c[0]; g.beginPath(); g.moveTo(10, -146); g.quadraticCurveTo(40, -150, 46, -178); g.quadraticCurveTo(48, -152, 52, -128); g.closePath(); g.fill();
        g.fillStyle = c[2]; g.beginPath(); g.moveTo(22, -144); g.quadraticCurveTo(38, -148, 44, -168); g.quadraticCurveTo(44, -150, 46, -136); g.closePath(); g.fill(); g.restore(); }
    } else if (a === 'dog') {
      for (const sx of [-1, 1]) { g.save(); g.translate(sx * 46, -128); g.rotate(sx * (0.35 + wig * 2 + o.earDrop * 2)); g.fillStyle = c[2]; ell(g, 0, 14, 15, 30); g.fill(); g.restore(); }
    } else if (a === 'rabbit') {
      for (const sx of [-1, 1]) { g.save(); g.translate(sx * 17, -148); g.rotate(sx * (0.12 + wig * 2 + o.earDrop * 6)); g.fillStyle = c[0]; ell(g, 0, -34, 13, 38); g.fill(); g.fillStyle = c[2]; ell(g, 0, -32, 6.5, 28); g.fill(); g.restore(); }
    } else if (a === 'hamster') {
      for (const sx of [-1, 1]) { g.fillStyle = c[0]; ell(g, sx * 34, -146, 13, 13); g.fill(); g.fillStyle = c[2]; ell(g, sx * 34, -146, 7, 7); g.fill(); }
    } else {   // bebek: jambul
      g.strokeStyle = c[3]; g.lineWidth = 3; g.lineCap = 'round'; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * 5, -152); g.quadraticCurveTo(i * 9 + Math.sin(o.tm * 4 + i) * 2, -164, i * 12, -170); g.stroke(); }
    }
  }
  function pet(g, t, o) {
    const a = o.animal, col = clamp(o.color | 0, 0, 2), c = COLORS[a][col], sc = SCALE[clamp(o.stage | 0, 0, 3)];
    const st = o.pose, k = o.k;   // st: idle|happy|miss|eat|play|wash|sleep ; k: detik sejak pose dimulai
    const sleeping = st === 'sleep', imp = o.urgency;
    let hop = 0, shx = 0, tilt = 0, squash = 1, headDip = 0, bodyDrop = 0;
    if (st === 'happy') hop = -Math.abs(Math.sin(k * 9)) * 24 * clamp(1 - k / 0.7, 0, 1);
    if (st === 'play') hop = -Math.abs(Math.sin(k * 7)) * 20;
    if (st === 'miss') { shx = Math.sin(k * 40) * 6 * clamp(1 - k / 0.6, 0, 1); tilt = 0.04; }
    if (st === 'eat') headDip = (Math.sin(k * 14) * 0.5 + 0.5) * 16 + 8;
    if (st === 'wash') shx = Math.sin(k * 16) * 2.5;
    if (sleeping) { bodyDrop = 8; squash = 1 + Math.sin(t * 2.2) * 0.02; }
    const breathe = Math.sin(t * 2.2) * (sleeping ? 2 : 1.4);
    g.save();
    g.fillStyle = 'rgba(0,0,0,.2)'; ell(g, o.x, FLOOR + 2, 58 * sc * (1 + hop / 160), 9 * sc); g.fill();
    g.translate(o.x + shx, FLOOR + hop + bodyDrop); g.scale(sc, sc * squash); g.rotate(tilt);
    // ekor
    g.save(); const wag = Math.sin(t * (st === 'happy' || st === 'play' ? 14 : 3.2)) * (st === 'miss' ? 0.1 : 0.45);
    if (a === 'cat') { g.strokeStyle = c[0]; g.lineWidth = 13; g.lineCap = 'round'; g.beginPath(); g.moveTo(46, -34); g.bezierCurveTo(82, -30, 84 + wag * 10, -78, 66 + wag * 18, -96); g.stroke(); g.strokeStyle = c[3]; g.lineWidth = 13; g.beginPath(); g.moveTo(74, -88); g.lineTo(66 + wag * 18, -96); g.stroke(); }
    else if (a === 'dog') { g.translate(48, -44); g.rotate(-0.7 + wag * 0.7); g.fillStyle = c[0]; ell(g, 14, 0, 18, 8); g.fill(); }
    else if (a === 'rabbit') { g.fillStyle = '#fff'; ell(g, 52, -30, 13, 13); g.fill(); g.fillStyle = 'rgba(0,0,0,.06)'; ell(g, 54, -26, 9, 9); g.fill(); }
    else if (a === 'duck') { g.fillStyle = c[0]; g.beginPath(); g.moveTo(44, -42); g.lineTo(74, -56 + wag * 6); g.lineTo(60, -30); g.closePath(); g.fill(); }
    else { g.fillStyle = c[0]; ell(g, 54, -26, 7, 6); g.fill(); }
    g.restore();
    // kaki belakang & badan
    g.fillStyle = c[0]; ell(g, -34, -9, 21, 12); g.fill(); ell(g, 34, -9, 21, 12); g.fill();
    g.fillStyle = c[0]; ell(g, 0, -48 + breathe * 0.5, 60, 47 + breathe * 0.6); g.fill();
    g.fillStyle = c[1]; ell(g, 0, -40 + breathe * 0.5, 36, 31 + breathe * 0.4); g.fill();
    if (a === 'duck') { g.fillStyle = c[3]; for (const sx of [-1, 1]) { g.save(); g.translate(sx * 56, -54); g.rotate(sx * (0.5 + Math.sin(t * (st === 'happy' ? 18 : 2)) * (st === 'happy' ? 0.5 : 0.08))); ell(g, 0, 6, 10, 17); g.fill(); g.restore(); } }
    if (a === 'cat' || a === 'dog') { g.fillStyle = c[3]; for (let i = -1; i <= 1; i++) { g.save(); g.translate(i * 22, -78); g.rotate(i * 0.25); g.globalAlpha = 0.5; ell(g, 0, 0, 4, 10); g.fill(); g.restore(); } }
    // kaki depan
    g.fillStyle = c[0]; ell(g, -24, -7, 14, 11); g.fill(); ell(g, 24, -7, 14, 11); g.fill();
    g.fillStyle = a === 'duck' ? c[2] : c[1]; ell(g, -24, -3, 11, 6); g.fill(); ell(g, 24, -3, 11, 6); g.fill();
    // syal / kalung (tahap tumbuh)
    if (o.stage >= 1) { g.fillStyle = '#e0524f'; g.beginPath(); g.ellipse(0, -76 + breathe * 0.3, 38, 9, 0, 0, Math.PI); g.lineTo(-38, -76); g.closePath(); g.fill(); g.fillStyle = '#c63f3c'; g.beginPath(); g.moveTo(24, -70); g.lineTo(38, -52); g.lineTo(26, -56); g.closePath(); g.fill(); }
    if (o.stage >= 2) { g.fillStyle = '#ffd24a'; ell(g, 0, -64 + breathe * 0.3, 8, 8); g.fill(); g.strokeStyle = '#b8860b'; g.lineWidth = 1.5; ell(g, 0, -64 + breathe * 0.3, 8, 8); g.stroke(); g.fillStyle = '#b8860b'; ell(g, 0, -64 + breathe * 0.3, 2, 2); g.fill(); }
    // kepala
    g.save(); const hb = Math.sin(t * 2 + 1) * 1 + breathe * 0.5; g.translate(0, hb + headDip); if (sleeping) g.rotate(0.12); if (st === 'miss') g.rotate(0.06); if (st === 'wash') g.rotate(Math.sin(k * 16) * 0.06);
    o.earDrop = (st === 'miss' || o.mood === 'sad') ? 0.18 : 0;
    ears(g, a, col, o);
    g.fillStyle = c[0]; ell(g, 0, -112, a === 'hamster' ? 52 : 48, a === 'hamster' ? 40 : 42); g.fill();
    if (a === 'cat') { g.strokeStyle = c[3]; g.lineWidth = 3; g.lineCap = 'round'; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * 11, -150); g.lineTo(i * 9, -139); g.stroke(); } }
    if (a === 'dog') { g.fillStyle = c[3]; g.save(); g.globalAlpha = 0.85; ell(g, -20, -118, 15, 18, 0.2); g.fill(); g.restore(); g.fillStyle = c[1]; ell(g, 0, -98, 24, 17); g.fill(); }
    if (a === 'rabbit') { g.fillStyle = c[1]; ell(g, 0, -96, 22, 14); g.fill(); }
    if (a === 'hamster') { g.fillStyle = c[1]; ell(g, 0, -98, 32, 22); g.fill(); g.fillStyle = 'rgba(255,140,150,.35)'; ell(g, -36, -98, 10, 8); g.fill(); ell(g, 36, -98, 10, 8); g.fill(); }
    if (a !== 'duck' && a !== 'hamster') { g.fillStyle = 'rgba(255,130,150,.32)'; ell(g, -33, -101, 8, 5.5); g.fill(); ell(g, 33, -101, 8, 5.5); g.fill(); }
    // mata
    let ek = 'open';
    if (sleeping) ek = 'sleep'; else if (st === 'happy' || st === 'play' || st === 'wash') ek = 'happy'; else if (st === 'eat') ek = 'chew'; else if (st === 'miss' || o.mood === 'sad') ek = 'sad'; else if (imp > 0.65) ek = 'worry'; else if (o.need) ek = 'want';
    eyes(g, ek, o);
    // hidung & mulut
    if (a === 'duck') {
      g.fillStyle = c[2]; const open = (st === 'eat' ? Math.abs(Math.sin(k * 14)) * 5 : (st === 'happy' ? 3 : 0));
      ell(g, 0, -101 - open * 0.3, 17, 8); g.fill(); ell(g, 0, -95 + open, 15, 6); g.fill(); g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-15, -98); g.lineTo(15, -98); g.stroke();
    } else {
      g.fillStyle = a === 'dog' ? '#2b2230' : a === 'rabbit' || a === 'cat' || a === 'hamster' ? '#e87a90' : '#2b2230';
      g.beginPath(); g.moveTo(-5, -105); g.quadraticCurveTo(0, -109, 5, -105); g.quadraticCurveTo(0, -98, -5, -105); g.fill();
      g.strokeStyle = '#2b2230'; g.lineWidth = 2; g.lineCap = 'round';
      if (st === 'eat' || st === 'happy' || st === 'play') { g.fillStyle = '#5a2535'; const m = st === 'eat' ? 3 + Math.abs(Math.sin(k * 14)) * 5 : 6; ell(g, 0, -91, 7, m); g.fill(); g.fillStyle = '#ff8fa3'; ell(g, 0, -88 + m * 0.4, 4.5, 2.6); g.fill(); }
      else if (st === 'miss' || o.mood === 'sad') { g.beginPath(); g.moveTo(-6, -88); g.quadraticCurveTo(0, -94, 6, -88); g.stroke(); }
      else if (sleeping) { g.beginPath(); g.moveTo(-4, -92); g.quadraticCurveTo(0, -90, 4, -92); g.stroke(); }
      else { g.beginPath(); g.moveTo(0, -101); g.lineTo(0, -97); g.moveTo(-7, -93); g.quadraticCurveTo(-3.5, -89, 0, -97); g.quadraticCurveTo(3.5, -89, 7, -93); g.stroke(); }
    }
    if (a === 'cat' || a === 'hamster' || a === 'rabbit') { g.strokeStyle = 'rgba(60,40,50,.45)'; g.lineWidth = 1.3; for (const sx of [-1, 1]) for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(sx * 22, -98 + i * 3); g.lineTo(sx * 46, -100 + i * 7); g.stroke(); } }
    // busa saat mandi
    if (st === 'wash') { g.fillStyle = '#fff'; for (let i = 0; i < 6; i++) { ell(g, -22 + i * 9, -152 + Math.sin(i * 2) * 3, 10, 8); g.fill(); } g.fillStyle = 'rgba(180,225,255,.8)'; ell(g, -10, -158, 7, 6); g.fill(); }
    if (o.stage >= 3) { g.fillStyle = '#ffd24a'; g.strokeStyle = '#b8860b'; g.lineWidth = 2; g.beginPath(); g.moveTo(-18, -150); g.lineTo(-20, -172); g.lineTo(-9, -162); g.lineTo(0, -178); g.lineTo(9, -162); g.lineTo(20, -172); g.lineTo(18, -150); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#ff5b6e'; ell(g, 0, -160, 3, 3); g.fill(); }
    // keringat saat tak sabar
    if (imp > 0.65 && !sleeping && st === 'idle') { g.fillStyle = 'rgba(130,200,255,.95)'; const kk = (t * 1.6) % 1; g.beginPath(); g.moveTo(44, -134 + kk * 10); g.quadraticCurveTo(52, -122 + kk * 10, 44, -116 + kk * 10); g.quadraticCurveTo(36, -122 + kk * 10, 44, -134 + kk * 10); g.fill(); }
    g.restore();
    g.restore();
  }

  // ---------- efek ----------
  function fx(g, t, o) {
    const k = o.k;
    if (o.pose === 'happy' && k < 1.1) for (let i = 0; i < 5; i++) { const f = clamp(k * 1.5 - i * 0.07, 0, 1); if (f > 0 && f < 1) heart(g, o.x - 50 + i * 25 + Math.sin(i * 3 + k * 5) * 6, FLOOR - 120 - f * 80, 1 + (i % 2) * 0.3, '#ff5b82', 1 - f); }
    if (o.pose === 'happy' && k < 0.8) for (let i = 0; i < 4; i++) star(g, o.x - 56 + i * 38, FLOOR - 160 + (i % 2) * 22 - k * 20, 5, '#ffe27a', 1 - k / 0.8);
    if (o.pose === 'eat') for (let i = 0; i < 6; i++) { const f = ((k * 3 + i / 6) % 1); g.fillStyle = '#b5762f'; ell(g, o.x - 14 + i * 6 + Math.sin(i * 4) * 6, FLOOR - 30 - f * 28 + f * f * 30, 2.6, 2, i); g.fill(); }
    if (o.pose === 'wash') for (let i = 0; i < 9; i++) { const f = ((t * 0.7 + i * 0.173) % 1); g.strokeStyle = 'rgba(255,255,255,' + (0.9 - f * 0.7) + ')'; g.lineWidth = 1.6; ell(g, o.x - 70 + seeded(i) * 140 + Math.sin(t * 3 + i) * 8, FLOOR - 40 - f * 150, 4 + seeded(i + 5) * 6, 4 + seeded(i + 5) * 6); g.stroke(); }
    if (o.pose === 'sleep') for (let i = 0; i < 3; i++) { const f = ((t * 0.35 + i / 3) % 1); g.save(); g.globalAlpha = 1 - f; g.fillStyle = '#fff'; g.font = '900 ' + (14 + i * 5) + 'px sans-serif'; g.textAlign = 'center'; g.fillText('Z', o.x + 44 + f * 30 + i * 6, FLOOR - 150 - f * 55); g.restore(); }
    if (o.pose === 'miss' && k < 0.7) { g.fillStyle = 'rgba(90,110,180,.9)'; for (let i = 0; i < 3; i++) { const f = clamp(k * 1.6 - i * 0.12, 0, 1); ell(g, o.x - 36 + i * 36, FLOOR - 170 + f * 24, 3, 4.5); g.fill(); } }
    if (o.golden && o.need) for (let i = 0; i < 5; i++) { const tw = 0.5 + 0.5 * Math.sin(t * 5 + i * 1.3); star(g, 214 + Math.cos(i * 1.256 + t) * 40, 78 + Math.sin(i * 1.256 + t) * 40, 2 + tw * 3, '#fff1a8', 0.4 + tw * 0.6); }
  }

  function bubble(g, t, o) {
    if (!o.need || o.pose === 'sleep') return;
    const pop = clamp(o.needAge / 0.28, 0, 1), s = pop < 1 ? 1 + Math.sin(pop * Math.PI) * 0.22 : 1, wob = Math.sin(t * 3) * 2;
    g.save(); g.translate(222, 70 + wob); g.scale(s * pop || 0.001, s * pop || 0.001);
    g.fillStyle = 'rgba(0,0,0,.12)'; ell(g, 2, 4, 40, 38); g.fill();
    g.fillStyle = o.golden ? '#fff3c2' : '#fff'; ell(g, 0, 0, 38, 36); g.fill();
    ell(g, -42, 40, 8, 7); g.fill(); ell(g, -56, 55, 5, 4.5); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1.4; ell(g, 0, 0, 38, 36); g.stroke();
    icon(g, o.need, 0, 0, 1.35);
    // cincin waktu
    const fr = clamp(o.frac, 0, 1), col = fr > 0.5 ? '#3ed17a' : fr > 0.25 ? '#ffb02e' : '#ff4d5e';
    g.lineCap = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(0, 0, 44, 0, TAU); g.stroke();
    g.strokeStyle = col; g.beginPath(); g.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + TAU * fr); g.stroke();
    if (o.golden) star(g, 30, -30, 9, '#ffc700');
    g.restore();
  }

  // ---------- adegan utama ----------
  // o: { animal, color, stage, pose, k, need, needAge, frac, golden, hour, mood, urgency, streak, tm }
  function draw(g, t, o) {
    o = Object.assign({ animal: 'cat', color: 0, stage: 0, pose: 'idle', k: 0, need: null, needAge: 1, frac: 1, golden: false, hour: 12, mood: '', urgency: 0, x: 150, look: 0, blink: 1, earDrop: 0, tm: t }, o);
    const bl = (t % 3.6); o.blink = bl > 3.45 ? Math.abs(1 - (bl - 3.45) / 0.075) * 0.9 + 0.1 : 1; if (o.blink > 1) o.blink = 1;
    o.look = o.need === 'eat' ? -1 : o.need === 'sleep' ? 1 : o.need === 'play' ? 0.4 : 0;
    room(g, t, o.hour, false);
    const act = o.pose, hotEat = o.need === 'eat' && act === 'idle', hotPlay = o.need === 'play' && act === 'idle', hotSleep = o.need === 'sleep' && act === 'idle';
    if (act !== 'eat') bowl(g, 46, FLOOR + 6, 0.9, 1, hotEat, t);
    if (act !== 'sleep') bed(g, 252, FLOOR + 8, 0.9, hotSleep, t);
    if (act === 'wash') tub(g, 150, FLOOR + 14, 1, false);
    if (act === 'sleep') bed(g, 150, FLOOR + 14, 1.45, false, t);
    if (act !== 'play') ball(g, 196, FLOOR + 14 - 0, 11, hotPlay ? Math.sin(t * 5) * 0.4 : 0.3);
    if (hotPlay) { g.fillStyle = 'rgba(255,200,120,' + (0.25 + 0.15 * Math.sin(t * 6)) + ')'; ell(g, 196, FLOOR + 14, 20, 11); g.fill(); }
    pet(g, t, o);
    if (act === 'eat') bowl(g, 150, FLOOR + 16, 1.15, 1, false, t);
    if (act === 'play') { const bx = 150 + Math.sin(o.k * 5) * 78, by = FLOOR + 6 - Math.abs(Math.sin(o.k * 7)) * 66; ball(g, bx, by, 13, o.k * 9); }
    if (act === 'wash') tub(g, 150, FLOOR + 14, 1, true);
    fx(g, t, o); bubble(g, t, o);
    // kombo
    if (o.streak >= 5) { g.save(); g.fillStyle = 'rgba(255,255,255,.92)'; rr(g, 12, 124, 62, 24, 12); g.fill(); g.fillStyle = '#ff7a1a'; g.font = '900 13px sans-serif'; g.textAlign = 'center'; g.fillText('x' + o.streak, 43, 141); g.fillStyle = '#ff9f2e'; g.beginPath(); g.moveTo(24, 142); g.quadraticCurveTo(16, 134, 24, 126); g.quadraticCurveTo(24, 134, 30, 130); g.quadraticCurveTo(32, 138, 24, 142); g.fill(); g.restore(); }
  }

  return { W, H, SCALE, COLORS, draw, icon, pet, room };
});
