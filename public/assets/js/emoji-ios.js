// Emoji gaya iOS (Apple) untuk isi chat. Emoji di teks diganti gambar; kalau gambar gagal dimuat, kembali ke emoji bawaan perangkat.
(function () {
  'use strict';
  if (window.AMEmoji) return;
  var BASE = 'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/';
  var RE;
  try {
    RE = new RegExp('(?:[\\u{1F1E6}-\\u{1F1FF}]{2}|[#*0-9]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])?)*)', 'gu');
  } catch (e) { RE = null; }

  function code(s, keepFe0f) {
    var out = [];
    for (var i = 0; i < s.length;) {
      var cp = s.codePointAt(i); i += cp > 0xFFFF ? 2 : 1;
      if (!keepFe0f && cp === 0xFE0F) continue;
      out.push(cp.toString(16));
    }
    return out.join('-');
  }

  function img(ch) {
    var im = document.createElement('img');
    im.className = 'emj'; im.alt = ch; im.draggable = false; im.loading = 'lazy'; im.decoding = 'async';
    var tries = [code(ch, true), code(ch, false)];
    if (tries[0] === tries[1]) tries.pop();
    var n = 0;
    im.src = BASE + tries[0] + '.png';
    im.onerror = function () {
      n++;
      if (n < tries.length) { im.src = BASE + tries[n] + '.png'; return; }
      var t = document.createTextNode(ch);
      if (im.parentNode) im.parentNode.replaceChild(t, im);
    };
    return im;
  }

  function render(root) {
    if (!RE || !root) return;
    try {
      if (window.AMDataSaver && AMDataSaver.active()) return;
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), list = [], n;
      while ((n = w.nextNode())) {
        var p = n.parentNode;
        if (!p || /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(p.nodeName) || (p.closest && p.closest('.emj, [contenteditable="true"]'))) continue;
        RE.lastIndex = 0;
        if (RE.test(n.nodeValue)) list.push(n);
      }
      list.forEach(function (node) {
        var txt = node.nodeValue, frag = document.createDocumentFragment(), last = 0, m;
        RE.lastIndex = 0;
        while ((m = RE.exec(txt))) {
          // angka/simbol polos (©, ™, dll tanpa VS16) tetap teks agar tidak aneh
          if (/^[\u00A9\u00AE\u203C\u2049\u2122\u2139\u2194-\u2199\u21A9\u21AA]$/.test(m[0])) continue;
          if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
          frag.appendChild(img(m[0]));
          last = m.index + m[0].length;
        }
        if (last === 0) return;
        if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
        node.parentNode.replaceChild(frag, node);
      });
    } catch (e) { /* abaikan: tetap tampil emoji bawaan */ }
  }

  window.AMEmoji = { render: render };
})();
