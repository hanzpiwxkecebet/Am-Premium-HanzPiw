// Banner profil: video/gambar di belakang kartu profil (dashboard & halaman profil).
(function () {
  var DEFAULT_URL = 'https://pomf2.lain.la/f/ff5aa6oc.mp4';
  if (!document.getElementById('bn-css')) {
    var st = document.createElement('style'); st.id = 'bn-css';
    st.textContent = '.has-bn{position:relative;overflow:hidden}.has-bn>*:not(.bn-bg){position:relative;z-index:1}'
      + '.bn-bg{position:absolute;inset:0;z-index:0;overflow:hidden;border-radius:inherit;pointer-events:none;background:transparent}'
      + '.bn-bg video,.bn-bg img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .5s}.bn-bg video.on,.bn-bg img.on{opacity:1}.has-bn>*:not(.bn-bg){text-shadow:0 1px 6px rgba(0,0,0,.7)}'
      + '.bn-bg::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,.25))}';
    document.head.appendChild(st);
  }
  function media(url, kind) {
    if (kind === 'video') {
      var v = document.createElement('video');
      v.src = url; v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
      v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('loop', ''); v.setAttribute('autoplay', '');
      v.preload = 'auto'; v.disablePictureInPicture = true;
      var go = function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
      v.addEventListener('loadeddata', go); v.addEventListener('playing', function () { v.classList.add('on'); }); setTimeout(go, 300);
      return v;
    }
    var i = document.createElement('img'); i.alt = ''; i.src = url; i.decoding = 'async'; i.onload = function () { i.classList.add('on'); }; return i;
  }
  function attach(el, b) {
    if (!el) return;
    var old = el.querySelector(':scope > .bn-bg'); if (old) old.remove();
    var url = b && b.url ? b.url : DEFAULT_URL;
    var kind = b && b.url ? b.kind : 'video';
    var wrap = document.createElement('div'); wrap.className = 'bn-bg';
    var m = media(url, kind);
    m.addEventListener('error', function () {
      if (url !== DEFAULT_URL) { wrap.textContent = ''; wrap.appendChild(media(DEFAULT_URL, 'video')); } else wrap.remove();
    });
    wrap.appendChild(m);
    el.classList.add('has-bn');
    el.insertBefore(wrap, el.firstChild);
  }
  window.Banner = { attach: attach, DEFAULT_URL: DEFAULT_URL };
})();
