/* Status bersama: satu salinan di localStorage dipakai semua skrip & iframe (hemat request ke server) */
if (!window.amStatus) {
  window.amStatus = function (maxAge, bust) {
    maxAge = maxAge || 30000;
    if (!bust) {
      try { var c = JSON.parse(localStorage.getItem('am_status_c') || 'null'); if (c && c.j && Date.now() - c.t < maxAge) return Promise.resolve(c.j); } catch (e) { /* abaikan */ }
      if (window.__amStP) return window.__amStP;
    }
    var p = fetch('/api/public/status' + (bust ? '?t=' + Date.now() : '')).then(function (r) { return r.json(); }).then(function (j) {
      try { if (j && j.data) localStorage.setItem('am_status_c', JSON.stringify({ t: Date.now(), j: j })); } catch (e) { /* abaikan */ }
      return j;
    });
    if (!bust) { window.__amStP = p; var clr = function () { window.__amStP = null; }; p.then(clr, clr); }
    return p;
  };
}
// Bottom Navigation & Desktop Sidebar Manager
const Nav = {
  items: [
    { id: 'home', label: 'Home', icon: '<i class="ic ic-home"></i>', href: '/dashboard' },
    { id: 'generator', label: 'Generator', icon: '<i class="ic ic-bolt"></i>', href: '/generator' },
    { id: 'history', label: 'History', icon: '<i class="ic ic-clock"></i>', href: '/history' },
    { id: 'redeem', label: 'Redeem', icon: '<i class="ic ic-ticket"></i>', href: '/redeem' },
    { id: 'updates', label: 'Updates', icon: '<i class="ic ic-bell"></i>', href: '/updates' },
    { id: 'chat', label: 'Chat', icon: '<i class="ic ic-chat"></i>', href: '/chat' },
    { id: 'profile', label: 'Profile', icon: '<i class="ic ic-user"></i>', href: '/profile' },
  ],

  activeId: null,
  badges: {},

  /** Titik/angka merah di item menu (mis. jumlah tag baru di Chat) */
  setBadge(id, n) {
    n = Number(n) || 0;
    if (this.badges[id] === n) return;
    this.badges[id] = n;
    document.querySelectorAll('[data-id="' + id + '"] .nav-icon, .sidebar-item[data-nav="' + id + '"] .nav-icon').forEach((icon) => {
      let b = icon.querySelector('.nav-badge');
      if (!n) { if (b) b.remove(); return; }
      if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; icon.appendChild(b); }
      b.textContent = n > 9 ? '9+' : String(n);
    });
  },

  _badgeHtml(item) {
    const n = this.badges[item.id];
    return n ? `<span class="nav-badge">${n > 9 ? '9+' : n}</span>` : '';
  },

  /** Foto profil terakhir (disimpan Auth.syncAvatar) menggantikan ikon Profile */
  avatar() {
    try { return (window.Cache && window.Cache.get('avatar')) || ''; } catch (e) { return ''; }
  },

  iconFor(item) {
    const a = item.id === 'profile' ? this.avatar() : '';
    if (a && /^data:image\//.test(a)) return `<span class="nav-avatar"><img src="${a}" alt=""></span>`;
    return item.icon;
  },

  /** Dipanggil Auth begitu foto profil berubah / termuat */
  setAvatar() {
    if (this.activeId === null) return;
    if (this.avatar() === this._shown) return; // tidak berubah: tidak perlu render ulang
    this.render(this.activeId);
  },

  /**
   * Saat maintenance aktif: user biasa yang sedang membuka aplikasi dialihkan ke halaman maintenance
   * (dicek tiap 30 detik). Owner tidak pernah dialihkan; ia hanya mendapat pemberitahuan sekali per sesi.
   */
  guardMaintenance() {
    if (window.__maintGuard) return;
    window.__maintGuard = true;
    const roleNow = async () => {
      let role = window.Auth && Auth.userData && Auth.userData.role;
      if (!role && window.Auth && Auth.profilePromise) {
        try { await Promise.race([Auth.profilePromise, new Promise((r) => setTimeout(r, 4000))]); } catch (e) { /* abaikan */ }
        role = Auth.userData && Auth.userData.role;
      }
      return role || '';
    };
    const check = async () => {
      if (document.hidden) return;
      try {
        const j = await window.amStatus(30000);
        if (!(j && j.data && j.data.maintenance)) return;
        const role = await roleNow();
        if (!role) return;                       // belum login / profil belum ada: jangan dialihkan
        if (role === 'owner') {
          let seen = false;
          try { seen = sessionStorage.getItem('am_maint_owner') === '1'; sessionStorage.setItem('am_maint_owner', '1'); } catch (e) { /* abaikan */ }
          if (!seen && window.Toast) Toast.info('Mode maintenance sedang aktif. Hanya kamu (owner) yang bisa masuk.');
          return;
        }
        (window.top || window).location.href = '/maintenance';
      } catch (e) { /* jaringan bermasalah: abaikan */ }
    };
    setTimeout(check, 2500);
    setInterval(check, 120000);
  },

  init(activeId) {
    this.activeId = activeId;
    this.render(activeId);
    this.guardMaintenance();
    // Bahasa (English), sidik perangkat/referral/push, dan panduan user baru
    const load = (src, cb) => { const sc = document.createElement('script'); sc.src = src; if (cb) sc.onload = cb; document.head.appendChild(sc); };
    if (!window.I18n) load('/assets/js/i18n.js?v=4');
    if (!window.AMAccount) load('/assets/js/account-sync.js?v=1', () => { try { window.AMAccount.start(); } catch (e) { /* abaikan */ } });
    if (activeId === 'home' && !window.AMOnboarding) load('/assets/js/onboarding.js?v=1', () => { try { window.AMOnboarding.maybeShow(); } catch (e) { /* abaikan */ } });
    // Notifikasi tag Global Chat di semua menu selain Chat
    if (activeId !== 'chat' && !window.ChatNotify && !this._cn) {
      this._cn = true;
      const sc = document.createElement('script');
      sc.src = '/assets/js/chat-notify.js?v=2';
      sc.onload = () => { try { window.ChatNotify.start(); } catch (e) { /* abaikan */ } };
      document.head.appendChild(sc);
    }
  },

  // ───────── Tata letak baru (v2): header melayang (menu, merek, lonceng, profil) + menu bawah ringkas + laci menu ─────────
  tabs: ['home', 'generator', 'menu', 'games', 'chat'],
  extra: [
    { id: 'games', label: 'Games', icon: '<i class="ic ic-gamepad"></i>', href: '/games' },
    { id: 'leaderboard', label: 'Peringkat', icon: '<i class="ic ic-trophy"></i>', href: '/leaderboard' },
    { id: 'streak', label: 'Streak', icon: '<i class="ic ic-flame"></i>', href: '/streak' },
  ],
  SEASON_LABEL: { christmas: 'Selamat Natal', newyear: 'Tahun Baru', ramadan: 'Ramadhan Kareem', eid: 'Idulfitri', birthday: 'Ulang Tahun' },
  _ch() { try { const c = JSON.parse(localStorage.getItem('am_ch_c') || 'null'); return c && c.d ? c.d : null; } catch (e) { return null; } },
  async _chFetch() {
    // status Kode Saluran (dicek paling sering tiap 5 menit): titik di tab Menu kalau ada kode yang belum diklaim
    try {
      let c = null; try { c = JSON.parse(localStorage.getItem('am_ch_c') || 'null'); } catch (e) { c = null; }
      if (!c || Date.now() - c.t > 300000) {
        if (!(window.AMApp && AMApp.apiCall) || !(window.Auth && Auth.userData)) { if ((this._cTry = (this._cTry || 0) + 1) < 10) setTimeout(() => this._chFetch(), 1500); return; }
        const r = await AMApp.apiCall('GET', '/api/channel/today');
        try { localStorage.setItem('am_ch_c', JSON.stringify({ t: Date.now(), d: r.data })); } catch (e) { /* abaikan */ }
      }
      this._chDot();
    } catch (e) { /* abaikan */ }
  },
  _chDot() {
    const d = this._ch(), on = !!(d && d.active && !d.claimed);
    document.querySelectorAll('#bottom-nav [data-id="menu"] .nav-icon, #am-drawer .amd-t[data-ch] span').forEach((el) => {
      let dot = el.querySelector(':scope > .amh-dot.ch'); if (!on) { if (dot) dot.remove(); return; }
      if (!dot) { dot = document.createElement('i'); dot.className = 'amh-dot ch'; el.appendChild(dot); }
    });
    const b = document.querySelectorAll('.amd-user b, #am-me .ame-u b'); b.forEach((x) => { const o = x.querySelector('.chb'); if (d && d.badge) { if (!o) x.insertAdjacentHTML('beforeend', ' ' + this.BADGE_SVG); } else if (o) o.remove(); });
  },
  BADGE_SVG: '<svg class="chb" viewBox="0 0 32 32" width="15" height="15" aria-label="Member Saluran" style="vertical-align:-2px"><path d="M16 2.500l11 4v8.200c0 7-4.600 12-11 14.800C9.600 26.700 5 21.700 5 14.700V6.500z" fill="#25d366"/><path d="M16 2.500l11 4v8.200c0 7-4.600 12-11 14.800z" fill="#1ba64f"/><path d="M16 9l2.200 4.600 5 .7-3.700 3.500.9 5-4.400-2.500-4.400 2.500.9-5-3.700-3.500 5-.7z" fill="#fff"/></svg>',
  CAKE_SVG: '<svg class="chb" viewBox="0 0 32 32" width="14" height="14" aria-hidden="true" style="vertical-align:-2px"><ellipse cx="16" cy="28.800" rx="13" ry="2.200" fill="#cbd5e1"/><rect x="5" y="19" width="22" height="9" rx="2.400" fill="#ff8fc0"/><path d="M5 21.200c2.600 2.600 4.600 0 6.600 2s4-2 6-.2 4-1.800 9.400 0v-4H5z" fill="#fff4fa"/><rect x="8.500" y="11.500" width="15" height="7.500" rx="2.400" fill="#ffd24a"/><path d="M8.500 13.600c2.600 2.600 4 0 6 1.400s4-2 6-.2 2.200 0 3-.6v-2.200h-15z" fill="#fff4fa"/><rect x="15" y="6" width="2" height="5.500" rx=".8" fill="#4dd0ff"/><path d="M16 1.500c1.800 1.600 1.900 3.200 0 4.300-1.900-1.100-1.800-2.700 0-4.300z" fill="#ff9b3d"/></svg>',
  _seaText(season) {
    if (season === 'birthday') {
      const b = window.AMLayout && AMLayout.bday && (AMLayout.bday() || AMLayout.bday(null, true));   // dipaksa nyala di luar jendela: pakai orang terdekat
      if (!b) return this.SEASON_LABEL.birthday;
      if (b.diff < -2 || b.diff > 7) return 'HBD ' + b.name;
      if (b.diff === 0) return 'HBD ' + b.name + '!';
      if (b.diff < 0) return b.name + ' ulang tahun ' + (b.diff === -1 ? 'besok' : b.diff * -1 + ' hari lagi');
      return 'HBD ' + b.name;
    }
    return (this.SEASON_LABEL[season] || '') + (season === 'newyear' ? ' ' + (new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear()) : '');
  },
  _esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _role() { return (window.Auth && Auth.userData && Auth.userData.role) || ''; },
  _isStaff() { return ['owner', 'admin', 'moderator', 'manager', 'righthand'].includes(this._role()); },
  _v2Off() {
    ['am-head', 'am-drawer', 'am-fall', 'am-me'].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); });
    const nav = document.getElementById('bottom-nav'); if (nav) nav.classList.remove('v2');
  },
  _avatarHtml() {
    const a = this.avatar();
    if (a && /^data:image\//.test(a)) return `<img src="${a}" alt="">`;
    const n = (window.Auth && Auth.userData && Auth.userData.name) || '';
    return `<b>${this._esc((n.trim()[0] || 'U').toUpperCase())}</b>`;
  },
  closeAll() {
    const d = document.getElementById('am-drawer'); if (d) { d.classList.remove('on'); setTimeout(() => { d.hidden = true; }, 220); }
    const m = document.getElementById('am-me'); if (m) m.hidden = true;
  },
  openDrawer() {
    const d = document.getElementById('am-drawer'); if (!d) return;
    const all = this.items.concat(this.extra.filter((e) => !this.items.some((i) => i.id === e.id)));
    const order = ['home', 'generator', 'history', 'redeem', 'updates', 'chat', 'games', 'leaderboard', 'streak', 'profile'];
    const tile = (i) => `<a class="amd-t${i.id === this.activeId ? ' on' : ''}" href="${i.href}"><span>${i.icon}</span><em>${i.label}</em></a>`;
    const byId = (id) => all.find((i) => i.id === id);
    let tiles = order.map(byId).filter(Boolean).map(tile).join('');
    tiles += '<a class="amd-t" data-ch="1" href="/dashboard#saluran"><span><i class="ic ic-megaphone"></i></span><em>Saluran</em></a>';
    if (this._isStaff()) tiles += tile({ id: 'panel', label: this._role() === 'owner' ? 'Panel Owner' : 'Panel Admin', icon: '<i class="ic ic-settings"></i>', href: this._role() === 'owner' ? '/owner' : '/admin' });
    const ud = (window.Auth && Auth.userData) || {};
    const bd = document.documentElement.getAttribute('data-season') === 'birthday' && window.AMLayout && (AMLayout.bday() || AMLayout.bday(null, true));
    d.querySelector('.amd-body').innerHTML = `
      ${bd ? `<div class="amd-bd"><span>${this.CAKE_SVG.replace('width="14" height="14"', 'width="34" height="34"')}</span><div><b>${this._esc(bd.name)}</b>${bd.role ? `<small>${this._esc(bd.role)}</small>` : ''}<small>${bd.diff < -2 || bd.diff > 7 ? 'Ulang tahun ' + bd.day + ' ' + ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][bd.month - 1] : bd.diff === 0 ? 'Hari ini ulang tahun!' : bd.diff < 0 ? 'Ulang tahun ' + (bd.diff === -1 ? 'besok' : (-bd.diff) + ' hari lagi') : 'Selamat ulang tahun!'}</small></div></div>` : ''}
      <div class="amd-user"><span class="amd-av">${this._avatarHtml()}</span><div><b>${this._esc(ud.name || 'Pengguna')}</b><small>@${this._esc(ud.username || '-')}</small></div></div>
      <div class="amd-grid">${tiles}</div>
      <div class="amd-foot">
        <button type="button" data-act="theme"><i class="ic ic-${document.documentElement.getAttribute('data-theme') === 'light' ? 'moon' : 'sun'}"></i> Tema</button>
        <button type="button" data-act="classic"><i class="ic ic-layers"></i> Tampilan klasik</button>
        <button type="button" data-act="logout"><i class="ic ic-logout"></i> Keluar</button>
      </div>`;
    d.hidden = false; requestAnimationFrame(() => d.classList.add('on')); this._chDot();
  },
  async _annDot() {
    // titik merah di lonceng kalau ada pengumuman yang belum dibaca (dicek paling sering tiap 5 menit)
    try {
      let c = null; try { c = JSON.parse(localStorage.getItem('am_ann_c') || 'null'); } catch (e) { c = null; }
      if (!c || Date.now() - c.t > 300000) {
        const r = await fetch('/api/public/announcements'); const j = await r.json();
        c = { t: Date.now(), ids: ((j && j.data) || []).map((a) => a.id).filter(Boolean) };
        try { localStorage.setItem('am_ann_c', JSON.stringify(c)); } catch (e) { /* abaikan */ }
      }
      let read = []; try { read = JSON.parse(localStorage.getItem('read_announcements') || '[]'); } catch (e) { read = []; }
      const dot = document.querySelector('#am-head .amh-dot'); if (dot) dot.hidden = !c.ids.some((id) => !read.includes(id));
    } catch (e) { /* abaikan */ }
  },
  _fillHead() {
    const me = document.querySelector('#am-head .amh-me'); if (!me) return;
    me.querySelector('.amh-av').innerHTML = this._avatarHtml();
    if (!(window.Auth && Auth.userData) && (this._hTry = (this._hTry || 0) + 1) < 12) setTimeout(() => this._fillHead(), 900);   // data user belum termuat
  },
  renderV2(nav, activeId) {
    const season = document.documentElement.getAttribute('data-season') || '';
    nav.classList.add('v2');
    nav.innerHTML = this.tabs.map((id) => {
      if (id === 'menu') return `<button type="button" class="nav-item${this.tabs.indexOf(activeId) < 0 && activeId ? ' active' : ''}" data-id="menu"><span class="nav-icon"><i class="ic ic-menu"></i></span><span class="nav-label">Menu</span></button>`;
      const item = this.items.concat(this.extra).find((i) => i.id === id);
      return `<a href="${item.href}" class="nav-item ${id === activeId ? 'active' : ''}" data-id="${id}"><span class="nav-icon">${item.icon}${this._badgeHtml(item)}</span><span class="nav-label">${item.label}</span></a>`;
    }).join('');
    if (!document.getElementById('am-head')) {
      const h = document.createElement('header'); h.id = 'am-head';
      h.innerHTML = `<div class="amh-in">
          <button type="button" class="amh-btn" data-act="menu" aria-label="Menu"><i class="ic ic-menu"></i></button>
          <a class="amh-brand" href="/dashboard"><img src="/favicon.svg" alt=""><span><b>AM Premium</b><small class="amh-sea"></small></span></a>
          <a class="amh-btn amh-bell" href="/updates" aria-label="Pengumuman"><i class="ic ic-bell"></i><i class="amh-dot" hidden></i></a>
          <button type="button" class="amh-me" data-act="me" aria-label="Akun"><span class="amh-av"></span><i class="amh-car">▾</i></button>
        </div><div class="amh-lights"></div><div class="amh-deco"></div>`;
      document.body.insertBefore(h, document.body.firstChild);
      const fall = document.createElement('div'); fall.id = 'am-fall'; fall.innerHTML = '<i></i><i></i>'; document.body.appendChild(fall);
      const me = document.createElement('div'); me.id = 'am-me'; me.hidden = true; document.body.appendChild(me);
      const dr = document.createElement('div'); dr.id = 'am-drawer'; dr.hidden = true;
      dr.innerHTML = '<div class="amd-bg" data-act="close"></div><aside class="amd-panel"><div class="amd-top"><b>Menu</b><button type="button" class="amh-btn" data-act="close" aria-label="Tutup"><i class="ic ic-x"></i></button></div><div class="amd-body"></div></aside>';
      document.body.appendChild(dr);
      if (!this._lst) { this._lst = true;
      document.addEventListener('click', (e) => {
        const b = e.target.closest('#am-head [data-act], #am-me [data-act], #am-drawer [data-act]'), nv = e.target.closest('#bottom-nav [data-id="menu"]');
        if (nv) { e.preventDefault(); this.openDrawer(); return; }
        if (!b) { if (!e.target.closest('#am-me')) { const m = document.getElementById('am-me'); if (m) m.hidden = true; } return; }
        const a = b.dataset.act;
        if (a === 'menu') this.openDrawer();
        else if (a === 'close') this.closeAll();
        else if (a === 'me') {
          const m = document.getElementById('am-me'); e.stopPropagation();
          if (!m.hidden) { m.hidden = true; return; }
          const ud = (window.Auth && Auth.userData) || {};
          m.innerHTML = `<div class="ame-u"><b>${this._esc(ud.name || 'Pengguna')}</b><small>@${this._esc(ud.username || '-')}</small></div>
            <a href="/profile"><i class="ic ic-user"></i> Profil</a>
            <button type="button" data-act="theme"><i class="ic ic-${document.documentElement.getAttribute('data-theme') === 'light' ? 'moon' : 'sun'}"></i> Tema ${document.documentElement.getAttribute('data-theme') === 'light' ? 'terang' : 'gelap'}</button>
            ${document.documentElement.getAttribute('data-season') ? `<button type="button" data-act="decor"><i class="ic ic-sparkles"></i> Dekorasi: ${window.AMLayout && AMLayout.decor() ? 'nyala' : 'mati'}</button>` : ''}
            <button type="button" data-act="classic"><i class="ic ic-layers"></i> Tampilan klasik</button>
            <button type="button" data-act="logout"><i class="ic ic-logout"></i> Keluar</button>`;
          m.hidden = false; this._chDot();
        } else if (a === 'theme') { try { Theme.toggle(); } catch (x) { /* abaikan */ } this.closeAll(); }
        else if (a === 'decor') { try { AMLayout.setDecor(!AMLayout.decor()); } catch (x) { /* abaikan */ } this.closeAll(); }
        else if (a === 'classic') { try { AMLayout.set('classic'); } catch (x) { /* abaikan */ } }
        else if (a === 'logout') { this.closeAll(); Promise.resolve(window.Auth && Auth.logout()).catch(() => {}).then(() => { window.location.href = '/login'; }); }
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeAll(); });
      }
      this._annDot(); setTimeout(() => this._chFetch(), 1200);
    }
    const sea = document.querySelector('#am-head .amh-sea'); if (sea) sea.innerHTML = this._esc(this._seaText(season)) + (season === 'birthday' && window.AMLayout && AMLayout.bday && (AMLayout.bday() || {}).diff === 0 ? ' ' + this.CAKE_SVG : '');
    this._hTry = 0; this._fillHead();
  },

  render(activeId) {
    const nav = document.getElementById('bottom-nav');
    if (!nav) return;
    if (document.documentElement.getAttribute('data-layout') === 'v2') { this._shown = this.avatar(); return this.renderV2(nav, activeId); }
    this._v2Off();
    this._shown = this.avatar();
    nav.innerHTML = this.items.map(item => `
      <a href="${item.href}" class="nav-item ${item.id === activeId ? 'active' : ''}" data-id="${item.id}">
        <span class="nav-icon">${this.iconFor(item)}${this._badgeHtml(item)}</span>
        <span class="nav-label">${item.label}</span>
      </a>
    `).join('');
  },

  renderDesktopSidebar(activeId, container) {
    if (!container) return;
    container.innerHTML = `
      <div class="sidebar-brand">
        <span class="brand-mark" role="img" aria-label="HanzPiw"></span>
        <span class="gradient-text fw-bold">AM</span>
        <span class="text-secondary ms-1 fw-bold">Generator</span>
        <span class="badge badge-premium ms-2" style="font-size:0.6rem">VVIP</span>
      </div>
      <nav class="sidebar-nav">
        ${this.items.map(item => `
          <a href="${item.href}" class="sidebar-item ${item.id === activeId ? 'active' : ''}" data-nav="${item.id}">
            <span class="nav-icon">${this.iconFor(item)}${this._badgeHtml(item)}</span>
            <span>${item.label}</span>
          </a>
        `).join('')}
      </nav>
    `;
  }
};

window.Nav = Nav;
