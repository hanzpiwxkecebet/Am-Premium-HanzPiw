// Mining Tycoon & Idle Factory: tampilan. Angka dihitung server; di sini hanya ditampilkan berjalan.
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICONS = { m1: '\u26CF\uFE0F', m2: '\u{1F529}', m3: '\u{1F69C}', m4: '\u{1F52B}', f1: '\u{1F4E6}', f2: '\u{1F527}', f3: '\u{1F916}', f4: '\u269B\uFE0F' };
  function fmt(n) {
    n = Number(n) || 0;
    const u = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (const [v, s] of u) if (n >= v) return (n / v).toFixed(n / v >= 100 ? 0 : 2).replace(/\.?0+$/, '') + s;
    return n >= 100 ? String(Math.floor(n)) : n.toFixed(n < 10 ? 1 : 0).replace(/\.0$/, '');
  }
  const mmss = (ms) => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); };

  function create(ctx) {
    const el = document.createElement('div'); el.className = 'gid';
    ctx.stage.appendChild(el);
    el.innerHTML = '<div class="gid-top"><div class="gid-res"><b id="gid-n">0</b><span id="gid-u"></span></div><div class="gid-rate" id="gid-r"></div></div>' +
      '<div class="gid-act" id="gid-a"></div><div class="gid-list" id="gid-l"></div>';
    let st = null, base = 0, timer = 0, busy = false, pend = 0, flushT = 0;
    const $ = (s) => el.querySelector(s);
    const cur = () => (st ? st.res + st.rate * (Date.now() - base) / 1000 + pend * st.tap.gain : 0);
    function apply(s) { st = s; base = Date.now(); paint(); }
    function paint() {
      $('#gid-u').textContent = st.resName;
      let a = '<button class="gid-tap" data-act="tap"></button>';
      if (st.boost) a += '<button class="gid-btn" data-act="boost"></button>';
      if (st.eff) a += '<button class="gid-btn" data-act="eff"></button>';
      a += '<button class="gid-btn coin" data-act="cash"></button>';
      $('#gid-a').innerHTML = a;
      $('#gid-l').innerHTML = st.items.map((it) => '<div class="gid-row"><div class="gid-ic">' + (ICONS[it.id] || '') + '</div><div class="gid-info"><b>' + esc(it.name) + ' <em>x' + it.count + '</em></b><span>+' + fmt(it.rate) + '/dtk</span></div><button class="gid-buy" data-item="' + it.id + '"></button></div>').join('');
      tick();
    }
    function tick() {
      if (!st) return;
      const r = cur(), now = Date.now() + (st.now - base > 0 ? 0 : 0);
      $('#gid-n').textContent = fmt(r);
      $('#gid-r').textContent = '+' + fmt(st.rate) + '/dtk' + (st.boost && st.boost.until > st.now + (Date.now() - base) ? ' \u00b7 Boost x2' : '');
      el.querySelectorAll('.gid-buy').forEach((b) => { const it = st.items.find((x) => x.id === b.dataset.item); b.textContent = fmt(it.cost); b.disabled = r < it.cost; });
      const tp = $('[data-act=tap]'); if (tp) tp.textContent = 'Produksi Manual +' + fmt(st.tap.gain);
      const bt = $('[data-act=boost]');
      if (bt) {
        const serverNow = st.now + (Date.now() - base);
        if (st.boost.until > serverNow) { bt.textContent = 'Boost ' + mmss(st.boost.until - serverNow); bt.disabled = true; }
        else if (serverNow >= st.boost.readyAt) { bt.textContent = 'Boost x2 (1 menit)'; bt.disabled = false; }
        else { bt.textContent = 'Boost siap ' + mmss(st.boost.readyAt - serverNow); bt.disabled = true; }
      }
      const ef = $('[data-act=eff]');
      if (ef) { ef.textContent = st.eff.cost == null ? 'Efisiensi MAX' : 'Efisiensi ' + st.eff.lv + '/' + st.eff.max + ' \u00b7 ' + fmt(st.eff.cost); ef.disabled = st.eff.cost == null || r < st.eff.cost; }
      const c = $('[data-act=cash]');
      const coins = Math.min(Math.floor(r / st.cash.per), st.cash.coinsLeft);
      c.textContent = 'Tukar ' + (coins > 0 ? '+' + coins + ' Coins' : 'Coins'); c.disabled = r < st.cash.min || st.cash.coinsLeft <= 0;
    }
    async function flush() {
      if (!pend) return;
      const n = pend; pend = 0;
      try { const r = await ctx.api('POST', '/api/games/idle/tap', { g: ctx.id, n }); const keep = pend; apply(r.data); pend = keep; }
      catch (e) { ctx.toast(e.message || 'Gagal'); try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (x) { /* abaikan */ } }
    }
    async function call(path, body) {
      if (busy) return; busy = true; await flush();
      try { const r = await ctx.api('POST', '/api/games/idle/' + path, Object.assign({ g: ctx.id }, body || {})); apply(r.data); return r.data; }
      catch (e) { ctx.toast(e.message || 'Gagal'); try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (x) { /* abaikan */ } }
      finally { busy = false; }
    }
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.act === 'tap') { pend++; ctx.sfx('tap'); tick(); clearTimeout(flushT); flushT = setTimeout(flush, pend >= 20 ? 0 : 450); return; }
      if (b.dataset.item) { await call('upgrade', { item: b.dataset.item }); ctx.sfx('place'); }
      else if (b.dataset.act === 'eff') { await call('upgrade', { item: 'eff' }); ctx.sfx('merge'); }
      else if (b.dataset.act === 'boost') { await call('boost'); ctx.sfx('clear'); }
      else if (b.dataset.act === 'cash') { const r = await call('cashout'); if (r && r.paid) { ctx.toast('+' + r.paid.coins + ' Coins' + (r.paid.xp ? ' \u00b7 +' + r.paid.xp + ' XP' : '')); ctx.sfx('win'); } }
    });
    (async () => {
      try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); }
      catch (e) { el.innerHTML = '<div class="gk-msg">' + esc(e.message || 'Gagal memuat') + '</div>'; return; }
      timer = setInterval(tick, 150);
      let hidAt = 0;
      document.addEventListener('visibilitychange', async () => {
        if (document.hidden) { hidAt = Date.now(); return; }
        if (hidAt && Date.now() - hidAt > 20000) { try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (e) { /* abaikan */ } }
      });
    })();
    return { destroy() { clearInterval(timer); el.remove(); } };
  }
  const reg = () => { if (window.GameKit) { window.GameKit.register('miner', { create }); window.GameKit.register('factory', { create }); } };
  reg();
})();
