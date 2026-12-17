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

  render(activeId) {
    const nav = document.getElementById('bottom-nav');
    if (!nav) return;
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
