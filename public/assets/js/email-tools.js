/* Alat tabel Email Sistem: urutkan, filter status, dan tombol hapus massal. Dipakai di Owner & Admin. */
(function (root) {
  'use strict';
  function statusOf(e) {
    if (e.status === 'in_use' || e.status === 'used') return 'in_use';
    if (e.status === 'disabled' || e.authorized === false || (e.status && e.status !== 'available')) return 'disabled';
    return 'available';
  }
  var ORDER = { available: ['available', 'in_use', 'disabled'], in_use: ['in_use', 'available', 'disabled'], disabled: ['disabled', 'available', 'in_use'] };
  function apply(list, st) {
    var out = list.filter(function (e) { return st.filter === 'all' || statusOf(e) === st.filter; });
    var byName = function (a, b) { return String(a.email || '').localeCompare(String(b.email || '')); };
    if (st.sort === 'name-desc') out.sort(function (a, b) { return byName(b, a); });
    else if (ORDER[st.sort]) {
      var rank = ORDER[st.sort];
      out.sort(function (a, b) { return rank.indexOf(statusOf(a)) - rank.indexOf(statusOf(b)) || byName(a, b); });
    } else out.sort(byName);
    return out;
  }
  var SORTS = [['name', 'Nama A-Z'], ['name-desc', 'Nama Z-A'], ['available', 'Aktif dulu'], ['in_use', 'Digunakan dulu'], ['disabled', 'Nonaktif dulu']];
  var FILTERS = [['all', 'Semua'], ['available', 'Aktif'], ['in_use', 'Digunakan'], ['disabled', 'Nonaktif']];
  var LABEL = { all: 'Semua', available: 'Aktif', in_use: 'Digunakan', disabled: 'Nonaktif' };

  // Pasang kontrol ke dalam elemen `host`. Mengembalikan state { sort, filter } yang selalu mutakhir.
  function mount(host, opts) {
    var st = { sort: 'name', filter: 'all' };
    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px';
    function sel(items, key) {
      var s = document.createElement('select'); s.className = 'form-input'; s.style.cssText = 'width:auto;padding:8px 10px;font-size:.8rem';
      items.forEach(function (it) { var o = document.createElement('option'); o.value = it[0]; o.textContent = it[1]; s.appendChild(o); });
      s.addEventListener('change', function () { st[key] = s.value; paintBtn(); opts.onChange(); });
      return s;
    }
    var sSort = sel(SORTS, 'sort'), sFil = sel(FILTERS, 'filter');
    sSort.setAttribute('aria-label', 'Urutkan'); sFil.setAttribute('aria-label', 'Tampilkan');
    var del = document.createElement('button'); del.type = 'button'; del.className = 'btn btn-secondary';
    del.style.cssText = 'padding:8px 12px;font-size:.8rem;color:var(--text-error)';
    function paintBtn() { del.textContent = st.filter === 'all' ? 'Hapus Semua' : 'Hapus Semua ' + LABEL[st.filter]; }
    del.addEventListener('click', function () { opts.onDelete(st.filter, LABEL[st.filter]); });
    wrap.appendChild(sSort); wrap.appendChild(sFil); wrap.appendChild(del);
    paintBtn();
    host.insertBefore(wrap, host.firstChild);
    return st;
  }
  var api = { statusOf: statusOf, apply: apply, mount: mount, SORTS: SORTS, FILTERS: FILTERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EmailTools = api;
})(typeof window !== 'undefined' ? window : globalThis);
