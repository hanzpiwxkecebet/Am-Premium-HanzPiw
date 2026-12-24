/* Menu panel ☰ untuk halaman Owner dan Admin.
   - Semua menu tampil; yang rolenya belum cukup diberi label LOCK.
   - Owner bisa memilih 2 tampilan: "Menu ☰" (baru) atau "Tab" (lama). Role lain selalu memakai Menu ☰.
   Pilihan tampilan owner disimpan di perangkat (localStorage 'am_panel_view').
   Hak akses sebenarnya tetap dicek server; ini hanya tampilan. */
(function () {
  'use strict';
  var LEVEL = { user: 0, premium: 1, moderator: 2, admin: 3, manager: 4, righthand: 5, owner: 6 };
  var ROLE_LABEL = { moderator: 'Moderator', admin: 'Admin', manager: 'Manager', owner: 'Owner' };
  var VIEW_KEY = 'am_panel_view';

  // tab: id tab di owner.html / admin.html (kosong = tidak ada di halaman itu)
  var SECTIONS = [
    { title: 'Panel', items: [
      { id: 'overview', label: 'Overview', icon: 'chart', min: 'manager', owner: 'overview', admin: 'stats' },
      { id: 'announce', label: 'Pengumuman', icon: 'bell', min: 'moderator', owner: 'announce', admin: 'announce' },
      { id: 'emails', label: 'Email Sistem', icon: 'mail', min: 'admin', owner: 'emails', admin: 'emails' },
    ] },
    { title: 'Manajemen', items: [
      { id: 'users', label: 'Semua User', icon: 'users', min: 'manager', owner: 'allusers', admin: 'users' },
      { id: 'redeem', label: 'Redeem', icon: 'ticket', min: 'manager', owner: 'redeem', admin: 'redeem' },
      { id: 'logs', label: 'Log Lengkap', icon: 'clipboard', min: 'manager', owner: 'logs', admin: 'logs' },
      { id: 'staff', label: 'Staff & Tim', icon: 'usercheck', min: 'owner', owner: 'staff' },
    ] },
    { title: 'Sistem', items: [
      { id: 'ops', label: 'Statistik & Backup', icon: 'chart', min: 'owner', owner: 'ops' },
      { id: 'community', label: 'Komunitas', icon: 'users', min: 'owner', owner: 'community' },
      { id: 'stickers', label: 'Stiker Chat', icon: 'sticker', min: 'owner', owner: 'stickers' },
      { id: 'audio', label: 'Audio', icon: 'radio', min: 'owner', owner: 'audio' },
      { id: 'system', label: 'Sistem', icon: 'settings', min: 'owner', owner: 'system' },
      { id: 'danger', label: 'Danger Zone', icon: 'alert', min: 'owner', owner: 'danger' },
    ] },
  ];

  var CSS =
    'body.pm-menu .owner-tabs,body.pm-menu .admin-tabs{display:none!important}' +
    '#pm-bar{display:flex;align-items:center;gap:10px;margin:0 0 16px}' +
    '#pm-bar .pm-btn{display:inline-flex;align-items:center;gap:8px;padding:9px 14px;border-radius:12px;border:1px solid var(--border-glass,rgba(255,255,255,.14));background:var(--bg-glass,rgba(255,255,255,.06));color:var(--text-primary,#fff);font:inherit;font-size:.85rem;font-weight:700;cursor:pointer}' +
    '#pm-bar .pm-btn svg{width:20px;height:20px;flex:none}' +
    '#pm-bar .pm-cur{font-weight:800;font-size:1rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#pm-ov{position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s}' +
    '#pm-dr{position:fixed;top:0;bottom:0;left:0;z-index:99991;width:min(86vw,340px);background:#14141b;border-right:1px solid rgba(255,255,255,.1);transform:translateX(-102%);transition:transform .22s ease;display:flex;flex-direction:column;overflow:hidden}' +
    'body.pm-open #pm-ov{opacity:1;pointer-events:auto}' +
    'body.pm-open #pm-dr{transform:none}' +
    'body.pm-open #bottom-nav{display:none!important}' +
    '#pm-dr .pm-head{display:flex;align-items:center;gap:10px;padding:16px 16px 12px;border-bottom:1px solid rgba(255,255,255,.08)}' +
    '#pm-dr .pm-brand{flex:1;min-width:0;line-height:1.25}' +
    '#pm-dr .pm-brand b{display:block;font-size:1.02rem;letter-spacing:.3px}' +
    '#pm-dr .pm-brand small{color:var(--text-secondary,#aaa);font-size:.74rem}' +
    '#pm-dr .pm-x{width:36px;height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:transparent;color:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center}' +
    '#pm-dr .pm-body{flex:1;overflow-y:auto;padding:6px 10px 14px;-webkit-overflow-scrolling:touch}' +
    '#pm-dr .pm-sec{margin:16px 8px 6px;font-size:.7rem;font-weight:800;letter-spacing:.9px;text-transform:uppercase;color:var(--text-secondary,#999)}' +
    '#pm-dr .pm-it{width:100%;display:flex;align-items:center;gap:12px;padding:12px 10px;border:0;border-radius:12px;background:transparent;color:var(--text-primary,#fff);font:inherit;font-size:.95rem;font-weight:600;text-align:left;cursor:pointer}' +
    '#pm-dr .pm-it .ic{width:22px;height:22px;flex:none;opacity:.85}' +
    '#pm-dr .pm-it .pm-l{flex:1;min-width:0}' +
    '#pm-dr .pm-it.on{background:rgba(255,255,255,.1)}' +
    '#pm-dr .pm-it.lock{color:var(--text-secondary,#8d8d99)}' +
    '#pm-dr .pm-lock{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:9px;border:1px solid rgba(255,70,70,.55);background:rgba(255,70,70,.1);color:#ff6b6b;font-size:.72rem;font-weight:800;letter-spacing:.4px;flex:none}' +
    '#pm-dr .pm-lock .ic{width:13px;height:13px;opacity:1}' +
    '#pm-dr .pm-foot{padding:12px 14px calc(14px + env(safe-area-inset-bottom));border-top:1px solid rgba(255,255,255,.08)}' +
    '#pm-dr .pm-foot-t{font-size:.7rem;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:var(--text-secondary,#999);margin-bottom:8px}' +
    '#pm-dr .pm-seg{display:flex;gap:6px}' +
    '#pm-dr .pm-seg button{flex:1;padding:10px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:transparent;color:var(--text-secondary,#aaa);font:inherit;font-size:.8rem;font-weight:700;cursor:pointer}' +
    '#pm-dr .pm-seg button.on{background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.4)}' +
    '@media (prefers-reduced-motion:reduce){#pm-dr,#pm-ov{transition:none}}';

  function ce(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function icon(name) { var i = ce('i', 'ic ic-' + name); return i; }
  function burger() {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round');
    [7, 12, 17].forEach(function (y) { var l = document.createElementNS(ns, 'path'); l.setAttribute('d', 'M4 ' + y + 'h16'); s.appendChild(l); });
    return s;
  }
  function T(id, en) { return window.I18n && I18n.t ? I18n.t(id, en) : id; }
  function getView() { try { return localStorage.getItem(VIEW_KEY) === 'tabs' ? 'tabs' : 'menu'; } catch (e) { return 'menu'; } }
  function setView(v) { try { localStorage.setItem(VIEW_KEY, v); } catch (e) { /* abaikan */ } }

  var st = null;

  // Akses menu staf: sama dengan server (accessService). menuAccess kosong = ikut role.
  var STAFF_MENU_MIN = { overview: 'manager', announce: 'moderator', emails: 'admin', work: 'moderator', users: 'manager', redeem: 'manager', logs: 'manager', staff: 'owner', ops: 'owner', community: 'owner', stickers: 'owner', audio: 'owner', system: 'owner', danger: 'owner' };
  function effectiveAccess(role, ma) {
    var out = {}, staff = role === 'moderator' || role === 'admin' || role === 'manager';
    if (role === 'righthand') { Object.keys(STAFF_MENU_MIN).forEach(function (id) { out[id] = id !== 'danger'; }); return out; } // Tangan Kanan: semua kecuali Danger Zone
    var explicit = ma && typeof ma === 'object';
    Object.keys(STAFF_MENU_MIN).forEach(function (id) {
      if (role === 'owner') out[id] = true;
      else if (!staff) out[id] = false;
      else if (explicit) out[id] = id === 'work' && ma.work === undefined ? true : ma[id] === true;
      else out[id] = (LEVEL[role] || 0) >= LEVEL[STAFF_MENU_MIN[id]];
    });
    return out;
  }
  function accessible(it) {
    if (st.access) { if (!st.access[it.id]) return false; }
    else if ((LEVEL[st.role] || 0) < LEVEL[it.min]) return false;
    var tab = it[st.page]; if (!tab) return false;
    return !!document.querySelector(st.tabSel + '[data-tab="' + tab + '"]');
  }
  function activeTab() { var b = document.querySelector(st.tabSel + '.active'); return b ? b.dataset.tab : ''; }
  function itemOfTab(tab) {
    var f = null; SECTIONS.forEach(function (s) { s.items.forEach(function (it) { if (it[st.page] === tab) f = it; }); }); return f;
  }
  function sync() {
    var cur = itemOfTab(activeTab());
    var t = document.getElementById('pm-cur'); if (t) t.textContent = cur ? T(cur.label, cur.label) : T('Menu Panel', 'Menu Panel');
    document.querySelectorAll('#pm-dr .pm-it').forEach(function (b) { b.classList.toggle('on', !!cur && b.dataset.id === cur.id); });
  }
  function open() { document.body.classList.add('pm-open'); sync(); }
  function close() { document.body.classList.remove('pm-open'); }

  function go(it) {
    if (!accessible(it)) {
      var need = ROLE_LABEL[it.min] || it.min;
      if (window.Toast && Toast.info && st.access) Toast.info(T('Akses menu ini belum diberikan owner', 'Access to this menu has not been granted by the owner')); else if (window.Toast && Toast.info) Toast.info(T('Menu ini khusus ' + need + (it.min === 'owner' ? '' : ' ke atas'), 'This menu is for ' + need + (it.min === 'owner' ? ' only' : ' and above')));
      return;
    }
    var b = document.querySelector(st.tabSel + '[data-tab="' + it[st.page] + '"]');
    if (b) b.click();
    close(); sync();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { /* abaikan */ }
  }

  function applyView() {
    var menu = st.role !== 'owner' || getView() === 'menu';
    document.body.classList.toggle('pm-menu', menu);
    var bar = document.getElementById('pm-bar'); if (!bar) return;
    bar.textContent = '';
    if (menu) {
      var b = ce('button', 'pm-btn'); b.type = 'button'; b.setAttribute('aria-label', 'Menu'); b.appendChild(burger()); b.appendChild(ce('span', null, T('Menu', 'Menu')));
      b.addEventListener('click', open); bar.appendChild(b);
      bar.appendChild(ce('div', 'pm-cur')).id = 'pm-cur';
    } else {
      var b2 = ce('button', 'pm-btn'); b2.type = 'button'; b2.appendChild(burger()); b2.appendChild(ce('span', null, T('Tampilan Menu', 'Menu view')));
      b2.addEventListener('click', function () { setView('menu'); applyView(); sync(); });
      bar.appendChild(b2);
    }
    if (!st.access || st.access.work) {
      var wl = ce('a', 'pm-btn'); wl.href = '/work'; wl.style.marginLeft = 'auto'; wl.style.textDecoration = 'none';
      wl.appendChild(icon('clipboard')); wl.appendChild(ce('span', null, T('Papan Kerja', 'Work Board')));
      bar.appendChild(wl);
    }
    var seg = document.getElementById('pm-seg');
    if (seg) seg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x.dataset.v === (menu ? 'menu' : 'tabs')); });
    sync();
  }

  function build() {
    if (!document.getElementById('pm-css')) { var s = ce('style'); s.id = 'pm-css'; s.textContent = CSS; document.head.appendChild(s); }

    var bar = ce('div'); bar.id = 'pm-bar';
    var tabs = document.querySelector(st.tabSel); tabs = tabs && tabs.parentElement;
    if (tabs && tabs.parentElement) tabs.parentElement.insertBefore(bar, tabs); else document.querySelector('.page-content').prepend(bar);

    var ov = ce('div'); ov.id = 'pm-ov'; ov.addEventListener('click', close);
    var dr = ce('aside'); dr.id = 'pm-dr'; dr.setAttribute('aria-label', 'Menu panel');

    var head = ce('div', 'pm-head');
    var mark = ce('span', 'brand-mark'); mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', 'AM'); head.appendChild(mark);
    var br = ce('div', 'pm-brand'); br.appendChild(ce('b', null, 'AM Premium'));
    br.appendChild(ce('small', null, T('Panel ', 'Panel ') + (ROLE_LABEL[st.role] || ''))); head.appendChild(br);
    var x = ce('button', 'pm-x'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.appendChild(icon('x')); x.addEventListener('click', close); head.appendChild(x);
    dr.appendChild(head);

    var body = ce('div', 'pm-body');
    SECTIONS.forEach(function (sec) {
      body.appendChild(ce('div', 'pm-sec', T(sec.title, sec.title)));
      sec.items.forEach(function (it) {
        var ok = accessible(it);
        var b = ce('button', 'pm-it' + (ok ? '' : ' lock')); b.type = 'button'; b.dataset.id = it.id;
        b.appendChild(icon(it.icon)); b.appendChild(ce('span', 'pm-l', T(it.label, it.label)));
        if (!ok) { var lk = ce('span', 'pm-lock'); lk.appendChild(icon('lock')); lk.appendChild(document.createTextNode('LOCK')); b.appendChild(lk); }
        b.addEventListener('click', function () { go(it); });
        body.appendChild(b);
      });
    });
    dr.appendChild(body);

    if (st.role === 'owner') {
      var foot = ce('div', 'pm-foot'); foot.appendChild(ce('div', 'pm-foot-t', T('Tampilan Panel', 'Panel view')));
      var seg = ce('div', 'pm-seg'); seg.id = 'pm-seg';
      [['menu', 'Menu ☰'], ['tabs', 'Tab (lama)']].forEach(function (p) {
        var bb = ce('button', null, T(p[1], p[1])); bb.type = 'button'; bb.dataset.v = p[0];
        bb.addEventListener('click', function () { setView(p[0]); applyView(); close(); });
        seg.appendChild(bb);
      });
      foot.appendChild(seg); dr.appendChild(foot);
    }
    document.body.appendChild(ov); document.body.appendChild(dr);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    // judul bar ikut berubah saat tab diganti dengan cara lain
    document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest(st.tabSel)) setTimeout(sync, 0); }, true);
    applyView();
  }

  window.PanelMenu = {
    SECTIONS: SECTIONS,
    access: effectiveAccess,
    // page: 'owner' | 'admin'. Panggil setelah role diketahui dan tab yang tidak boleh sudah dibuang.
    init: function (opts) {
      if (st) return;
      st = { page: opts.page, role: opts.role, access: opts.access || null, tabSel: opts.page === 'owner' ? '.owner-tab' : '.admin-tab' };
      build();
    },
  };
})();
