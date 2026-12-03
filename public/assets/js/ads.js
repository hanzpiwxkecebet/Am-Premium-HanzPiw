// Popup iklan: tampil sekali sehari di Home, isi diatur owner (system/ads lewat /api/public/status).
(function () {
  'use strict';
  var KEY = 'am_ad_day';
  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function seen() { try { return localStorage.getItem(KEY) === today(); } catch (e) { return false; } }
  function mark() { try { localStorage.setItem(KEY, today()); } catch (e) { /* abaikan */ } }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  var CSS = '' +
    '.adp{position:fixed;inset:0;z-index:5000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(8,8,12,.62);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);animation:adpIn .25s ease-out}' +
    '@keyframes adpIn{from{opacity:0}to{opacity:1}}@keyframes adpUp{from{opacity:0;transform:translateY(26px) scale(.96)}to{opacity:1;transform:none}}' +
    '.adp-card{position:relative;width:100%;max-width:400px;max-height:92vh;display:flex;flex-direction:column;border-radius:28px;overflow:hidden;background:#fffdf8;color:#2b2418;box-shadow:0 24px 70px rgba(0,0,0,.45);animation:adpUp .32s cubic-bezier(.2,.9,.3,1.1)}' +
    '.adp-x{position:absolute;top:12px;right:12px;z-index:3;width:38px;height:38px;border-radius:50%;border:0;background:rgba(255,255,255,.92);color:#2b2418;box-shadow:0 2px 10px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;font-size:1.1rem;cursor:pointer;padding:0}' +
    '.adp-track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch}.adp-track::-webkit-scrollbar{display:none}' +
    '.adp-slide{flex:0 0 100%;scroll-snap-align:center;display:flex;flex-direction:column;min-width:0}' +
    '.adp-hero{height:170px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 30% 20%,#fff 0,#f1ece0 70%);border-bottom:3px solid #2b2418}' +
    '.adp-hero img{height:128px;width:auto;max-width:78%;object-fit:contain}' +
    '.adp-body{padding:20px 22px 6px}' +
    '.adp-tag{display:inline-block;font:800 .68rem/1 inherit;letter-spacing:.14em;padding:6px 10px;border-radius:8px;background:#dff5d6;color:#1c6b25;border:1.5px solid #1c6b25;margin-bottom:12px}' +
    '.adp-title{margin:0 0 8px;font-size:1.22rem;font-weight:900;line-height:1.25;text-transform:uppercase;letter-spacing:-.01em}' +
    '.adp-text{margin:0 0 4px;font-size:.88rem;line-height:1.6;color:#6a604d;overflow-wrap:anywhere}' +
    '.adp-foot{padding:14px 22px 20px;display:flex;flex-direction:column;align-items:center;gap:10px}' +
    '.adp-go{display:flex;align-items:center;justify-content:center;width:100%;min-height:50px;padding:0 18px;border-radius:999px;background:linear-gradient(135deg,#25d366,#0d8f7a);color:#fff;font:800 .86rem/1 inherit;letter-spacing:.06em;text-decoration:none;text-align:center;box-shadow:0 8px 20px rgba(13,143,122,.35)}' +
    '.adp-go:active{transform:scale(.98)}' +
    '.adp-dots{display:flex;gap:7px;justify-content:center}.adp-dot{width:8px;height:8px;border-radius:50%;background:#d6cdb8;border:0;padding:0;transition:all .2s}.adp-dot.on{width:22px;border-radius:6px;background:#2b2418}' +
    '.adp-later{border:0;background:none;color:#8a7f69;font:700 .78rem/1 inherit;letter-spacing:.12em;text-transform:uppercase;padding:8px 14px;cursor:pointer}';

  function build(ads) {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var ov = el('div', 'adp'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Iklan');
    var card = el('div', 'adp-card'); ov.appendChild(card);
    var x = el('button', 'adp-x'); var xi = document.createElement('i'); xi.className = 'ic ic-x'; x.appendChild(xi); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); card.appendChild(x);
    var track = el('div', 'adp-track'); card.appendChild(track);
    ads.forEach(function (a) {
      var s = el('div', 'adp-slide');
      var hero = el('div', 'adp-hero'); var im = document.createElement('img'); im.src = '/assets/img/logo-full.png'; im.alt = ''; im.decoding = 'async'; hero.appendChild(im); s.appendChild(hero);
      var b = el('div', 'adp-body'); b.appendChild(el('span', 'adp-tag', a.label || 'IKLAN')); b.appendChild(el('h2', 'adp-title', a.title)); if (a.text) b.appendChild(el('p', 'adp-text', a.text)); s.appendChild(b);
      var f = el('div', 'adp-foot'); var go = el('a', 'adp-go', a.button || 'BUKA'); go.href = a.url; go.target = '_blank'; go.rel = 'noopener noreferrer'; f.appendChild(go); s.appendChild(f);
      track.appendChild(s);
    });
    var tail = el('div', 'adp-foot'); tail.style.paddingTop = '0';
    var dots = [];
    if (ads.length > 1) {
      var dw = el('div', 'adp-dots');
      ads.forEach(function (_, i) { var d = el('button', 'adp-dot' + (i === 0 ? ' on' : '')); d.type = 'button'; d.setAttribute('aria-label', 'Iklan ' + (i + 1)); d.addEventListener('click', function () { track.scrollTo({ left: track.clientWidth * i, behavior: 'smooth' }); }); dots.push(d); dw.appendChild(d); });
      tail.appendChild(dw);
      track.addEventListener('scroll', function () { var i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); dots.forEach(function (d, k) { d.classList.toggle('on', k === i); }); }, { passive: true });
    }
    var later = el('button', 'adp-later', 'Nanti saja'); later.type = 'button'; tail.appendChild(later); card.appendChild(tail);
    function close() { document.removeEventListener('keydown', onKey); ov.remove(); st.remove(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    x.addEventListener('click', close); later.addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    mark();
    return ov;
  }

  async function init() {
    if (seen()) return;
    var d;
    try { d = (await (await fetch('/api/public/status', { cache: 'no-store' })).json()).data; } catch (e) { return; }
    var ads = ((d && d.ads) || []).filter(function (a) { return a && a.title && /^https:\/\//.test(a.url); });
    if (!d || d.adsEnabled === false || !ads.length || seen()) return;
    // User baru: tunggu panduan awal (onboarding) selesai dulu supaya tidak bertumpuk
    var waited = 0;
    (function tryShow() {
      if (seen()) return;
      if (document.getElementById('am-onb') && waited < 120000) { waited += 2000; setTimeout(tryShow, 2000); return; }
      build(ads);
    })();
  }
  window.AMAds = { show: init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 1500); });
  else setTimeout(init, 1500);
})();
