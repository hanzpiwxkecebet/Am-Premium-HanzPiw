// Mining Tycoon & Idle Factory: tampilan tycoon (stasiun, pekerja, manajer). Angka dihitung server.
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const THEME = {
    miner: { ic: ['\u{1FAA8}', '\u{1F7E4}', '\u26D3\uFE0F', '\u{1F7E1}', '\u{1F48E}', '\u{1F52E}'], worker: '\u{1F477}', crate: '\u{1F9F1}', sign: ['Tambang', 'Pasar'] },
    factory: { ic: ['\u{1FAB5}', '\u{1F529}', '\u{1FA9F}', '\u2699\uFE0F', '\u{1F50C}', '\u{1F680}'], worker: '\u{1F9D1}\u200D\u{1F527}', crate: '\u{1F4E6}', sign: ['Gudang', 'Pasar'] },
  };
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

  function create(ctx) {
    const th = THEME[ctx.id] || THEME.miner;
    const el = document.createElement('div'); el.className = 'gt';
    ctx.stage.appendChild(el);
    let st = null, base = 0, hasArt = !!window.MineArt, timer = 0, busy = false, mult = 1, hidAt = 0;
    const $ = (s) => el.querySelector(s);
    const nowS = () => st.now + (Date.now() - base);
    const boosting = () => st.boost.until > nowS();
    const factor = () => (boosting() ? 2 : 1);
    const curRes = () => st.res + st.rate * (Date.now() - base) / 1000;
    const storedOf = (s) => (s.manager ? 0 : Math.min(s.cap, s.stored + s.income * factor() * (Date.now() - base) / 1000));

    // biaya & jumlah level untuk pilihan x1/x10/x100/Max
    function plan(s, res) {
      if (s.maxed || s.up == null) return { n: 0, cost: 0 };
      const want = mult === 'max' ? 500 : mult;
      let n = 0, cost = 0, c = s.up;
      while (n < want && s.level + n < 500) { if (mult === 'max' && cost + c > res) break; cost += c; c = Math.floor(c * 1.15); n++; if (mult !== 'max' && n >= want) break; }
      return { n: n || (mult === 'max' ? 0 : 1), cost: n ? cost : s.up };
    }
    function render() {
      const sign = th.sign;
      let h = '<div class="gt-top"><div class="gt-cash"><b id="gt-n"></b><span>' + esc(st.resName) + '</span></div><div class="gt-rate" id="gt-r"></div>' +
        '<div class="gt-bar"><button class="gt-btn" data-act="boost"></button><button class="gt-btn coin" data-act="cash"></button><button class="gt-btn rank" data-act="rank">Peringkat</button></div>' +
        '<div class="gt-mult">' + [1, 10, 100, 'max'].map((m) => '<button data-m="' + m + '" class="' + (m === mult ? 'on' : '') + '">' + (m === 'max' ? 'Max' : 'x' + m) + '</button>').join('') + '</div></div>' +
        '<div class="gt-sign"><span>' + sign[0] + '</span><span>' + sign[1] + '</span></div>';
      if (st.mine) {
        const m = st.mine, part = (key, p, name, icon) => '<div class="gt-part' + (m.limit === key ? ' warn' : '') + '" data-part="' + key + '"><div class="gt-pic">' + icon + '</div>' +
          '<div class="gt-mgr2' + (p.manager ? ' on' : '') + '">\u{1F474}</div><b>' + name + '</b><span class="gt-plv">Level ' + p.level + '</span><span class="gt-pcap" data-pc="' + key + '"></span>' +
          (m.limit === key ? '<em class="gt-lim">Penghambat</em>' : '') + (p.next ? '<small>Level ' + p.next + ' \u2192 x2</small>' : '') +
          '<div class="gt-pbtn">' + (p.manager ? '' : '<button class="gt-hire" data-hire="' + (key === 'el' ? 'e' : 'w') + '">Manajer \u00b7 ' + fmt(p.hire) + '</button>') +
          '<button class="gt-up" data-up="' + (key === 'el' ? 'e' : 'w') + '"></button></div></div>';
        h += '<div class="gt-surf"><canvas class="gt-cv" data-cv="surface"></canvas><div class="gt-flow" id="gt-flow"></div><div class="gt-parts">' + part('el', m.elev, 'Elevator', '\u{1F3D7}\uFE0F') + part('wa', m.ware, 'Gudang', '\u{1F3E0}') + '</div></div>';
      }
      st.stations.forEach((s) => {
        h += '<div class="gt-room' + (st.mine ? ' gt-mine' : hasArt ? ' gt-fac' : '') + ' r' + s.k + (s.locked ? ' locked' : '') + '" data-k="' + s.k + '">';
        if (s.locked) {
          h += '<div class="gt-name">' + esc(s.name) + '</div><button class="gt-unlock" data-unlock="' + s.k + '">Buka \u00b7 <i>' + fmt(s.unlock) + '</i></button>';
        } else {
          if (st.mine || hasArt) h += '<div class="gt-scene gt-scene-cv"><div class="gt-lvl">Level ' + s.level + '</div><canvas class="gt-cv" data-cv="' + (st.mine ? 'shaft' : 'station') + '" data-k="' + s.k + '"></canvas><div class="gt-stored" data-st="' + s.k + '"></div><div class="gt-w" data-w="' + s.k + '" hidden></div></div>' +
            '<div class="gt-info"><div class="gt-name">' + esc(s.name) + '</div><div class="gt-inc" data-inc="' + s.k + '"></div>' + (s.next ? '<div class="gt-mile">Level ' + s.next + ' \u2192 x2</div>' : '') + '</div>' +
            '<div class="gt-btns">' + (s.manager ? '' : '<button class="gt-hire" data-hire="' + s.k + '">Manajer \u00b7 ' + fmt(s.hire) + '</button>') + '<button class="gt-up" data-up="' + s.k + '"></button></div>';
          else h += '<div class="gt-scene"><div class="gt-lvl">Level ' + s.level + '</div><div class="gt-ic">' + th.ic[s.k] + '</div>' +
            '<div class="gt-mgr' + (s.manager ? ' on' : '') + '">\u{1F474}</div><div class="gt-w" data-w="' + s.k + '">' + th.worker + '<em>' + th.crate + '</em></div>' +
            '<div class="gt-stored" data-st="' + s.k + '"></div></div>' +
            '<div class="gt-info"><div class="gt-name">' + esc(s.name) + '</div><div class="gt-inc" data-inc="' + s.k + '"></div>' +
            (s.next ? '<div class="gt-mile">Level ' + s.next + ' \u2192 x2</div>' : '') + '</div>' +
            '<div class="gt-btns">' + (s.manager ? '' : '<button class="gt-hire" data-hire="' + s.k + '">Manajer \u00b7 ' + fmt(s.hire) + '</button>') +
            '<button class="gt-up" data-up="' + s.k + '"></button></div>';
        }
        h += '</div>';
      });
      el.innerHTML = h;
      if (window.MineArt) {
        MineArt.clear();
        el.querySelectorAll('[data-cv=station]').forEach((cv) => { const k = Number(cv.dataset.k); MineArt.add(cv, 'station', () => { const s = st.stations.find((x) => x.k === k); const sv = s.manager ? 1 : (s.cap ? storedOf(s) / s.cap : 0); return { k, level: s.level, manager: s.manager, stored: sv, boost: boosting(), active: s.manager || sv < 0.999 }; }); });
        const sf = el.querySelector('[data-cv=surface]');
        if (sf) MineArt.add(sf, 'surface', () => ({ elev: st.mine.elev.level, ware: st.mine.ware.level, flow: st.rate > 0 ? 1 : 0, boost: boosting(), limit: st.mine.limit }));
        el.querySelectorAll('[data-cv=shaft]').forEach((cv) => {
          const k = Number(cv.dataset.k);
          MineArt.add(cv, 'shaft', () => { const s = st.stations.find((x) => x.k === k); const sv = s.manager ? 1 : (s.cap ? storedOf(s) / s.cap : 0); return { k, level: s.level, manager: s.manager, stored: sv, boost: boosting(), active: s.manager || sv < 0.999 }; });
        });
      }
      tick();
    }
    function tick() {
      if (!st) return;
      const res = curRes();
      $('#gt-n').textContent = fmt(res);
      $('#gt-r').textContent = '+' + fmt(st.rate * 60) + '/menit' + (boosting() ? ' \u00b7 Boost x2' : '');
      const bt = $('[data-act=boost]'), ns = nowS();
      if (boosting()) { bt.textContent = 'Boost ' + mmss(st.boost.until - ns); bt.disabled = true; }
      else if (ns >= st.boost.readyAt) { bt.textContent = 'Boost x2'; bt.disabled = false; }
      else { bt.textContent = 'Boost ' + mmss(st.boost.readyAt - ns); bt.disabled = true; }
      const ct = $('[data-act=cash]'), coins = Math.min(Math.floor(res / st.cash.per), st.cash.coinsLeft);
      ct.textContent = 'Tukar ' + (coins > 0 ? '+' + coins + ' Coins' : 'Coins'); ct.disabled = res < st.cash.min || st.cash.coinsLeft <= 0;
      if (st.mine) {
        const m = st.mine, mx = factor() / (boosting() ? 1 : 1);
        $('#gt-flow').textContent = 'Tambang ' + fmt(m.P) + '/dtk  \u2192  Elevator ' + fmt(m.E) + '  \u2192  Gudang ' + fmt(m.W);
        [['el', m.elev, 'e'], ['wa', m.ware, 'w']].forEach(([key, p, ch]) => {
          const c = el.querySelector('[data-pc="' + key + '"]'); if (c) c.textContent = fmt(p.cap) + '/dtk';
          const hb = el.querySelector('[data-hire="' + ch + '"]'); if (hb) hb.disabled = res < p.hire;
          const pl = plan(p, res), ub = el.querySelector('[data-up="' + ch + '"]');
          ub.textContent = p.maxed ? 'MAX' : '\u2B06 ' + (pl.n > 1 ? '+' + pl.n + ' \u00b7 ' : '') + fmt(pl.cost); ub.disabled = p.maxed || pl.n < 1 || res < pl.cost;
        });
      }
      st.stations.forEach((s) => {
        const room = el.querySelector('.gt-room[data-k="' + s.k + '"]'); if (!room) return;
        if (s.locked) { room.querySelector('.gt-unlock').disabled = res < s.unlock; return; }
        const sv = storedOf(s), inc = s.income * factor();
        room.querySelector('[data-inc="' + s.k + '"]').textContent = '+' + fmt(inc) + '/dtk';
        const sb = room.querySelector('[data-st="' + s.k + '"]');
        sb.textContent = s.manager ? '' : (sv >= 1 ? '+' + fmt(sv) : ''); sb.classList.toggle('full', !s.manager && sv >= s.cap - 0.01);
        room.classList.toggle('ready', !s.manager && sv >= 1);
        const w = room.querySelector('[data-w="' + s.k + '"]'); w.classList.toggle('run', s.manager || sv < s.cap - 0.01);
        const hb = room.querySelector('[data-hire="' + s.k + '"]'); if (hb) hb.disabled = res < s.hire;
        const p = plan(s, res), ub = room.querySelector('[data-up="' + s.k + '"]');
        ub.textContent = s.maxed ? 'MAX' : '\u2B06 ' + (p.n > 1 ? '+' + p.n + ' \u00b7 ' : '') + fmt(p.cost);
        ub.disabled = s.maxed || p.n < 1 || res < p.cost;
      });
    }
    function apply(s) { st = s; base = Date.now(); render(); }
    async function call(path, body) {
      if (busy) return null; busy = true;
      try { const r = await ctx.api('POST', '/api/games/idle/' + path, Object.assign({ g: ctx.id }, body)); apply(r.data); return r.data; }
      catch (e) { ctx.toast(e.message || 'Gagal'); try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (x) { /* abaikan */ } return null; }
      finally { busy = false; }
    }
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (b && b.dataset.m) { mult = b.dataset.m === 'max' ? 'max' : Number(b.dataset.m); el.querySelectorAll('.gt-mult button').forEach((x) => x.classList.toggle('on', x === b)); tick(); return; }
      if (b && !b.disabled) {
        const kid = (v) => (v === 'e' || v === 'w' ? v : Number(v));
        if (b.dataset.up) { await call('upgrade', { k: kid(b.dataset.up), n: mult }); ctx.sfx('place'); }
        else if (b.dataset.hire) { await call('hire', { k: kid(b.dataset.hire) }); ctx.sfx('merge'); }
        else if (b.dataset.unlock) { await call('unlock', { k: Number(b.dataset.unlock) }); ctx.sfx('clear'); }
        else if (b.dataset.act === 'rank') { ctx.board(); }
        else if (b.dataset.act === 'boost') { await call('boost', {}); ctx.sfx('clear'); }
        else if (b.dataset.act === 'cash') { const r = await call('cashout', {}); if (r && r.paid) { ctx.toast('+' + r.paid.coins + ' Coins' + (r.paid.xp ? ' \u00b7 +' + r.paid.xp + ' XP' : '')); ctx.sfx('win'); } }
        return;
      }
      const room = e.target.closest('.gt-room.ready');   // ketuk stasiun tanpa manajer: ambil hasil
      if (room && !b) { await call('collect', { k: Number(room.dataset.k) }); ctx.sfx('eat'); }
    });
    (async () => {
      try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); }
      catch (e) { el.innerHTML = '<div class="gk-msg">' + esc(e.message || 'Gagal memuat') + '</div>'; return; }
      timer = setInterval(tick, 200);
      document.addEventListener('visibilitychange', async () => {
        if (document.hidden) { hidAt = Date.now(); return; }
        if (hidAt && Date.now() - hidAt > 20000) { try { apply((await ctx.api('GET', '/api/games/idle?g=' + ctx.id)).data); } catch (e) { /* abaikan */ } }
      });
    })();
    return { destroy() { clearInterval(timer); if (window.MineArt) MineArt.clear(); el.remove(); } };
  }
  if (window.GameKit) { window.GameKit.register('factory', { create }); }
})();
