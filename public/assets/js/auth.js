// Auth State Manager
const Auth = {
  user: null,
  userData: null,
  listeners: [],
  profilePromise: null,
  registering: false,
  _statePromise: null,

  /**
   * Inisialisasi auth. Tidak pernah menggantung: ada batas waktu di semua tahap.
   * options.waitProfile (default true): tunggu data profil dari backend (maks. ~8 detik).
   *   Isi false kalau halaman mau tampil dulu — gunakan Auth.profilePromise untuk menunggu profil.
   */
  async init(options = {}) {
    // waitProfile: true  = selalu tunggu profil backend
    //              false = tidak pernah menunggu (halaman mengatur sendiri lewat Auth.profilePromise)
    //              'auto' (default) = tunggu HANYA kalau profil belum pernah dimuat di perangkat ini
    //                (akun baru perlu dibuat dulu). Selain itu pakai profil cache dan segarkan di belakang layar.
    const waitProfile = options.waitProfile === undefined ? 'auto' : options.waitProfile;
    await AMApp.initFirebaseClient();
    const user = await this._waitForAuthState();
    this.user = user;

    if (user) {
      const cached = window.Cache ? window.Cache.get('profile:' + user.uid) : null;
      if (cached && !this.userData) this.userData = cached;
      this.profilePromise = this.loadUserData();
      if (waitProfile === true || (waitProfile === 'auto' && !cached)) await this.profilePromise;
    } else {
      this.userData = null;
      this.profilePromise = Promise.resolve(null);
    }
    return user;
  },

  _waitForAuthState(timeoutMs = 10000) {
    if (this._statePromise) return this._statePromise;
    this._statePromise = new Promise((resolve) => {
      let settled = false;
      const settle = (user) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(user);
      };
      const timer = setTimeout(() => settle(firebase.auth().currentUser || null), timeoutMs);

      firebase.auth().onAuthStateChanged(async (user) => {
        this.user = user;
        try { this.impersonationBar(user); } catch (e) { /* abaikan */ }
        if (!settled) { settle(user); return; }
        // Perubahan state berikutnya (mis. logout dari tab lain)
        if (user) await this.loadUserData(); else this.userData = null;
        this.notifyListeners(user);
      }, (err) => {
        console.warn('[Auth] onAuthStateChanged error:', err && err.message);
        settle(firebase.auth().currentUser || null);
      });
    });
    return this._statePromise;
  },

  async loadUserData() {
    try {
      const res = await AMApp.apiCall('GET', '/api/auth/profile', null, {}, 8000);
      if (res.success) {
        this.userData = res.data;
        if (window.Cache && this.user) window.Cache.set('profile:' + this.user.uid, res.data);
        this.syncAvatar(res.data.photoURL);
        this.flushLoginMethod();
      }
    } catch (e) {
      console.warn('[Auth] Could not load user data:', e.message);
    }
    return this.userData;
  },

  /** Simpan foto profil untuk menu bawah (dihapus otomatis saat logout lewat Cache.clear) */
  syncAvatar(photoURL) {
    const url = photoURL && /^data:image\//.test(photoURL) ? photoURL : '';
    if (window.Cache) { if (url) window.Cache.set('avatar', url); else window.Cache.remove('avatar'); }
    if (window.Nav && typeof window.Nav.setAvatar === 'function') window.Nav.setAvatar(url);
  },

  /**
   * Metode login dicatat di perangkat saat login, lalu dikirim ke server begitu profil termuat.
   * Dibuat begini karena halaman login langsung pindah ke dashboard (request bisa terputus kalau dikirim saat itu juga).
   */
  markLogin(method) {
    try { localStorage.setItem('am:pendingLogin', method); } catch (e) { /* abaikan */ }
  },

  flushLoginMethod() {
    let method = null;
    try { method = localStorage.getItem('am:pendingLogin'); localStorage.removeItem('am:pendingLogin'); } catch (e) { return; }
    if (!method) return;
    AMApp.apiCall('POST', '/api/auth/login-method', { method }, {}, 8000).catch(() => {});
  },

  onAuthChange(callback) {
    this.listeners.push(callback);
  },

  notifyListeners(user) {
    for (const cb of this.listeners) {
      try { cb(user, this.userData); } catch (e) { /* abaikan error listener */ }
    }
  },

  async register(name, username, email, password) {
    this.registering = true; // cegah redirect otomatis sebelum profil tersimpan
    let createdUser = null;
    try {
      // Cek username dulu supaya tidak ada akun Firebase "yatim"
      try {
        const { res: chk, data: chkData } = await AMApp.requestJson(`/api/auth/username-available?username=${encodeURIComponent(username)}`, {}, 10000);
        if (chk.ok && chkData && chkData.success && chkData.available === false) throw new Error('Username sudah digunakan');
      } catch (e) {
        if (e.message === 'Username sudah digunakan') throw e;
        // error jaringan saat pre-check: lanjutkan, server tetap validasi lagi
      }

      const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
      createdUser = cred.user;
      await createdUser.updateProfile({ displayName: name });

      // Register profile to backend
      const token = await createdUser.getIdToken();
      const { res, data } = await AMApp.requestJson('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ uid: createdUser.uid, name, username, email }),
      }, 15000);
      if (!res.ok || !data || !data.success) {
        throw new Error((data && data.message) || 'Registrasi gagal');
      }
      this.markLogin('email');
      return data;
    } catch (err) {
      // Rollback akun Firebase kalau profil gagal dibuat (best effort)
      if (createdUser) { try { await createdUser.delete(); } catch (e) { /* abaikan */ } }
      throw err;
    } finally {
      this.registering = false;
    }
  },

  async loginEmail(email, password, method = 'email') {
    const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
    this.markLogin(method);
    return cred;
  },

  async loginUsername(username, password) {
    // Server memverifikasi username+password dan membalas custom token (email tidak pernah dikirim ke klien)
    const { res, data } = await AMApp.requestJson('/api/auth/login-username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    }, 15000);
    if (!data || !data.success || !data.data || !data.data.customToken) {
      throw new Error((data && data.message) || (res.ok ? 'Username atau password salah' : 'Server bermasalah, coba lagi'));
    }
    const cred = await firebase.auth().signInWithCustomToken(data.data.customToken);
    this.markLogin('username');
    return cred;
  },

  async loginGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      const cred = await firebase.auth().signInWithPopup(provider);
      this.markLogin('google');
      return cred;
    } catch (err) {
      // Popup diblokir browser (sering di HP) -> pakai redirect
      if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
        this.markLogin('google');
        // Redirect ke Google tidak bisa di dalam iframe (Google melarang di-iframe): keluar dulu ke halaman login penuh
        if (window.top !== window) {
          try { sessionStorage.setItem('am_google_redirect', '1'); window.top.location.href = '/login?_embed=1'; } catch (e) { throw err; }
          return null;
        }
        await firebase.auth().signInWithRedirect(provider);
        return null;
      }
      throw err;
    }
  },

  /** Dipakai login.html saat halaman dibuka penuh (bukan iframe) setelah popup diblokir */
  async loginGoogleRedirect() {
    const provider = new firebase.auth.GoogleAuthProvider();
    this.markLogin('google');
    await firebase.auth().signInWithRedirect(provider);
  },

  /** Penanda "login sebagai user" (owner): tombol melayang + tombol kembali ke akun owner */
  async impersonationBar(user) {
    const old = document.getElementById('imp-bar');
    if (!user) { if (old) old.remove(); return; }
    let claims = {};
    try { claims = (await user.getIdTokenResult()).claims || {}; } catch (e) { return; }
    if (!claims.impersonatedBy) { if (old) old.remove(); return; }
    if (old) return;
    const bar = document.createElement('div');
    bar.id = 'imp-bar';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:2147483000;display:flex;align-items:center;gap:10px;max-width:calc(100% - 24px);padding:8px 8px 8px 14px;border-radius:999px;background:rgba(255,170,0,0.96);color:#1a1200;font:600 12px/1.2 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,0.45)';
    const label = document.createElement('span');
    label.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    label.textContent = 'Login sebagai @' + (claims.impersonatedName || 'user') + ' · hanya lihat';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Kembali';
    btn.style.cssText = 'border:0;border-radius:999px;padding:7px 14px;background:#1a1200;color:#ffb400;font:700 12px system-ui,sans-serif;cursor:pointer;white-space:nowrap';
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = '...';
      try {
        const tok = await user.getIdToken();
        const { data } = await AMApp.requestJson('/api/auth/impersonate/exit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok } }, 15000);
        if (!data || !data.success || !data.data || !data.data.customToken) throw new Error((data && data.message) || 'Gagal kembali');
        await firebase.auth().signInWithCustomToken(data.data.customToken);
        if (window.Cache) window.Cache.clear();
        (window.top || window).location.href = '/owner';
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Kembali';
        if (window.Toast) Toast.error(e.message || 'Gagal kembali ke akun owner');
      }
    };
    bar.appendChild(label); bar.appendChild(btn);
    document.body.appendChild(bar);
  },

  async logout() {
    await firebase.auth().signOut();
    if (window.Cache) window.Cache.clear();
    this.user = null;
    this.userData = null;
  },

  /** Ubah error Firebase jadi pesan Indonesia yang ramah */
  friendlyError(err) {
    const code = (err && err.code) || '';
    const map = {
      'auth/invalid-credential': 'Email/username atau password salah',
      'auth/wrong-password': 'Password salah',
      'auth/user-not-found': 'Akun tidak ditemukan',
      'auth/invalid-email': 'Format email tidak valid',
      'auth/user-disabled': 'Akun ini dinonaktifkan',
      'auth/too-many-requests': 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi',
      'auth/network-request-failed': 'Koneksi bermasalah. Periksa internet kamu',
      'auth/email-already-in-use': 'Email sudah digunakan akun lain',
      'auth/weak-password': 'Password terlalu lemah',
      'auth/popup-closed-by-user': '',
      'auth/cancelled-popup-request': '',
      'auth/unauthorized-domain': 'Domain ini belum diizinkan di Firebase Authentication',
    };
    if (code === 'auth/unauthorized-domain') {
      let pid = '';
      try { pid = (firebase.app().options || {}).projectId || ''; } catch (e) { /* abaikan */ }
      return map[code] + ' (' + location.hostname + (pid ? ' / ' + pid : '') + ')';
    }
    if (code in map) return map[code];
    return (err && err.message) || 'Terjadi kesalahan';
  },

  redirectIfNotAuth(redirectTo = '/login') {
    firebase.auth().onAuthStateChanged((user) => {
      if (!user) window.location.href = redirectTo;
    });
  },

  redirectIfAuth(redirectTo = '/dashboard') {
    firebase.auth().onAuthStateChanged((user) => {
      if (user && !this.registering) window.location.href = redirectTo;
    });
  },

  getRoleBadgeClass(role) {
    const map = { owner: 'badge-owner', righthand: 'badge-righthand', manager: 'badge-manager', admin: 'badge-admin', moderator: 'badge-moderator', premium: 'badge-premium', user: 'badge-user', ai: 'badge-ai' };
    return map[role] || 'badge-user';
  }
};

window.Auth = Auth;
