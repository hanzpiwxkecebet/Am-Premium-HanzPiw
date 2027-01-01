// Tampilan RGB seluruh website — dimuat di <head> SEMUA halaman (sinkron, supaya tidak ada kedipan).
//
// Owner mengatur (panel Owner -> Sistem -> Tampilan Website):
//  - 'gray' -> tampilan abu-abu bawaan (TIDAK berubah sama sekali)
//  - 'rgb'  -> semua menu, background, kartu, tombol, form, nav, dll. berwarna RGB bergerak (tanpa abu-abu)
// Setelan di-cache di browser, lalu disegarkan dari /api/public/status di belakang layar.
// Class "dash-rgb" dipasang di <html> halaman ini DAN di halaman induk (shell), karena gambar
// background digambar di halaman induk.
(function () {
  'use strict';

  var KEY = 'dash_style';
  var KEY_TS = 'dash_style_ts';
  var TTL = 30 * 1000;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }
  function clean(v) { return v === 'rgb' ? 'rgb' : 'gray'; }

  function mark(doc, on) {
    try { if (doc && doc.documentElement) doc.documentElement.classList.toggle('dash-rgb', on); } catch (e) { /* abaikan */ }
  }

  function apply(style) {
    var on = clean(style) === 'rgb';
    mark(document, on);
    if (window.top !== window) { try { mark(window.top.document, on); } catch (e) { /* beda origin */ } }
  }

  function refresh(force) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : null;
    return fetch('/api/public/status' + (force === true ? '?t=' + Date.now() : ''), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (timer) clearTimeout(timer);
        var d = j && j.data;
        if (d && Array.isArray(d.birthdays)) lsSet(BD, JSON.stringify(d.birthdays));
        if (d && (d.layoutDefault || d.season || d.birthdays)) { lsSet(LD, d.layoutDefault === 'classic' ? 'classic' : 'v2'); lsSet(SO, d.season || 'auto'); applyLayout(); if (window.Nav && Nav.activeId != null && Nav.render) { try { Nav.render(Nav.activeId); } catch (e) { /* abaikan */ } } }
        var s = d && d.dashboardStyle;
        if (!s) return;
        s = clean(s);
        lsSet(KEY, s);
        lsSet(KEY_TS, String(Date.now()));
        apply(s);
      })
      .catch(function () { if (timer) clearTimeout(timer); });
  }

  // ---- Tata letak (baru / klasik) & tema musiman (tahun baru, natal, ramadhan, idulfitri) ----
  // Pilihan user ('am_layout') menang; kalau belum memilih, ikut bawaan owner (default: baru). User lama otomatis ikut bawaan.
  var LK = 'am_layout', LD = 'am_layout_def', SO = 'am_season_ov', DK = 'am_decor', BD = 'am_bdays';
  var SEASONS = ['christmas', 'newyear', 'ramadan', 'eid', 'birthday'];
  var B_BEFORE = 2, B_AFTER = 7;   // ulang tahun 7 Jul -> tampil 5 s/d 14 Jul
  var RAMADAN = { 2026: [[2, 18], [3, 19]], 2027: [[2, 8], [3, 9]], 2028: [[1, 28], [2, 26]], 2029: [[1, 16], [2, 14]], 2030: [[1, 5], [2, 3]] };   // cadangan kalau Intl tanpa kalender Hijriah
  function layout() { var u = lsGet(LK); if (u === 'v2' || u === 'classic') return u; return lsGet(LD) === 'classic' ? 'classic' : 'v2'; }
  function hijri(d) {
    try {
      var m = 0, dd = 0;
      new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', day: 'numeric' }).formatToParts(d).forEach(function (x) { if (x.type === 'month') m = +x.value; if (x.type === 'day') dd = +x.value; });
      return m ? [m, dd] : null;
    } catch (e) { return null; }
  }
  function seasonAuto(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    if (m === 12 && day >= 20 && day <= 25) return 'christmas';
    if ((m === 12 && day >= 26) || (m === 1 && day <= 5)) return 'newyear';
    var h = hijri(d);
    if (h) {
      if (h[0] === 9 || (h[0] === 8 && h[1] >= 28)) return 'ramadan';   // mulai 2 hari sebelum 1 Ramadhan
      if (h[0] === 10 && h[1] <= 4) return 'eid';
      return '';
    }
    var r = RAMADAN[d.getFullYear()]; if (!r) return '';
    var t = new Date(d.getFullYear(), m - 1, day).getTime(), a = new Date(d.getFullYear(), r[0][0] - 1, r[0][1]).getTime(), b = new Date(d.getFullYear(), r[1][0] - 1, r[1][1]).getTime(), D = 864e5;
    if (t >= a - 2 * D && t <= b) return 'ramadan';
    if (t > b && t <= b + 4 * D) return 'eid';
    return '';
  }
  // Ulang tahun terdekat dalam jendela tampil: { name, diff } (diff negatif = belum, 0 = hari H), atau null
  function bday(d, any) {
    var list; try { list = JSON.parse(lsGet(BD) || '[]'); } catch (e) { list = []; }
    if (!Array.isArray(list) || !list.length) return null;
    d = d || new Date();
    var t = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), D = 864e5, best = null;
    list.forEach(function (b) {
      if (!b || !b.n) return;
      for (var y = d.getFullYear() - 1; y <= d.getFullYear() + 1; y++) {
        var dd = b.d, mm = b.m;
        if (mm === 2 && dd === 29 && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) dd = 28;   // lahir 29 Feb: tahun biasa dirayakan 28 Feb
        var diff = Math.round((t - new Date(y, mm - 1, dd).getTime()) / D);
        if ((any || (diff >= -B_BEFORE && diff <= B_AFTER)) && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { name: String(b.n), role: String(b.r || ''), diff: diff };
      }
    });
    return best;
  }
  function season(d) {
    var o = lsGet(SO);
    if (o === 'none') return '';
    if (SEASONS.indexOf(o) >= 0) return o;
    return bday(d) ? 'birthday' : seasonAuto(d || new Date());
  }
  function applyLayout() {
    var l = layout(), s = season(), dec = lsGet(DK) === '0' ? 'off' : 'on';
    function put(doc) { try { var e = doc.documentElement; e.setAttribute('data-layout', l); e.setAttribute('data-season', s); e.setAttribute('data-decor', dec); } catch (x) { /* abaikan */ } }
    put(document);
    if (window.top !== window) { try { put(window.top.document); } catch (e) { /* beda origin */ } }
  }
  applyLayout();

  // 1) Terapkan cache SEKARANG (sebelum halaman tampil)
  apply(lsGet(KEY));

  // 2) Segarkan dari server kalau cache sudah lama
  var age = Date.now() - Number(lsGet(KEY_TS) || 0);
  var go = function () { if (!(age < TTL)) refresh(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true }); else go();

  window.DashStyle = { refresh: refresh, apply: apply, current: function () { return clean(lsGet(KEY)); } };
  // Dipakai menu (ganti tata letak, dekorasi musiman) dan panel owner
  window.AMLayout = {
    apply: function () { applyLayout(); if (window.Nav && Nav.activeId != null && Nav.render) Nav.render(Nav.activeId); },
    get: layout, season: season, seasonAuto: seasonAuto, bday: bday,
    set: function (v) { if (v === 'v2' || v === 'classic') lsSet(LK, v); else { try { localStorage.removeItem(LK); } catch (e) { /* abaikan */ } } this.apply(); },
    mine: function () { var u = lsGet(LK); return u === 'v2' || u === 'classic' ? u : 'default'; },
    setDecor: function (on) { lsSet(DK, on ? '1' : '0'); this.apply(); },
    decor: function () { return lsGet(DK) !== '0'; }
  };
})();
