const axios = require('axios');

/** Buang spasi, tanda kutip pembungkus, dan "/" di akhir (supaya tidak jadi "//send"). */
function cleanBaseUrl(raw) {
  let v = String(raw || '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1).trim();
  return v.replace(/\/+$/, '');
}

const BASE_URL = cleanBaseUrl(process.env.API_BASE_URL) || 'https://ellreyxml.web.id/alight-motion';
const TIMEOUT = parseInt(process.env.API_TIMEOUT) || 40000;
// Total waktu maksimal untuk satu panggilan (harus di bawah maxDuration function Vercel = 60 dtk)
const TOTAL_BUDGET_MS = 50000;
const MAX_RETRIES = 2;
const VERIFY_TRIES = 3;

// Jenis kegagalan panggilan ke API pihak ketiga:
//  'transient' = permintaan hampir pasti belum diproses (koneksi gagal, 502/503/504/429) -> aman diulang
//  'timeout'   = tidak tahu apakah sudah diproses (jangan diulang untuk verifikasi)
//  'server'    = server pihak ketiga error (5xx lain)
//  'client'    = ditolak karena isi permintaan (4xx), bukan gangguan sistem
function failureKind(error) {
  const st = error && error.response && error.response.status;
  if (!st) {
    const code = error && error.code;
    if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(String((error && error.message) || ''))) return 'timeout';
    return 'transient';                                     // koneksi gagal sebelum ada jawaban (ECONNRESET, ENOTFOUND, dst.)
  }
  if (st === 502 || st === 503 || st === 504 || st === 429) return 'transient';
  if (st >= 500) return 'server';
  return 'client';
}
// Gangguan sistem = bukan salah user (dipakai untuk mengembalikan limit)
const isSystemKind = (k) => k !== 'client';
function apiError(error, fallback) {
  const msg = (error.response && error.response.data && (error.response.data.message || error.response.data.error)) || error.message || fallback;
  const e = new Error(msg);
  e.kind = failureKind(error);
  e.system = isSystemKind(e.kind);
  return e;
}

const API_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36',
};

/**
 * Send verification email to target email
 * @param {string} email
 * @returns {Promise<object>} API response data
 */
async function sendVerification(email) {
  email = String(email || '').trim();
  if (!email) throw new Error('Email wajib diisi');

  const startedAt = Date.now();
  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < 5000) break;
    try {
      const response = await axios.get(`${BASE_URL}/send`, {
        params: { email },
        headers: API_HEADERS,
        timeout: Math.min(TIMEOUT, remaining - 500),
      });
      return { success: true, data: response.data, attempt };
    } catch (error) {
      lastError = error;
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      console.error(`[API] sendVerification attempt ${attempt} failed: ${msg}`);
      if (failureKind(error) === 'client') break;       // ditolak karena isi permintaan: mengulang tidak membantu
      if (attempt < MAX_RETRIES) {
        await delay(2000 * attempt);
      }
    }
  }
  throw apiError(lastError || new Error('Gagal mengirim verifikasi ke API'), 'Gagal mengirim verifikasi ke API');
}

/**
 * Verify the link returned by the email
 * @param {string} email
 * @param {string} link
 * @returns {Promise<object>} API response data
 */
async function verifyLink(email, link) {
  email = String(email || '').trim();
  link = String(link || '').trim();
  if (!email) throw new Error('Email wajib diisi');
  if (!link) throw new Error('Link verifikasi wajib diisi');

  const startedAt = Date.now();
  let lastError;
  for (let attempt = 1; attempt <= VERIFY_TRIES; attempt++) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < 4000) break;
    try {
      const response = await axios.get(`${BASE_URL}/verify`, {
        params: { email, link },
        headers: API_HEADERS,
        timeout: Math.min(TIMEOUT, remaining - 500),
      });
      // Determine success from response
      const data = response.data;
      return { success: determineVerifySuccess(data), data, raw: data, attempt };
    } catch (error) {
      lastError = error;
      console.error(`[API] verifyLink attempt ${attempt} failed: ${error.message}`);
      // Hanya diulang bila permintaan belum diproses (link verifikasi tidak boleh terpakai dua kali)
      if (failureKind(error) !== 'transient' || attempt >= VERIFY_TRIES) break;
      await delay(1200 * attempt);
    }
  }
  throw apiError(lastError || new Error('Verifikasi gagal'), 'Verifikasi gagal');
}

/**
 * Determine if verify response indicates success.
 * API format: {"author":"ellreyxml","success":bool,"why":"..."}
 */
function determineVerifySuccess(data) {
  if (!data) return false;

  // Primary: explicit boolean field (ellreyxml API format)
  if (typeof data.success === 'boolean') return data.success;

  // Fallback: status string
  if (typeof data.status === 'string') {
    return data.status === 'success' || data.status === 'ok';
  }

  return false;
}

// Hasil cek status disimpan 30 detik: dashboard dibuka banyak user, API pihak ketiga tidak perlu dipukul tiap kali
let statusCache = { t: 0, v: null };

/**
 * Check API availability.
 * "Online" = server pihak ketiga MEMBALAS (HTTP < 500). Root URL biasanya 404/400 karena
 * memang tidak punya halaman, itu tetap artinya server hidup — jangan dianggap offline.
 */
async function checkApiStatus() {
  if (statusCache.v && Date.now() - statusCache.t < 30000) return statusCache.v;

  const t0 = Date.now();
  let result;
  try {
    const response = await axios.get(BASE_URL, {
      headers: API_HEADERS,
      timeout: 8000,
      validateStatus: () => true,
      maxRedirects: 3,
    });
    result = { online: response.status < 500, statusCode: response.status, latency: Date.now() - t0 };
  } catch (error) {
    result = { online: false, error: error.code || error.message, latency: Date.now() - t0 };
  }
  statusCache = { t: Date.now(), v: result };
  return result;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { sendVerification, verifyLink, checkApiStatus, failureKind };
