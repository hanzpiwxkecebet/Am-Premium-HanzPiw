// Theme Manager
const Theme = {
  DARK: 'dark',
  LIGHT: 'light',

  _get() {
    try { return localStorage.getItem('theme'); } catch (e) { return null; }
  },

  _save(theme) {
    try { localStorage.setItem('theme', theme); } catch (e) { /* storage diblokir (mode privat) */ }
  },

  init() {
    const saved = this._get() === 'light' ? Theme.LIGHT : Theme.DARK;
    this.set(saved, false);
    this.updateToggleBtn();
  },

  get current() {
    return document.documentElement.getAttribute('data-theme') || Theme.DARK;
  },

  set(theme, animate = true) {
    if (animate && document.body) {
      document.body.style.transition = 'background-color 0.3s ease, color 0.3s ease';
    }
    document.documentElement.setAttribute('data-theme', theme);
    this._save(theme);
    this._applyChrome(document, theme);
    // Halaman ini bisa berada di dalam iframe shell: samakan tema & warna bar browser di shell juga
    try { if (window.top !== window) { window.top.document.documentElement.setAttribute('data-theme', theme); this._applyChrome(window.top.document, theme); } } catch (e) { /* beda origin */ }
    this.updateToggleBtn();
  },

  // Warna address bar / status bar (PWA & Chrome Android) mengikuti tema
  _applyChrome(doc, theme) {
    try {
      let m = doc.querySelector('meta[name="theme-color"]');
      if (!m) { m = doc.createElement('meta'); m.name = 'theme-color'; doc.head.appendChild(m); }
      m.content = theme === Theme.LIGHT ? '#e7e7e7' : '#0f0f0f';
    } catch (e) { /* abaikan */ }
  },

  toggle() {
    const next = this.current === Theme.DARK ? Theme.LIGHT : Theme.DARK;
    this.set(next);
  },

  updateToggleBtn() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    btn.innerHTML = this.current === Theme.DARK ? '<i class="ic ic-sun"></i>' : '<i class="ic ic-moon"></i>';
    btn.title = this.current === Theme.DARK ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  }
};

// ── Tampilan: gaya (glass/flat), kebulatan sudut, warna Liquid Glass (diatur owner) ──
const UIPrefs = {
  KEY: 'am_ui', TINT: 'am_glass',
  _rd(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  _wr(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
  get() {
    let o = {}; try { o = JSON.parse(this._rd(this.KEY) || '{}') || {}; } catch (e) { o = {}; }
    return { style: o.style === 'flat' ? 'flat' : 'glass', radius: ['sharp', 'round'].includes(o.radius) ? o.radius : 'medium' };
  },
  set(patch) { this._wr(this.KEY, JSON.stringify(Object.assign(this.get(), patch))); this.apply(); },
  _hsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
    if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
    const l = (mx + mn) / 2, sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    return [h, sat];
  },
  _rgb(h, s, l) {
    const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return f(0) + ',' + f(8) + ',' + f(4);
  },
  tintCss(hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return '';
    const [h, s0] = this._hsl(hex), s = Math.max(0.35, s0), R = (l, sat) => this._rgb(h, sat == null ? s : sat, l);
    const acc = '#' + hex.slice(1);
    return ':root{--g1:' + R(0.42) + ';--g2:' + R(0.34) + ';--g3:' + R(0.55) + ';--g4:' + R(0.72) + ';--btn1:rgba(' + R(0.6) + ',.96);--btn2:rgba(' + R(0.38) + ',.94);' +
      '--neon-red:' + acc + ';--neon-blue:' + acc + ';--gradient-primary:linear-gradient(135deg,rgb(' + R(0.82) + '),rgb(' + R(0.5) + '));}' +
      '[data-theme="light"]{--g1:' + R(0.72) + ';--g2:' + R(0.78) + ';--g3:' + R(0.82) + ';--neon-red:' + acc + ';--neon-blue:' + acc + ';}' +
      'html[data-ui="flat"]{--f-acc:' + acc + ';}';
  },
  _doc(doc) {
    const el = doc.documentElement, u = this.get();
    el.setAttribute('data-ui', u.style); el.setAttribute('data-radius', u.radius);
    let st = doc.getElementById('am-tint');
    const css = this.tintCss(this._rd(this.TINT));
    if (!css) { if (st) st.remove(); return; }
    if (!st) { st = doc.createElement('style'); st.id = 'am-tint'; doc.head.appendChild(st); }
    if (st.textContent !== css) st.textContent = css;
  },
  apply() {
    try { this._doc(document); } catch (e) { /* abaikan */ }
    try { if (window.top !== window) this._doc(window.top.document); } catch (e) { /* beda origin */ }
  },
  async sync() {
    try {
      const r = await fetch('/api/public/ui-config'); const j = await r.json();
      const c = j && (j.data || j); const v = c && /^#[0-9a-fA-F]{6}$/.test(c.glassColor || '') ? c.glassColor : null;
      if (v !== this._rd(this.TINT)) { this._wr(this.TINT, v); this.apply(); }
    } catch (e) { /* offline: pakai cache */ }
  }
};
UIPrefs.apply();
window.addEventListener('DOMContentLoaded', () => { UIPrefs.apply(); UIPrefs.sync(); });
window.UIPrefs = UIPrefs;
window.Theme = Theme;
