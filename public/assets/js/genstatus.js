/* Status generator untuk user: stok Email Sistem, beban proses, dan perkiraan waktu kirim verifikasi.
   Data dari /api/generator/stock. Dipasang di Dashboard dan Generator. Gagal memuat = bar tersembunyi (tidak mengganggu halaman). */
(function () {
  'use strict';
  var last = null, timer = null, boxes = [], notify = false;
  var LV = { banyak: ['Banyak', 'var(--text-success,#34d399)'], sedikit: ['Menipis', 'var(--text-warning,#fbbf24)'], habis: ['Habis', 'var(--text-error,#f87171)'] };
  var LD = { lancar: ['Lancar', 'var(--text-success,#34d399)'], ramai: ['Ramai', 'var(--text-warning,#fbbf24)'], padat: ['Padat', 'var(--text-error,#f87171)'] };

  function injectCss() {
    if (document.getElementById('am-gs-css')) return;
    var s = document.createElement('style'); s.id = 'am-gs-css';
    s.textContent =
      '.amgs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}' +
      '.amgs-c{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;font-size:.78rem;font-weight:600;background:var(--bg-glass,rgba(255,255,255,.06));border:1px solid var(--border-glass,rgba(255,255,255,.12));color:var(--text-secondary,#bbb)}' +
      '.amgs-c b{color:var(--text-primary,#fff);font-weight:800}' +
      '.amgs-d{width:8px;height:8px;border-radius:50%;flex:none}';
    document.head.appendChild(s);
  }
  function chip(label, val, color) {
    var c = document.createElement('span'); c.className = 'amgs-c';
    var d = document.createElement('i'); d.className = 'amgs-d'; d.style.background = color; c.appendChild(d);
    c.appendChild(document.createTextNode(label + ' '));
    var b = document.createElement('b'); b.textContent = val; c.appendChild(b);
    return c;
  }
  function T(id, en) { return window.I18n && I18n.t ? I18n.t(id, en) : id; }
  function render() {
    if (!last) return;
    injectCss();
    boxes.forEach(function (box) {
      box.textContent = ''; box.className = 'amgs';
      var lv = LV[last.level] || LV.banyak, ld = LD[last.load] || LD.lancar;
      box.appendChild(chip(T('Stok email sistem:', 'System email stock:'), T(lv[0], lv[0]) + ' (' + last.available + ')', lv[1]));
      box.appendChild(chip(T('Beban proses:', 'Load:'), T(ld[0], ld[0]), ld[1]));
      if (last.estSec) box.appendChild(chip(T('Kirim verifikasi ±', 'Send verification ~'), last.estSec + ' ' + T('dtk', 'sec'), 'var(--text-secondary,#9ca3af)'));
      box.hidden = false;
    });
  }
  function load() {
    if (document.hidden) return Promise.resolve();
    return AMApp.apiCall('GET', '/api/generator/stock').then(function (r) {
      var d = r && r.data; if (!d) return;
      if (notify && last && d.available > last.available && window.Toast && Toast.info) Toast.info(T('Stok email sistem bertambah: ', 'System email stock increased: ') + d.available + T(' tersedia', ' available'));
      last = d; render();
    }).catch(function () { /* diam: bar tetap seperti terakhir */ });
  }
  function every() { return window.AMDataSaver && AMDataSaver.on() ? 45000 : 20000; }
  function loop() { clearTimeout(timer); timer = setTimeout(function () { load().then(loop); }, every()); }

  window.AMGenStatus = {
    mount: function (id, opts) {
      var box = document.getElementById(id); if (!box) return;
      if (opts && opts.notify) notify = true;
      boxes.push(box); box.hidden = true;
      if (last) render(); else { load().then(loop); }
    },
    eta: function () { return last && last.estSec ? last.estSec : null; },
    snapshot: function () { return last; },
  };
})();
