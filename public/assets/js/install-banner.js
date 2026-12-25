// Banner kecil "Install aplikasi" di dashboard. Bisa ditutup (muncul lagi setelah 7 hari).
(function () {
  'use strict';
  var KEY = 'am_install_dismiss';
  function st() { try { return (window.top.AMInstall && window.top.AMInstall.status()) || 'none'; } catch (e) { return 'none'; } }
  function dismissed() { try { var t = +localStorage.getItem(KEY) || 0; return Date.now() - t < 7 * 864e5; } catch (e) { return false; } }
  function mount(id) {
    var box = document.getElementById(id);
    if (!box || dismissed()) return;
    var tries = 0;
    (function check() {
      var s = st();
      if (s === 'installed') return;
      if (['ready', 'ios', 'manual'].indexOf(s) < 0) { if (++tries < 6) setTimeout(check, 700); return; }
      box.hidden = false;
      box.innerHTML = '<div class="glass-card" style="display:flex;align-items:center;gap:10px;padding:10px 14px;margin-bottom:12px">' +
        '<span style="flex:1;font-size:13px">Pasang sebagai aplikasi biar lebih cepat dibuka.</span>' +
        '<button type="button" class="btn btn-primary btn-sm" data-i="go">Install</button>' +
        '<button type="button" class="btn btn-sm" data-i="x" aria-label="Tutup"><i class="ic ic-x"></i></button></div>';
      box.addEventListener('click', function (e) {
        var k = e.target && e.target.getAttribute && e.target.getAttribute('data-i');
        if (k === 'x') { try { localStorage.setItem(KEY, String(Date.now())); } catch (er) {} box.hidden = true; }
        if (k === 'go') { location.href = '/pages/profile.html#install'; }
      });
    })();
  }
  window.AMInstallBanner = { mount: mount };
})();
