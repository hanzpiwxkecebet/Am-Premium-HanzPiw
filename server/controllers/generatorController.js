const waAlert = require('../services/waAlertService');
const genLoad = require('../services/genLoadService');
const { getDb } = require('../config/firebase');
const { sendVerification, verifyLink } = require('../services/apiService');
const stats = require('../services/statsService');
const tg = require('../services/telegramService');
const { consumeLimit, refundLimit, recordUsage, updateStats, bumpGlobalStat } = require('../services/limitService');
const { v4: uuidv4 } = require('uuid');
const perks = require('../services/perks');

// requestId dipakai sebagai key di Firebase: tidak boleh mengandung . # $ [ ] /
const SEND_INFLIGHT_MS = 60 * 1000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function sanitizeRequestId(raw) {
  const id = String(raw || '');
  return REQUEST_ID_RE.test(id) ? id : uuidv4();
}

/**
 * Step 1: Send verification email
 * Validates user, checks limit, calls API /send
 */
async function sendVerify(req, res) {
  const { email, method } = req.body;
  const { uid } = req.user;
  const requestId = sanitizeRequestId(req.headers['x-request-id']);

  if (!email) return res.status(400).json({ success: false, message: 'Email wajib diisi' });

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ success: false, message: 'Format email tidak valid' });
  }

  // (maintenance sudah diperiksa middleware checkMaintenance di route)
  const db = getDb();
  {
    const flag = (await db.ref(`users/${uid}`).once('value')).val() || {};
    if (flag.multiBlocked && !flag.multiAllowed) return res.status(403).json({ success: false, message: 'Akun ini diblokir karena terdeteksi akun kembar di satu perangkat. Hubungi owner.' });
    if (flag.ratingPending) return res.status(403).json({ success: false, code: 'RATING_REQUIRED', message: 'Beri rating untuk generate sebelumnya dulu.' });
  }

  // Satu proses /send per user pada satu waktu: cegah double-tap / request ganda yang memakai limit dua kali
  const inflight = await db.ref(`pendingRequests/${uid}`).transaction((cur) => {
    if (cur && cur.t && Date.now() - cur.t < SEND_INFLIGHT_MS) return; // masih berjalan: batalkan
    return { t: Date.now(), requestId };
  });
  if (!inflight.committed) {
    return res.status(429).json({ success: false, message: 'Permintaan sebelumnya masih diproses. Tunggu sebentar.' });
  }
  try {
    return await doSend({ req, res, db, uid, email, method, requestId });
  } finally {
    db.ref(`pendingRequests/${uid}`).remove().catch(() => {});
  }
}

async function doSend({ req, res, db, uid, email, method, requestId }) {
  email = String(email);
  // If system email, check availability and lock it
  let emailLocked = false;
  let emailKeyForUsage = null;
  if (method === 'system') {
    const emailsSnap = await db.ref('emails').orderByChild('email').equalTo(email).once('value');
    let emailKey = null;
    let emailData = null;
    emailsSnap.forEach(child => { emailKey = child.key; emailData = child.val(); });

    if (!emailKey || !emailData) {
      return res.status(400).json({ success: false, message: 'Email sistem tidak ditemukan' });
    }
    if (!emailData.authorized) {
      return res.status(403).json({ success: false, message: 'Email sistem tidak diotorisasi' });
    }
    if (emailData.status === 'in_use' || emailData.status === 'used') {
      return res.status(409).json({ success: false, message: 'Email ini telah digunakan, pilih email lain' });
    }
    if (emailData.status && emailData.status !== 'available') {
      return res.status(403).json({ success: false, message: 'Email sistem sedang dinonaktifkan' });
    }
    if (emailData.premiumOnly && !perks.isPerk(req.user && req.user.role)) {
      return res.status(403).json({ success: false, code: 'PREMIUM_ONLY', message: 'Email ini khusus pengguna Premium' });
    }

    // Lock email secara atomik (cegah dua user mengunci email yang sama bersamaan)
    const lockResult = await db.ref(`emails/${emailKey}`).transaction(cur => {
      if (!cur) return cur;
      if (cur.status === 'in_use' || cur.status === 'used' || cur.authorized !== true) return; // abort
      cur.status = 'in_use';
      cur.lockedBy = uid;
      cur.lockedAt = Date.now();
      cur.lockedRequestId = requestId;
      return cur;
    });
    if (!lockResult.committed) {
      return res.status(409).json({ success: false, message: 'Email ini telah digunakan, pilih email lain' });
    }
    emailLocked = true;
    emailKeyForUsage = emailKey;
    await waAlert.check({ auto: true, maxMs: 3000 });   // stok berkurang: kabari lewat WhatsApp kalau menipis (dibatasi frekuensinya)
  }

  const usageRef = db.ref(`usage/${uid}/${requestId}`);
  let limitConsumed = false;

  try {
    // Consume limit atomically
    const limitResult = await consumeLimit(uid);
    if (!limitResult.success) {
      // Limit habis: lepas kunci email supaya tidak nyangkut "in_use" selamanya
      if (emailLocked) await unlockSystemEmail(email, db);
      await stats.bump('limitOut');
      await tg.notify('limitOut', `⛔ Limit habis: ${(req.user && req.user.name) || uid} mencoba generate`, { key: 'limit-' + uid, cooldownMs: 6 * 3600 * 1000 });
      return res.status(429).json({ success: false, message: limitResult.message, remaining: 0 });
    }
    limitConsumed = true;
    await bumpGlobalStat('totalProcess', 1);

    // Create pending usage record
    await usageRef.set({
      status: 'pending',
      method: method || 'custom',
      email_masked: maskEmail(email),
      requestId,
      createdAt: Date.now(),
      completedAt: null,
      duration: null,
      ...(emailKeyForUsage ? { sysEmailId: emailKeyForUsage } : {}),
    });

    // Call API
    let apiResult;
    let swapped = false;
    try {
      const t0 = Date.now();
      apiResult = await sendVerification(email);
      await genLoad.recordSend(db, Date.now() - t0);
    } catch (err0) {
      let err = err0;
      // Premium: kirim verifikasi gagal -> otomatis coba email sistem lain (maks 2x) sebelum menyerah
      if (emailLocked && perks.isPerk(req.user && req.user.role)) {
        const badId = emailKeyForUsage;
        try { await require('../services/workService').enqueue({ type: 'email', title: email, detail: 'Gagal kirim verifikasi (otomatis)', uid, username: 'sistem', key: 'email:' + badId, emailId: badId }); } catch (e) { /* abaikan */ }
        await unlockSystemEmail(email, db);
        emailLocked = false;
        const tried = new Set([badId]);
        for (let i = 0; i < perks.AUTO_SWAP_TRIES; i++) {
          const alt = await lockAlternativeEmail(db, uid, requestId, tried);
          if (!alt) break;
          tried.add(alt.key);
          email = alt.email; emailKeyForUsage = alt.key; emailLocked = true;
          try {
            const t1 = Date.now();
            apiResult = await sendVerification(email);
            await genLoad.recordSend(db, Date.now() - t1);
            err = null; swapped = true;
            await usageRef.update({ email_masked: maskEmail(email), sysEmailId: alt.key });
            break;
          } catch (e2) {
            err = e2;
            await unlockSystemEmail(email, db);
            emailLocked = false;
          }
        }
      }
      if (!err) { /* berhasil lewat email pengganti */ } else {
      // Refund limit on API failure
      await refundLimit(uid);
      await bumpGlobalStat('totalProcess', -1);
      await usageRef.update({ status: 'failed_send', completedAt: Date.now() });
      if (emailLocked) await unlockSystemEmail(email, db);
      return res.status(502).json({ success: false, message: `API gagal: ${err.message}` });
      }
    }

    // Update status to waiting verification
    await usageRef.update({ status: 'waiting_verification', sentAt: Date.now() });

    return res.json({
      success: true,
      message: swapped ? 'Email sebelumnya bermasalah, kami otomatis menggantinya. Cek email baru di bawah.' : 'Verifikasi dikirim. Cek email kamu dan masukkan link verifikasi.',
      ...(swapped ? { email, swapped: true } : {}),
      requestId,
      remaining: limitResult.remaining,
      unlimited: !!limitResult.unlimited,
    });
  } catch (err) {
    // Error tak terduga (mis. database): kembalikan limit & kunci email, lalu biarkan error handler membalas
    if (limitConsumed) { try { await refundLimit(uid); await bumpGlobalStat('totalProcess', -1); } catch (e) { /* abaikan */ } }
    if (emailLocked) { try { await unlockSystemEmail(email, db); } catch (e) { /* abaikan */ } }
    throw err;
  }
}

/**
 * Step 2: Submit verification link and get result
 */
async function submitVerify(req, res) {
  const { email, link, requestId, method: reqMethod } = req.body;
  const { uid } = req.user;

  if (!email || !link || !requestId) {
    return res.status(400).json({ success: false, message: 'Email, link, dan requestId wajib diisi' });
  }
  if (!REQUEST_ID_RE.test(String(requestId))) {
    return res.status(400).json({ success: false, message: 'requestId tidak valid' });
  }

  const db = getDb();
  const usageRef = db.ref(`usage/${uid}/${requestId}`);
  const startVerify = Date.now();

  // Klaim atomik: hanya SATU request yang boleh mengubah waiting_verification -> verifying.
  // (Sebelumnya cek lalu update: tap ganda bisa memanggil API pihak ketiga dua kali.)
  let prev = null;
  const claim = await usageRef.transaction((cur) => {
    prev = cur;
    if (!cur) return cur; // tebakan awal SDK (cache kosong): kembalikan apa adanya, SDK mengulang dengan data asli
    if (!['waiting_verification', 'pending'].includes(cur.status)) return;
    cur.status = 'verifying';
    cur.verifyStartedAt = startVerify;
    return cur;
  });
  const claimed = claim.snapshot && claim.snapshot.val();
  if (!claimed) return res.status(404).json({ success: false, message: 'Request tidak ditemukan' });
  if (!claim.committed) {
    return res.status(409).json({ success: false, message: `Proses tidak valid (status: ${claimed.status})` });
  }
  const usageData = claimed;

  // Email harus sama dengan yang dikirimi verifikasi, dan metode dibaca dari catatan server (bukan dari klien)
  if (usageData.email_masked && usageData.email_masked.toLowerCase() !== maskEmail(email).toLowerCase()) {
    await usageRef.update({ status: 'waiting_verification' }); // kembalikan agar bisa dicoba lagi dengan email yang benar
    return res.status(400).json({ success: false, message: 'Email tidak cocok dengan permintaan sebelumnya' });
  }
  const method = usageData.method || reqMethod;

  let apiResult;
  try {
    apiResult = await verifyLink(email, link);
  } catch (err) {
    const duration = Date.now() - startVerify;
    if (err.system) {
      // Gangguan di sisi sistem/API pihak ketiga (bukan salah user): limit dikembalikan otomatis dan tidak dihitung sebagai gagal user
      try { await refundLimit(uid); await bumpGlobalStat('totalProcess', -1); } catch (e) { /* abaikan */ }
      await usageRef.update({ status: 'failed_system', completedAt: Date.now(), duration, error: String(err.message).substring(0, 200), refunded: true });
      if (method === 'system') await unlockSystemEmail(email, db);
      return res.status(502).json({ success: false, refunded: true, message: `Verifikasi gagal karena gangguan sistem (${err.message}). Limit kamu sudah dikembalikan, silakan ulangi dari awal.` });
    }
    await usageRef.update({ status: 'failed', completedAt: Date.now(), duration, error: err.message });
    const guaranteedA = await premiumGuarantee(db, uid, req.user && req.user.role, usageRef);
    await updateStats(uid, false);
    await bumpGlobalStat('totalFailed', 1);
    await stats.bump('fail');
    await stats.markActive(uid);

    // Unlock system email if used
    if (method === 'system') {
      await unlockSystemEmail(email, db);
    }

    return res.status(502).json({ success: false, ...(guaranteedA ? { refunded: true } : {}), message: `Verifikasi gagal: ${err.message}` + (guaranteedA ? ' Limit dikembalikan (garansi Premium).' : '') });
  }

  const duration = Date.now() - startVerify;
  const isSuccess = apiResult.success;

  await usageRef.update({
    status: isSuccess ? 'completed' : 'failed',
    completedAt: Date.now(),
    duration,
    verifySuccess: isSuccess,
  });

  const guaranteedB = isSuccess ? false : await premiumGuarantee(db, uid, req.user && req.user.role, usageRef);
  await updateStats(uid, isSuccess);

  // Email sistem: sukses -> ditandai "Telah Digunakan" (tidak dipakai lagi); gagal -> dibuka kembali
  if (method === 'system') {
    if (isSuccess) await markSystemEmailUsed(email, db, uid);
    else await unlockSystemEmail(email, db);
  }

  // Update global stats
  await bumpGlobalStat(isSuccess ? 'totalSuccess' : 'totalFailed', 1);
  await stats.bump(isSuccess ? 'ok' : 'fail');
  await stats.markActive(uid);

  // Wajib rating sebelum generate berikutnya
  if (isSuccess) { try { await db.ref(`users/${uid}/ratingPending`).set(requestId); } catch (e) { /* abaikan */ } }

  // XP untuk proses yang berhasil (opsional: kegagalan XP tidak boleh mengganggu hasil generate)
  let xp = null;
  if (isSuccess) {
    try { const r = await require('../services/levelService').award(db, uid, 'gen', { role: req.user && req.user.role }); if (r.gained) xp = { gained: r.gained, level: r.level, leveled: !!r.leveled }; } catch (e) { /* abaikan */ }
  }

  return res.json({
    success: true,
    message: isSuccess ? 'Proses berhasil!' : ('Verifikasi tidak berhasil' + (guaranteedB ? '. Limit dikembalikan (garansi Premium).' : '')),
    result: isSuccess,
    ...(guaranteedB ? { refunded: true } : {}),
    data: { duration, requestId, xp },
  });
}

async function markSystemEmailUsed(email, db, uid) {
  const emailsSnap = await db.ref('emails').orderByChild('email').equalTo(email).once('value');
  const updates = [];
  emailsSnap.forEach(child => {
    updates.push(db.ref(`emails/${child.key}`).update({ status: 'used', usedBy: uid, usedAt: Date.now(), lockedBy: null, lockedAt: null, lockedRequestId: null }));
  });
  await Promise.all(updates);
}

async function unlockSystemEmail(email, db) {
  const emailsSnap = await db.ref('emails').orderByChild('email').equalTo(email).once('value');
  const updates = [];
  emailsSnap.forEach(child => {
    updates.push(db.ref(`emails/${child.key}`).update({ status: 'available', lockedBy: null, lockedAt: null, lockedRequestId: null }));
  });
  await Promise.all(updates);
}

// Cari & kunci (atomik) email sistem lain yang tersedia untuk pengganti otomatis (Premium)
async function lockAlternativeEmail(db, uid, requestId, exclude) {
  const snap = await db.ref('emails').orderByChild('status').equalTo('available').once('value');
  const cands = [];
  snap.forEach((c) => { const e = c.val() || {}; if (e.authorized === true && !exclude.has(c.key)) cands.push({ key: c.key, email: e.email }); });
  for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
  for (const c of cands.slice(0, 6)) {
    const r = await db.ref(`emails/${c.key}`).transaction((cur) => {
      if (!cur) return cur;   // tebakan awal SDK (cache kosong): SDK mengulang dengan data asli
      if (cur.status !== 'available' || cur.authorized !== true) return;
      cur.status = 'in_use'; cur.lockedBy = uid; cur.lockedAt = Date.now(); cur.lockedRequestId = requestId;
      return cur;
    });
    if (r.committed) return c;
  }
  return null;
}

// Garansi limit Premium: verifikasi gagal -> limit dikembalikan (maks GUARANTEE_PER_DAY per hari)
async function premiumGuarantee(db, uid, role, usageRef) {
  if (!perks.isPerk(role)) return false;
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);
  const r = await db.ref(`premiumRefund/${uid}/${day}`).transaction((c) => ((Number(c) || 0) >= perks.GUARANTEE_PER_DAY ? undefined : (Number(c) || 0) + 1));
  if (!r.committed) return false;
  try { await refundLimit(uid); await bumpGlobalStat('totalProcess', -1); } catch (e) { return false; }
  await usageRef.update({ refunded: true, guarantee: true }).catch(() => {});
  return true;
}

function maskEmail(email) {
  const [local, domain] = email.split('@');
  const masked = local.substring(0, 2) + '***';
  return `${masked}@${domain}`;
}

// User melaporkan email sistem yang bermasalah dari riwayatnya -> masuk antrean Papan Kerja admin
async function reportEmail(req, res) {
  const { uid } = req.user;
  const id = String((req.body && req.body.id) || '');
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return res.status(400).json({ success: false, message: 'ID riwayat tidak valid' });
  const db = getDb();
  const usage = (await db.ref(`usage/${uid}/${id}`).once('value')).val();
  if (!usage || !usage.sysEmailId) return res.status(404).json({ success: false, message: 'Riwayat tidak ditemukan' });
  if (usage.status === 'success') return res.status(400).json({ success: false, message: 'Verifikasi ini sudah berhasil' });
  if (usage.reportedAt) return res.status(409).json({ success: false, message: 'Sudah kamu laporkan' });
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().substring(0, 10);
  const cnt = await db.ref(`reportCount/${uid}/${day}`).transaction((c) => (Number(c) || 0) + 1);
  if (cnt.snapshot.val() > 5) return res.status(429).json({ success: false, message: 'Batas laporan harian tercapai' });
  const email = (await db.ref(`emails/${usage.sysEmailId}`).once('value')).val();
  if (!email) return res.status(404).json({ success: false, message: 'Email sudah tidak ada di sistem' });
  const u = (await db.ref(`users/${uid}`).once('value')).val() || {};
  await require('../services/workService').enqueue({
    type: 'email', title: email.email, detail: `Status verifikasi user: ${usage.status || '-'}`,
    uid, username: u.username || u.name || 'user', key: 'email:' + usage.sysEmailId, emailId: usage.sysEmailId,
  });
  await db.ref(`usage/${uid}/${id}`).update({ reportedAt: Date.now() });
  return res.json({ success: true, message: 'Laporan terkirim' });
}

module.exports = { sendVerify, submitVerify, reportEmail };
