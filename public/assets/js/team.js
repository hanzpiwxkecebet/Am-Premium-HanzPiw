/* Strip "Tim AM Premium": daftar admin/helper + tugasnya, dipasang di Dashboard dan Generator.
   Data dari /api/auth/team (diatur owner). Disembunyikan sendiri kalau kosong atau gagal dimuat. */
(function () {
  'use strict';
  var KEY = 'am_team_v1', TTL = 3 * 60 * 1000;
  var LAB = { owner: 'OWNER', righthand: 'TANGAN KANAN', manager: 'MANAGER', admin: 'ADMIN', moderator: 'MOD' };

  function injectCss() {
    if (document.getElementById('am-team-css')) return;
    var st = document.createElement('style'); st.id = 'am-team-css';
    st.textContent =
      '.amt{margin:0 0 16px}' +
      '.amt-h{font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary);margin:0 0 8px;display:flex;align-items:center;gap:6px}' +
      '.amt-row{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch;scrollbar-width:none}' +
      '.amt-row::-webkit-scrollbar{display:none}' +
      '.amt-c{flex:none;scroll-snap-align:start;display:flex;align-items:center;gap:10px;padding:8px 14px 8px 8px;border-radius:999px;background:var(--glass-bg,rgba(255,255,255,.06));border:1px solid var(--border-glass,rgba(255,255,255,.12));max-width:78vw}' +
      '.amt-a{width:36px;height:36px;border-radius:50%;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:800;background:rgba(255,255,255,.14)}' +
      '.amt-a img{width:100%;height:100%;object-fit:cover}' +
      '.amt-t{min-width:0;line-height:1.25}' +
      '.amt-n{display:flex;align-items:center;gap:6px;font-weight:700;font-size:.88rem;white-space:nowrap}' +
      '.amt-n .badge{font-size:.62rem;padding:2px 7px}' +
      '.amt-k{font-size:.76rem;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
    document.head.appendChild(st);
  }
  function mk(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  function render(box, list) {
    box.textContent = '';
    injectCss();
    if (!list || !list.length) {
      // Kosong: user biasa tidak melihat apa-apa; owner diberi petunjuk supaya tahu kenapa belum tampil
      var me = window.Auth && window.Auth.userData;
      if (me && me.role === 'owner') {
        box.className = 'amt';
        var hint = mk('div', 'amt-k', 'Tim AM Premium belum diisi (hanya owner yang melihat petunjuk ini). Isi di Panel Owner → tab Staff → "Tim yang Ditampilkan".');
        hint.style.cssText = 'white-space:normal;padding:10px 14px;border:1px dashed rgba(255,255,255,.25);border-radius:12px';
        box.appendChild(hint); box.hidden = false;
      } else box.hidden = true;
      return;
    }
    box.className = 'amt';
    var h = mk('div', 'amt-h', 'Tim AM Premium'); box.appendChild(h);
    var row = mk('div', 'amt-row');
    list.forEach(function (m) {
      var c = mk('div', 'amt-c'), a = mk('div', 'amt-a');
      if (m.photo) { var im = document.createElement('img'); im.src = m.photo; im.alt = ''; im.loading = 'lazy'; a.appendChild(im); }
      else a.textContent = String(m.name || '?').charAt(0).toUpperCase();
      var t = mk('div', 'amt-t'), n = mk('div', 'amt-n');
      n.appendChild(mk('span', null, m.name));
      var b = mk('span', 'badge badge-' + (m.role || 'user'), LAB[m.role] || String(m.role || '').toUpperCase()); n.appendChild(b);
      t.appendChild(n);
      if (m.task) t.appendChild(mk('div', 'amt-k', m.task));
      c.append(a, t); row.appendChild(c);
    });
    box.appendChild(row); box.hidden = false;
  }

  function cached() { try { var o = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (o && Date.now() - o.t < TTL) return o.d; } catch (e) { /* abaikan */ } return null; }

  window.AMTeam = {
    // Panggil setelah login siap (Auth.init selesai).
    mount: async function (id) {
      var box = document.getElementById(id); if (!box) return;
      var c = cached(); if (c) render(box, c);
      try {
        var r = await AMApp.apiCall('GET', '/api/auth/team'); var d = (r && r.data) || [];
        try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) { /* abaikan */ }
        render(box, d);
      } catch (e) { if (!c) box.hidden = true; }
    },
  };
})();
