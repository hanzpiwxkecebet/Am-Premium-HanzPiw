/* Api streak DM. Warna & efek api berbeda per tier: 3, 5, 10, 50, 100, 300, 500, 1000+ hari.
   Emoji ditulis dengan escape unicode supaya aman dari masalah charset. */
(function (root) {
  'use strict';
  var FIRE = '\u{1F525}';
  var TIERS = [3, 5, 10, 50, 100, 300, 500, 1000];
  var NAMES = { 3: 'Api Oranye', 5: 'Api Merah', 10: 'Api Emas', 50: 'Api Biru', 100: 'Api Ungu', 300: 'Api Magenta', 500: 'Api Kristal', 1000: 'Api Pelangi' };
  var WIB = 7 * 3600 * 1000;

  var CSS = '' +
    '.sk{display:inline-flex;align-items:center;gap:1px;font-weight:800;line-height:1;vertical-align:middle;white-space:nowrap}' +
    '.sk i{font-style:normal;display:inline-block;transform-origin:50% 90%;animation:skFlick 1.1s ease-in-out infinite}' +
    '.sk b{font-size:.78em;letter-spacing:.2px;text-shadow:0 0 6px var(--skc,#ff7a00)}' +
    '.sk-3{--skc:#ff8a1f}.sk-3 i{filter:drop-shadow(0 0 3px #ff8a1f)}' +
    '.sk-5{--skc:#ff2d2d}.sk-5 i{filter:hue-rotate(-18deg) saturate(1.5) drop-shadow(0 0 4px #ff2d2d);animation-duration:.95s}' +
    '.sk-10{--skc:#ffd23a}.sk-10 i{filter:hue-rotate(22deg) brightness(1.25) saturate(1.6) drop-shadow(0 0 5px #ffd23a);animation-duration:.85s}' +
    '.sk-50{--skc:#2fa8ff}.sk-50 i{filter:hue-rotate(190deg) saturate(1.8) drop-shadow(0 0 6px #2fa8ff);animation-duration:.8s}' +
    '.sk-100{--skc:#a855f7}.sk-100 i{filter:hue-rotate(250deg) saturate(1.8) drop-shadow(0 0 7px #a855f7);animation-duration:.75s}' +
    '.sk-300{--skc:#ff3fd0}.sk-300 i{filter:hue-rotate(300deg) saturate(2) drop-shadow(0 0 8px #ff3fd0);animation-duration:.7s}' +
    '.sk-500{--skc:#7ff6ff}.sk-500 i{filter:hue-rotate(165deg) brightness(1.5) saturate(1.3) drop-shadow(0 0 9px #7ff6ff) drop-shadow(0 0 3px #fff);animation:skFlick .65s ease-in-out infinite,skSpark 1.6s linear infinite}' +
    '.sk-1000{--skc:#fff}.sk-1000 i{animation:skFlick .6s ease-in-out infinite,skRainbow 2.4s linear infinite;filter:saturate(2) drop-shadow(0 0 10px #fff)}.sk-1000 b{background:linear-gradient(90deg,#f43f5e,#f59e0b,#22c55e,#06b6d4,#6366f1,#d946ef);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none}' +
    '.sk-lg{font-size:1.25rem}.sk-lg b{font-size:.7em}' +
    '@keyframes skFlick{0%,100%{transform:scale(1) rotate(-2deg)}30%{transform:scale(1.12,1.2) rotate(2deg)}60%{transform:scale(.96,1.06) rotate(-1deg)}}' +
    '@keyframes skRainbow{to{filter:hue-rotate(360deg) saturate(2) drop-shadow(0 0 10px #fff)}}' +
    '@keyframes skSpark{0%,100%{opacity:1}50%{opacity:.78}}' +
    '@media (prefers-reduced-motion:reduce){.sk i{animation:none!important}}' +
    'html.datasaver .sk i{animation:none!important}';

  function inject() {
    if (typeof document === 'undefined' || document.getElementById('sk-css')) return;
    var s = document.createElement('style'); s.id = 'sk-css'; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function tierOf(n) { var t = 0; for (var i = 0; i < TIERS.length; i++) if (n >= TIERS[i]) t = TIERS[i]; return t; }
  function dayStr(ms) { return new Date(ms + WIB).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  // Hitungan yang masih hidup: hari terakhir selesai kemarin atau hari ini
  function alive(entry, now) {
    if (!entry || !entry.sd || !entry.st) return 0;
    return daysBetween(entry.sd, dayStr(now || Date.now())) <= 1 ? Number(entry.st) || 0 : 0;
  }
  // Streak belum "diamankan" hari ini (terakhir selesai kemarin)
  function atRisk(entry, now) {
    var n = alive(entry, now);
    return n >= 3 && entry.sd !== dayStr(now || Date.now());
  }
  function badge(count, large) {
    inject();
    count = Number(count) || 0;
    var t = tierOf(count);
    if (!t) return null;
    var w = document.createElement('span');
    w.className = 'sk sk-' + t + (large ? ' sk-lg' : '');
    w.title = NAMES[t] + ' \u00B7 ' + count + ' hari';
    var i = document.createElement('i'); i.textContent = FIRE;
    var b = document.createElement('b'); b.textContent = String(count);
    w.appendChild(i); w.appendChild(b);
    return w;
  }
  function rewardText(r) {
    var p = [];
    if (r.xp) p.push('+' + r.xp + ' XP');
    if (r.limit) p.push('+' + r.limit + ' limit');
    if (r.days) p.push('+' + r.days + ' hari Premium');
    return p.join(', ');
  }
  // Pesan untuk Toast setelah mengirim DM; null kalau tidak ada yang perlu diumumkan
  function message(s) {
    if (!s) return null;
    if (s.rewards && s.rewards.length) {
      var last = s.rewards[s.rewards.length - 1];
      return { kind: 'success', text: FIRE + ' Streak ' + last.tier + ' hari! Hadiah: ' + (rewardText(last.mine) || 'tercapai') };
    }
    if (s.done && s.count >= 3) return { kind: 'info', text: FIRE + ' Streak ' + s.count + ' hari dengan temanmu' };
    return null;
  }

  var api = { TIERS: TIERS, NAMES: NAMES, tierOf: tierOf, alive: alive, atRisk: atRisk, badge: badge, message: message, rewardText: rewardText, dayStr: dayStr, inject: inject };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StreakFx = api;
})(typeof window !== 'undefined' ? window : globalThis);
