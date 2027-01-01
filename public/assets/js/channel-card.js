/* Kartu "Kode Saluran" di Dashboard: buka saluran, masukkan kode, klaim hadiah harian. Ikon dari GI (gicons.js). */
(function () {
  'use strict';
  if (window.AMChannel) return;
  var KEY = 'am_ch_c';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ico(n) { return window.GI ? GI.svg(n) : ''; }
  function save(d) { try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) { /* abaikan */ } if (window.Nav && Nav._chDot) Nav._chDot(); }
  function load() { return AMApp.apiCall('GET', '/api/channel/today').then(function (r) { save(r.data); return r.data; }); }
  function left(ms) { var m = Math.max(0, Math.round((ms - Date.now()) / 60000)), h = Math.floor(m / 60); return h > 0 ? h + ' jam ' + (m % 60) + ' mnt' : m + ' mnt'; }

  function paint(el, d) {
    var chips = '';
    if (d.active) chips = '<span class="chc-chip">' + ico('coin') + '+' + d.coins + '</span>' + (d.xp ? '<span class="chc-chip">XP +' + d.xp + '</span>' : '');
    if (d.streak) chips += '<span class="chc-chip hot">' + ico('flame') + d.streak + ' hari</span>';
    var body;
    if (d.active && !d.claimed) {
      body = '<div class="chc-row"><input type="text" class="chc-in" id="chc-code" placeholder="Kode" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="btn btn-primary chc-go" id="chc-go">Klaim</button></div>';
    } else if (d.active) {
      body = '<div class="chc-done"><i class="ic ic-check"></i> Sudah diklaim</div>';
    } else body = '';
    el.innerHTML = '<div class="glass-card chc' + (d.active && !d.claimed ? ' on' : '') + '">' +
      '<div class="chc-top"><span class="chc-ic">' + ico('megaphone') + '</span><div class="chc-t"><b>Kode Saluran</b>' + (d.active ? '<small>' + left(d.until) + '</small>' : '') + '</div>' + (d.badge ? '<span class="chc-badge" title="Member Saluran">' + ico('member') + '</span>' : '') + '</div>' +
      (chips ? '<div class="chc-chips">' + chips + '</div>' : '') + body +
      '<a class="btn btn-secondary chc-open" href="' + esc(d.link) + '" target="_blank" rel="noopener">' + ico('megaphone') + ' Buka Saluran</a></div>';
    var go = el.querySelector('#chc-go'), inp = el.querySelector('#chc-code');
    if (go) {
      var run = function () {
        var code = inp.value.trim(); if (!code) return;
        go.disabled = true;
        AMApp.apiCall('POST', '/api/channel/claim', { code: code }).then(function (r) {
          var x = r.data; if (window.Toast) Toast.success('+' + x.coins + ' Coins' + (x.xp ? ' \u00b7 +' + x.xp + ' XP' : ''));
          return load().then(function (d2) { paint(el, d2); });
        }).catch(function (e) { go.disabled = false; if (window.Toast) Toast.error((e && e.message) || 'Gagal klaim'); });
      };
      go.addEventListener('click', run);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
    }
  }
  window.AMChannel = {
    mount: function (id) {
      var el = document.getElementById(id); if (!el) return Promise.resolve();
      return load().then(function (d) { paint(el, d); el.hidden = false; if (location.hash === '#saluran') { try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* abaikan */ } } }).catch(function () { /* belum login / gagal: kartu tetap tersembunyi */ });
    }
  };
})();
