// Mining Tycoon v2: tambang bertingkat dengan lift menerus di sisi kiri. Angka dihitung server.
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function fmt(n) {
    n = Number(n) || 0;
    const U = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (let i = 0; i < U.length; i++) {
      if (n < U[i][0]) continue;
      const x = n / U[i][0]; let t = x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2);
      if (parseFloat(t) >= 1000 && i > 0) return '1' + U[i - 1][1];
      if (t.indexOf('.') >= 0) t = t.replace(/0+$/, '').replace(/\.$/, '');   // hanya buang nol di belakang koma: 220 tetap 220
      return t + U[i][1];
    }
    return n >= 100 ? String(Math.floor(n)) : n >= 10 ? n.toFixed(1).replace(/\.0$/, '') : (n.toFixed(2).replace(/\.?0+$/, '') || '0');
  }
  const mmss = (ms) => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); };
  const SVG_EL = '<svg viewBox="0 0 24 24" width="26" height="26"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 11l3-3 3 3M9 15l3 3 3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_WA = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 10l9-6 9 6v10H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="12" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

  function create(ctx) {
    const el = document.createElement('div'); el.className = 'mn';
    ctx.stage.appendChild(el);
    let st = null, base = 0, timer = 0, busy = false, mult = 1, hidAt = 0, stops = [0, 0], mineW = 360;
    const $ = (s) => el.querySelector(s);
    const nowS = () => st.now + (Date.now() - base);
    const boosting = () => st.boost.until > nowS();
    const factor = () => (boosting() ? 2 : 1);
    const curRes = () => st.res + st.rate * (Date.now() - base) / 1000;
    const storedOf = (s) => (s.manager ? 0 : Math.min(s.cap, s.stored + s.income * factor() * (Date.now() - base) / 1000));
    const rowsOpen = () => st.stations.filter((s) => !s.locked).length;

    function plan(s, res) {
      if (s.maxed || s.up == null) return { n: 0, cost: 0 };
      const want = mult === 'max' ? 500 : mult;
      let n = 0, cost = 0, c = s.up;
      while (n < want && s.level + n < 500) { if (mult === 'max' && cost + c > res) break; cost += c; c = Math.floor(c * 1.15); n++; }
      return { n: n || (mult === 'max' ? 0 : 1), cost: n ? cost : s.up };
    }
    const facCard = (key, p, name, svg, ch) => '<div class="mn-fac' + (st.mine.limit === key ? ' warn' : '') + '"><div class="mn-fic">' + svg + '</div>' +
      '<div class="mn-ftx"><b>' + name + (p.manager ? ' <i>' + GI.svg('star') + '</i>' : '') + '</b><span>Level ' + p.level + ' \u00b7 <em data-pc="' + key + '"></em></span>' +
      (st.mine.limit === key ? '<u>Penghambat</u>' : p.next ? '<small>Level ' + p.next + ' \u2192 x2</small>' : '') + '</div>' +
      '<div class="mn-fbt">' + (p.manager ? '' : '<button class="mn-hire" data-hire="' + ch + '">Manajer \u00b7 ' + fmt(p.hire) + '</button>') + '<button class="mn-up" data-up="' + ch + '"></button></div></div>';

    function render() {
      const m = st.mine;
      let h = '<div class="mn-head"><div class="mn-cash"><span class="mn-coin"></span><b id="mn-n"></b><em>' + esc(st.resName) + '</em></div>' +
        '<div class="mn-chain" id="mn-chain"></div>' +
        '<div class="mn-bar"><button class="mn-btn" data-act="boost"></button><button class="mn-btn coin" data-act="cash"></button><button class="mn-btn rank" data-act="rank">Peringkat</button></div>' +
        '<div class="mn-mult">' + [1, 10, 100, 'max'].map((x) => '<button data-m="' + x + '" class="' + (x === mult ? 'on' : '') + '">' + (x === 'max' ? 'Max' : 'x' + x) + '</button>').join('') + '</div></div>';
      h += '<div class="mn-view" id="mn-view"><canvas class="mn-sf" data-mcv="surface"></canvas>';
      let idx = 0;
      st.stations.forEach((s) => {
        if (s.locked) { h += '<div class="mn-row locked"><div class="mn-lock"><b>' + esc(s.name) + '</b><button class="mn-unlock" data-unlock="' + s.k + '">Buka \u00b7 <i>' + fmt(s.unlock) + '</i></button></div></div>'; return; }
        h += '<div class="mn-row r' + s.k + '" data-k="' + s.k + '"><div class="mn-scene"><canvas class="mn-cv" data-mcv="shaft" data-k="' + s.k + '" data-idx="' + (idx++) + '"></canvas>' +
          '<div class="mn-lv">Level ' + s.level + '</div><div class="mn-stored" data-st="' + s.k + '"></div></div>' +
          '<div class="mn-info"><div class="mn-nm"><b>' + esc(s.name) + '</b><span data-inc="' + s.k + '"></span>' + (s.next ? '<small>Level ' + s.next + ' \u2192 x2</small>' : '') + '</div>' +
          '<div class="mn-bt">' + (s.manager ? '' : '<button class="mn-hire" data-hire="' + s.k + '">Manajer \u00b7 ' + fmt(s.hire) + '</button>') + '<button class="mn-up" data-up="' + s.k + '"></button></div></div></div>';
      });
      h += '<canvas class="mn-lift" id="mn-lift"></canvas></div>';
      h += '<div class="mn-facs">' + facCard('el', m.elev, 'Elevator', SVG_EL, 'e') + facCard('wa', m.ware, 'Gudang', SVG_WA, 'w') + '</div>';
      el.innerHTML = h;
      if (window.MineArt) {
        MineArt.clear();
        const nR = rowsOpen();
        MineArt.add($('[data-mcv=surface]'), 'msurface', () => ({ elev: st.mine.elev.level, ware: st.mine.ware.level, flow: st.rate > 0 ? 1 : 0, boost: boosting(), limit: st.mine.limit, nRows: nR }));
        el.querySelectorAll('[data-mcv=shaft]').forEach((cv) => {
          const k = Number(cv.dataset.k), idxn = Number(cv.dataset.idx);
          MineArt.add(cv, 'mshaft', () => { const s = st.stations.find((x) => x.k === k); const sv = s.manager ? 1 : (s.cap ? storedOf(s) / s.cap : 0); return { k, idx: idxn, nRows: nR, level: s.level, manager: s.manager, stored: sv, boost: boosting(), active: s.manager || sv < 0.999 }; });
        });
        MineArt.add($('#mn-lift'), 'lift', () => ({ stops, boost: boosting(), mineW }));
      }
      layout(); tick();
    }
    // posisi lantai tiap lapisan (px) relatif ke kotak tambang, dipakai kanvas lift
    function layout() {
      const v = $('#mn-view'); if (!v) return;
      const vr = v.getBoundingClientRect(); mineW = vr.width; const sc = mineW / 360, out = [];
      const sf = v.querySelector('[data-mcv=surface]'); out.push(sf.getBoundingClientRect().top - vr.top + 84 * sc);
      v.querySelectorAll('[data-mcv=shaft]').forEach((cv) => out.push(cv.getBoundingClientRect().top - vr.top + 88 * sc));
      stops = out;
      const lf = $('#mn-lift'); if (lf) { lf.style.width = Math.round(56 * sc) + 'px'; }
    }
    // suara yang disinkronkan dengan animasi: lift memakai jadwal liftState yang sama dengan kanvas, penambang memakai siklus kerja yang sama
    let sndTimer = 0, lPrev = null, lastHit = {}, lastDrop = {};
    function soundLoop() {
      if (!st || !window.MineArt || document.hidden || document.documentElement.classList.contains('lite')) { ctx.hum(false); return; }
      const sp = boosting() ? 2 : 1, t = performance.now() / 1000, nR = rowsOpen(), TAU = Math.PI * 2, vh = window.innerHeight;
      const ls = MineArt.liftState(t, nR, sp);
      ctx.hum(ls.kind === 'move', sp === 2 ? 1.35 : 1);
      const key = ls.kind + ':' + (ls.row == null ? '' : ls.row);
      if (lPrev !== null && key !== lPrev) {
        if (ls.kind === 'load') { ctx.sfx('ding'); setTimeout(() => ctx.sfx('ore'), 220); }
        else if (ls.kind === 'unload') { ctx.sfx('clunk'); ctx.sfx('pour'); setTimeout(() => ctx.sfx('coin'), 650); }
        else if (ls.kind === 'move' && lPrev.indexOf('move') !== 0) ctx.sfx('clunk');
      }
      lPrev = key;
      let n = 0;
      el.querySelectorAll('[data-mcv=shaft]').forEach((cv) => {
        const k = Number(cv.dataset.k), s = st.stations.find((x) => x.k === k); if (!s || s.locked) return;
        const sv = s.manager ? 1 : (s.cap ? storedOf(s) / s.cap : 0); if (!(s.manager || sv < 0.999)) return;
        const r = cv.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh) return;
        const nW = Math.max(1, Math.min(3, 1 + Math.floor(s.level / 30))), cyc = Math.max(1.8, 4.4 - s.level / 70) / sp;
        for (let i = 0; i < nW; i++) {
          const u = t / cyc + i / nW, ph = u % 1, id = k + ':' + i;
          if (ph < 0.42) { const q = Math.floor(((ph / 0.42) * TAU * 3 + i - Math.PI / 2) / TAU + 1000); if (lastHit[id] !== undefined && lastHit[id] !== q && n < 2) { ctx.sfx('pick'); n++; } lastHit[id] = q; } else lastHit[id] = undefined;
          const m = Math.floor(u);
          if (ph >= 0.7 && ph < 0.78 && lastDrop[id] !== m) { lastDrop[id] = m; if (n < 2) { ctx.sfx('thud'); n++; } }
        }
      });
    }
    function tick() {
      if (!st) return;
      const res = curRes(), ns = nowS(), m = st.mine;
      $('#mn-n').textContent = fmt(res);
      $('#mn-chain').innerHTML = '<span class="' + (m.limit ? '' : 'ok') + '">Tambang ' + fmt(m.P) + '</span><i>\u203A</i><span class="' + (m.limit === 'el' ? 'bad' : '') + '">Elevator ' + fmt(m.E) + '</span><i>\u203A</i><span class="' + (m.limit === 'wa' ? 'bad' : '') + '">Gudang ' + fmt(m.W) + '</span>' +
        '<em>+' + fmt(st.rate * 60) + '/menit' + (boosting() ? ' \u00b7 Boost x2' : '') + '</em>';
      const bt = $('[data-act=boost]');
      if (boosting()) { bt.textContent = 'Boost ' + mmss(st.boost.until - ns); bt.disabled = true; }
      else if (ns >= st.boost.readyAt) { bt.textContent = 'Boost x2'; bt.disabled = false; }
      else { bt.textContent = 'Boost ' + mmss(st.boost.readyAt - ns); bt.disabled = true; }
      const ct = $('[data-act=cash]'), coins = Math.min(Math.floor(res / st.cash.per), st.cash.coinsLeft);
      ct.textContent = 'Tukar ' + (coins > 0 ? '+' + coins + ' Coins' : 'Coins'); ct.disabled = res < st.cash.min || st.cash.coinsLeft <= 0;
      [['el', m.elev, 'e'], ['wa', m.ware, 'w']].forEach(([key, p, ch]) => {
        const c = el.querySelector('[data-pc="' + key + '"]'); if (c) c.textContent = fmt(p.cap) + '/dtk';
        const hb = el.querySelector('[data-hire="' + ch + '"]'); if (hb) hb.disabled = res < p.hire;
        const pl = plan(p, res), ub = el.querySelector('[data-up="' + ch + '"]');
        ub.innerHTML = p.maxed ? 'MAX' : GI.svg('up') + ' ' + (pl.n > 1 ? '+' + pl.n + ' \u00b7 ' : '') + fmt(pl.cost); ub.disabled = p.maxed || pl.n < 1 || res < pl.cost;
      });
      st.stations.forEach((s) => {
        const row = el.querySelector('.mn-row[data-k="' + s.k + '"]');
        if (s.locked) { const ub = el.querySelector('[data-unlock="' + s.k + '"]'); if (ub) ub.disabled = res < s.unlock; return; }
        if (!row) return;
        const sv = storedOf(s);
        row.querySelector('[data-inc="' + s.k + '"]').textContent = '+' + fmt(s.income * factor()) + '/dtk';
        const sb = row.querySelector('[data-st="' + s.k + '"]'); sb.textContent = !s.manager && sv >= 1 ? '+' + fmt(sv) : ''; sb.classList.toggle('full', !s.manager && sv >= s.cap - 0.01);
        row.classList.toggle('ready', !s.manager && sv >= 1);
        const hb = row.querySelector('[data-hire="' + s.k + '"]'); if (hb) hb.disabled = res < s.hire;
        const p = plan(s, res), ub = row.querySelector('[data-up="' + s.k + '"]');
        ub.innerHTML = s.maxed ? 'MAX' : GI.svg('up') + ' ' + (p.n > 1 ? '+' + p.n + ' \u00b7 ' : '') + fmt(p.cost); ub.disabled = s.maxed || p.n < 1 || res < p.cost;
      });
    }
    function apply(s) { const had = st; st = s; base = Date.now(); render(); }
    async function call(path, body) {
      if (busy) return null; busy = true;
      try { const r = await ctx.api('POST', '/api/games/idle/' + path, Object.assign({ g: ctx.id }, body)); apply(r.data); return r.data; }
      catch (e) { ctx.toast(e.message || 'Gagal'); try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (x) { /* abaikan */ } return null; }
      finally { busy = false; }
    }
    const kid = (v) => (v === 'e' || v === 'w' ? v : Number(v));
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (b && b.dataset.m) { mult = b.dataset.m === 'max' ? 'max' : Number(b.dataset.m); el.querySelectorAll('.mn-mult button').forEach((x) => x.classList.toggle('on', x === b)); tick(); return; }
      if (b && !b.disabled) {
        if (b.dataset.up) { const r = await call('upgrade', { k: kid(b.dataset.up), n: mult }); if (r) ctx.sfx('up'); }
        else if (b.dataset.hire) { const r = await call('hire', { k: kid(b.dataset.hire) }); if (r) ctx.sfx('hire'); }
        else if (b.dataset.unlock) { const r = await call('unlock', { k: Number(b.dataset.unlock) }); if (r) ctx.sfx('unlock'); }
        else if (b.dataset.act === 'rank') { ctx.board(); }
        else if (b.dataset.act === 'boost') { const r = await call('boost', {}); if (r) ctx.sfx('boost'); }
        else if (b.dataset.act === 'cash') { const r = await call('cashout', {}); if (r && r.paid) { ctx.toast('+' + r.paid.coins + ' Coins' + (r.paid.xp ? ' \u00b7 +' + r.paid.xp + ' XP' : '')); ctx.sfx('cash'); } }
        return;
      }
      const row = e.target.closest('.mn-row.ready');
      if (row && !b) { const r = await call('collect', { k: Number(row.dataset.k) }); if (r) ctx.sfx('coin'); }
    });
    window.addEventListener('resize', layout);
    (async () => {
      try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); }
      catch (e) { el.innerHTML = '<div class="gk-msg">' + esc(e.message || 'Gagal memuat') + '</div>'; return; }
      timer = setInterval(() => { tick(); }, 200);
      sndTimer = setInterval(soundLoop, 50);
      setInterval(layout, 1500);
      document.addEventListener('visibilitychange', async () => {
        if (document.hidden) { hidAt = Date.now(); return; }
        if (hidAt && Date.now() - hidAt > 20000) { try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (e) { /* abaikan */ } }
      });
    })();
    return { destroy() { clearInterval(timer); clearInterval(sndTimer); ctx.hum(false); if (window.MineArt) MineArt.clear(); window.removeEventListener('resize', layout); el.remove(); } };
  }
  if (window.GameKit) window.GameKit.register('miner', { create });
})();
