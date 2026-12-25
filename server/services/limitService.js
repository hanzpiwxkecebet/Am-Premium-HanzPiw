const { getDb } = require('../config/firebase');
const { v4: uuidv4 } = require('uuid');

const DEFAULT_LIMIT = parseInt(process.env.DEFAULT_DAILY_LIMIT) || 20;

// Limit default = pengaturan "Limit Default Harian" (system/defaultDailyLimit); env/20 hanya cadangan
let defaultCache = { v: null, t: 0 };
async function getDefaultLimit() {
  if (defaultCache.v !== null && Date.now() - defaultCache.t < 10000) return defaultCache.v;
  let v = DEFAULT_LIMIT;
  try {
    const snap = await getDb().ref('system/defaultDailyLimit').once('value');
    const n = Number(snap.val());
    if (snap.exists() && Number.isFinite(n) && n >= 0) v = n;
  } catch (e) { /* pakai cadangan */ }
  defaultCache = { v, t: Date.now() };
  return v;
}
// Owner selalu unlimited; user lain unlimited kalau owner menandainya (users/{uid}/unlimited = true)
const isUnlimited = (d) => !!d && (d.role === 'owner' || d.unlimited === true || Number(d.unlimitedUntil) > Date.now());
function clearDefaultLimitCache() { defaultCache = { v: null, t: 0 }; }

// Limit efektif: dikurangi karena keluar dari grup wajib join (joinPen), atau 1 selama masa pelanggaran
function effLimit(d, base) {
  const p = d && d.joinPen;
  if (!p) return base;
  if ((Number(p.vUntil) || 0) > Date.now()) return Math.min(base, 1);
  return Math.max(base > 0 ? 1 : 0, base - (Number(p.cut) || 0)); // dikurangi sampai minimal 1
}
function penaltyOf(d) {
  const p = d && d.joinPen;
  if (!p) return null;
  const v = (Number(p.vUntil) || 0) > Date.now() ? Number(p.vUntil) : 0;
  const cut = Number(p.cut) || 0;
  return v || cut > 0 ? { cut, violationUntil: v } : null;
}

/**
 * Get today's date string in Asia/Jakarta timezone
 */
function getTodayJakarta() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }); // YYYY-MM-DD
}

/**
 * Check if user has remaining limit for today (atomic read)
 */
async function checkLimit(uid) {
  const today = getTodayJakarta();
  const db = getDb();
  const snap = await db.ref(`users/${uid}`).once('value');
  if (!snap.exists()) throw new Error('User tidak ditemukan');
  const data = snap.val();

  // Owner / user yang ditandai unlimited: limit tak terbatas
  if (isUnlimited(data)) {
    return { remaining: -1, limit: -1, used: data.lastResetDate === today ? (data.usedToday ?? 0) : 0, needsReset: false, unlimited: true };
  }

  const dailyLimit = effLimit(data, data.dailyLimit ?? await getDefaultLimit());
  const usedToday = data.usedToday ?? 0;
  const lastResetDate = data.lastResetDate ?? '';
  const penalty = penaltyOf(data);

  // Reset if new day
  if (lastResetDate !== today) {
    return { remaining: dailyLimit, limit: dailyLimit, used: 0, needsReset: true, penalty };
  }

  const remaining = Math.max(0, dailyLimit - usedToday);
  return { remaining, limit: dailyLimit, used: usedToday, needsReset: false, penalty };
}

/**
 * Atomically consume one limit unit.
 * Returns the transaction result.
 */
async function consumeLimit(uid) {
  const today = getTodayJakarta();
  const db = getDb();
  const userRef = db.ref(`users/${uid}`);

  const fallbackLimit = await getDefaultLimit();
  let consumed = false;
  let unlimited = false;
  let remaining = 0;

  await userRef.transaction(currentData => {
    if (!currentData) return currentData;

    // Owner / user unlimited: tidak ada batas, tidak memakai kuota harian
    if (isUnlimited(currentData)) {
      currentData.totalUsage = (currentData.totalUsage ?? 0) + 1;
      consumed = true;
      unlimited = true;
      return currentData;
    }

    const dailyLimit = effLimit(currentData, currentData.dailyLimit ?? fallbackLimit);
    const lastResetDate = currentData.lastResetDate ?? '';

    // Reset if new day
    if (lastResetDate !== today) {
      currentData.usedToday = 1;
      currentData.lastResetDate = today;
    } else {
      const usedToday = currentData.usedToday ?? 0;
      if (usedToday >= dailyLimit) {
        consumed = false;
        return currentData; // Abort (no change)
      }
      currentData.usedToday = usedToday + 1;
    }

    currentData.totalUsage = (currentData.totalUsage ?? 0) + 1;
    consumed = true;
    remaining = dailyLimit - (currentData.usedToday ?? 0);
    return currentData;
  });

  if (!consumed) {
    const snap = await userRef.once('value');
    const d = snap.val() || {};
    return { success: false, message: 'Limit harian habis', remaining: 0, limit: d.dailyLimit ?? fallbackLimit };
  }

  if (unlimited) return { success: true, remaining: -1, unlimited: true, message: 'Limit tidak terbatas' };
  return { success: true, remaining, message: 'Limit berhasil dikonsumsi' };
}

/**
 * Refund limit if generator process failed due to system error (not user action)
 */
async function refundLimit(uid) {
  const today = getTodayJakarta();
  const db = getDb();
  const userRef = db.ref(`users/${uid}`);

  await userRef.transaction(currentData => {
    if (!currentData) return currentData;
    if (isUnlimited(currentData)) {
      currentData.totalUsage = Math.max(0, (currentData.totalUsage ?? 0) - 1);
      return currentData;
    }
    if (currentData.lastResetDate !== today) return currentData; // already reset, no refund needed

    const usedToday = currentData.usedToday ?? 0;
    if (usedToday > 0) {
      currentData.usedToday = usedToday - 1;
    }
    currentData.totalUsage = Math.max(0, (currentData.totalUsage ?? 0) - 1);
    return currentData;
  });
}

/**
 * Record a usage event in history
 */
async function recordUsage(uid, { status, method, duration, requestId, notes }) {
  const db = getDb();
  const usageRef = db.ref(`usage/${uid}/${requestId || uuidv4()}`);
  await usageRef.set({
    status,
    method: method || 'custom',
    createdAt: Date.now(),
    completedAt: Date.now(),
    duration: duration || 0,
    notes: notes || '',
  });
}

/**
 * Update success/fail count
 */
async function updateStats(uid, success) {
  const db = getDb();
  const userRef = db.ref(`users/${uid}`);
  await userRef.transaction(currentData => {
    if (!currentData) return currentData;
    if (success) {
      currentData.totalSuccess = (currentData.totalSuccess ?? 0) + 1;
    } else {
      currentData.totalFailed = (currentData.totalFailed ?? 0) + 1;
    }
    return currentData;
  });
}

/**
 * Counter global (semua user) di system/stats/<field>. delta boleh negatif, hasil tidak pernah < 0.
 * Gagal menulis statistik tidak boleh menggagalkan proses utama.
 */
async function bumpGlobalStat(field, delta = 1) {
  try {
    await getDb().ref(`system/stats/${field}`).transaction(v => Math.max(0, (v || 0) + delta));
  } catch (e) {
    console.warn('[stats] gagal update', field, e.message);
  }
}

module.exports = { effLimit, checkLimit, consumeLimit, refundLimit, recordUsage, updateStats, getTodayJakarta, bumpGlobalStat, getDefaultLimit, clearDefaultLimitCache, isUnlimited };
