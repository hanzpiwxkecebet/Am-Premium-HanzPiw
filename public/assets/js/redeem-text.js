// Teks siap kirim untuk kode redeem (format WhatsApp: *tebal*). Dipakai halaman Owner & Admin.
(function (root) {
  var TZ = 'Asia/Jakarta';

  function expiryMs(e) {
    if (typeof e === 'number' && isFinite(e)) return e;
    if (typeof e === 'string' && e.trim()) {
      var raw = e.trim(), t = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw + 'T23:59:59+07:00') : Date.parse(raw);
      return isFinite(t) ? t : null;
    }
    return null;
  }

  function rewardOf(c) {
    var v = String(c.value == null ? '' : c.value).trim();
    if (c.type === 'limit') return '+' + v + ' limit generate';
    if (c.type === 'premium') return 'Premium ' + v + ' hari';
    if (c.type === 'text') return 'Hadiah kejutan \u{1F381}';
    var p = v.split(':'), k = (p[0] || '').toLowerCase();
    if (k === 'mystery') return 'Kotak misteri, hadiah diacak \u{1F381}';
    if (k === 'chain') return 'Hadiah berantai: makin cepat makin besar \u{1F525}';
    if (k === 'xp2') return 'Booster XP x2 selama ' + (p[1] || 24) + ' jam \u{26A1}';
    if (k === 'glow') return 'Nama berkilau ' + (p[1] || 3) + ' hari \u{2728}';
    if (k === 'title') return 'Gelar "' + (p[1] || '') + '" selama ' + (p[2] || 7) + ' hari \u{1F451}';
    return 'Hadiah spesial \u{1F389}';
  }

  function build(c, origin) {
    var max = Number(c.maxUses) || 0, exp = expiryMs(c.expiresAt);
    var lines = ['\u{1F381} *KODE REDEEM BARU!*'];
    if (c.label) lines.push('_' + String(c.label).trim() + '_');
    lines.push('');
    lines.push('\u{1F511} Kode: *' + String(c.code || c.id || '').toUpperCase() + '*');
    lines.push('\u{1F3AF} Hadiah: ' + rewardOf(c));
    lines.push('\u{1F465} Kuota: ' + (max > 0 ? max + ' pengguna' : 'Tanpa batas pengguna'));
    if (exp) {
      var d = new Date(exp);
      var day = d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
      var hm = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });
      lines.push('\u{23F3} Berlaku sampai: ' + day + ' (' + hm + ' WIB)');
    } else {
      lines.push('\u{23F3} Berlaku: Tanpa batas waktu');
    }
    lines.push('');
    lines.push('\u{1F4F2} Cara klaim:');
    lines.push('1. Buka ' + (origin || ''));
    lines.push('2. Masuk ke menu *Redeem*');
    lines.push('3. Masukkan kode di atas');
    if (max > 0) { lines.push(''); lines.push('Kuota terbatas, siapa cepat dia dapat! \u{1F525}'); }
    return lines.join('\n');
  }

  // Tampilkan teks dalam kotak yang bisa diedit + tombol Salin
  function show(c, title) {
    var text = build(c, root.location && root.location.origin);
    var m = root.Utils.createModal(title || 'Teks kode redeem', '<textarea class="form-input" id="redeem-text-box" rows="13" style="width:100%;font-family:var(--font-mono);font-size:0.8rem;line-height:1.5;resize:vertical"></textarea>', [
      { label: 'Tutup', action: 'cancel', class: 'btn-secondary' },
      { label: 'Salin teks', action: 'copy', class: 'btn-primary', close: false, onClick: async function () {
        var box = root.document.getElementById('redeem-text-box');
        var ok = await root.Utils.copyText(box.value);
        if (ok) root.Toast.success('Teks disalin, tinggal kirim ke channel'); else root.Toast.error('Gagal menyalin, tekan lama di teks untuk menyalin manual');
      } }
    ]);
    root.document.getElementById('redeem-text-box').value = text;
    return m;
  }

  var api = { build: build, show: show, expiryMs: expiryMs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RedeemText = api;
})(typeof window !== 'undefined' ? window : globalThis);
