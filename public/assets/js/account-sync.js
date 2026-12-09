// Dijalankan di semua menu setelah login: sidik perangkat (anti akun kembar), kode referral tertunda, dan push notifikasi.
(function () {
  'use strict';
  if (window.AMAccount) return;
  var LS = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }, del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } } };

  function deviceId() {
    var d = LS.get('am_did');
    if (d && /^[a-f0-9]{16,40}$/.test(d)) return d;
    var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
    d = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    LS.set('am_did', d);
    return d;
  }

  async function syncDevice() {
    var last = Number(LS.get('am_dev_ts')) || 0;
    var u = ''; try { u = firebase.auth().currentUser.uid; } catch (e) { u = ''; }
    // Ganti akun di HP yang sama -> langsung dilaporkan (jangan menunggu 12 jam), supaya 1 HP 1 akun terdeteksi seketika
    if (u && LS.get('am_dev_u') === u && Date.now() - last < 12 * 3600 * 1000) return true;
    await AMApp.apiCall('POST', '/api/auth/device', { did: deviceId() });
    LS.set('am_dev_ts', String(Date.now()));
    if (u) LS.set('am_dev_u', u);
    return true;
  }

  async function applyPendingRef() {
    var code = LS.get('am_ref');
    if (!code) return;
    try {
      var r = await AMApp.apiCall('POST', '/api/auth/referral', { code: code });
      LS.del('am_ref');
      try { Toast.success(r.message || 'Referral berhasil'); } catch (e) { /* abaikan */ }
    } catch (e) {
      // "perangkat belum terverifikasi" -> coba lagi nanti; selain itu kode dibuang supaya tidak mengulang terus
      if (!/belum terverifikasi/i.test(e.message || '')) LS.del('am_ref');
    }
  }

  // ─── Push ───────────────────────────────────────────────────
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function urlB64ToUint8(s) { var p = '='.repeat((4 - s.length % 4) % 4), b = (s + p).replace(/-/g, '+').replace(/_/g, '/'), r = atob(b), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  async function pushState() {
    if (!pushSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    try { var reg = await navigator.serviceWorker.getRegistration(); var sub = reg && await reg.pushManager.getSubscription(); return sub ? 'on' : 'off'; } catch (e) { return 'off'; }
  }
  async function pushEnable() {
    if (!pushSupported()) throw new Error('Browser ini tidak mendukung push notifikasi');
    var k = await AMApp.apiCall('GET', '/api/auth/push-key');
    if (!k.data || !k.data.enabled) throw new Error('Push belum diaktifkan oleh owner');
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Izin notifikasi ditolak');
    var reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(k.data.key) });
    await AMApp.apiCall('POST', '/api/auth/push', { subscription: sub.toJSON() });
    return true;
  }
  async function pushDisable() {
    var reg = await navigator.serviceWorker.getRegistration();
    var sub = reg && await reg.pushManager.getSubscription();
    if (sub) { try { await AMApp.apiCall('POST', '/api/auth/push/remove', { endpoint: sub.endpoint }); } catch (e) { /* abaikan */ } await sub.unsubscribe(); }
    return true;
  }

  var tries = 0;
  function boot() {
    if (!window.AMApp || !window.AMApp.apiCall) return;
    syncDevice().then(applyPendingRef).catch(function () {
      if (++tries < 5) setTimeout(boot, 8000 * tries);   // belum login / jaringan lambat
    });
  }

  window.AMAccount = { deviceId: deviceId, pushState: pushState, pushEnable: pushEnable, pushDisable: pushDisable, pushSupported: pushSupported, start: function () { setTimeout(boot, 2500); } };
})();
