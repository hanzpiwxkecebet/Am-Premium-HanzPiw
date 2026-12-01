// Panduan 3 langkah untuk user baru (muncul sekali di Dashboard; bisa dibuka lagi dari Profil).
(function () {
  'use strict';
  if (window.AMOnboarding) return;
  var KEY = 'am_onb_done';
  function t(id, en) { return window.I18n ? I18n.t(id, en) : id; }
  function done() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; } }
  function mark() { try { localStorage.setItem(KEY, '1'); } catch (e) { /* abaikan */ } }

  function steps() {
    return [
      { icon: 'bolt', title: t('Generate akun premium', 'Generate premium accounts'), text: t('Buka menu Generator, pilih email sistem atau email sendiri, lalu tekan Mulai Generate. Satu proses memakai 1 limit harian.', 'Open Generator, choose a system email or your own, then press Start Generating. Each run uses 1 daily limit.') },
      { icon: 'ticket', title: t('Tambah limit dengan Redeem & Referral', 'Get more limit with Redeem & Referral'), text: t('Punya kode redeem? Masukkan di menu Redeem. Ajak teman lewat kode referral di Profil: kalian berdua dapat bonus limit.', 'Have a redeem code? Enter it in Redeem. Invite friends with your referral code in Profile: you both get bonus limit.') },
      { icon: 'chat', title: t('Ngobrol & dengar musik', 'Chat & listen to music'), text: t('Gabung Global Chat (ada room, DM, stiker, voice note). Tombol speaker di atas memutar playlist, bisa shuffle, favorit, dan lirik.', 'Join Global Chat (rooms, DMs, stickers, voice notes). The speaker button on top plays the playlist with shuffle, favorites and lyrics.') },
    ];
  }

  function show() {
    if (document.getElementById('am-onb')) return;
    var S = steps(), i = 0;
    var ov = document.createElement('div'); ov.id = 'am-onb';
    ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(4px)';
    var box = document.createElement('div');
    box.style.cssText = 'width:100%;max-width:360px;border-radius:22px;padding:26px 22px 20px;text-align:center;background:var(--bg-secondary,#1b1b1f);color:var(--text-primary,#fff);border:1px solid var(--border-glass,rgba(255,255,255,.15));box-shadow:0 20px 60px rgba(0,0,0,.5)';
    var ic = document.createElement('div'); ic.style.cssText = 'font-size:2.8rem;margin-bottom:8px';
    var h = document.createElement('div'); h.style.cssText = 'font-weight:800;font-size:1.1rem;margin-bottom:8px';
    var p = document.createElement('div'); p.style.cssText = 'font-size:.9rem;line-height:1.55;color:var(--text-secondary,#bbb);min-height:84px';
    var dots = document.createElement('div'); dots.style.cssText = 'display:flex;gap:6px;justify-content:center;margin:12px 0 16px';
    var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px';
    var skip = document.createElement('button'), next = document.createElement('button');
    skip.type = next.type = 'button';
    skip.className = 'btn btn-secondary'; next.className = 'btn btn-primary';
    skip.style.flex = '1'; next.style.flex = '2';
    skip.textContent = t('Lewati', 'Skip');
    function close() { mark(); ov.remove(); }
    function paint() {
      var s = S[i];
      ic.textContent = ''; var ii = document.createElement('i'); ii.className = 'ic ic-' + s.icon; ic.appendChild(ii); h.textContent = s.title; p.textContent = s.text;
      next.textContent = i === S.length - 1 ? t('Mulai!', "Let's go!") : t('Lanjut', 'Next');
      dots.textContent = '';
      S.forEach(function (_, k) { var d = document.createElement('span'); d.style.cssText = 'width:' + (k === i ? 22 : 8) + 'px;height:8px;border-radius:8px;background:' + (k === i ? 'var(--neon-blue,#4da3ff)' : 'rgba(127,127,127,.4)') + ';transition:width .2s'; dots.appendChild(d); });
    }
    skip.addEventListener('click', close);
    next.addEventListener('click', function () { if (i >= S.length - 1) close(); else { i++; paint(); } });
    row.appendChild(skip); row.appendChild(next);
    box.append(ic, h, p, dots, row); ov.appendChild(box); document.body.appendChild(ov);
    paint();
  }

  window.AMOnboarding = { show: show, maybeShow: function () { if (!done()) setTimeout(show, 1200); } };
})();
