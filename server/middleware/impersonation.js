// Mode "login sebagai user": sesi hasil login-sebagai hanya boleh MELIHAT.
// Token hasil login-sebagai membawa klaim impersonatedBy (ditandatangani Firebase, tidak bisa dipalsukan).
// Di sini cukup membaca klaim itu tanpa verifikasi: kalau dipalsukan, verifyToken tetap menolaknya di langkah berikutnya,
// dan membuang klaim membuat tanda tangan token rusak. Jadi jalur ini hanya bisa memperketat, tidak pernah melonggarkan.
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOW = [/^\/api\/auth\/impersonate\/exit$/];
// Permintaan latar belakang (jangan memunculkan error di layar, dan jangan mengubah data user)
const NOOP = [
  /^\/api\/auth\/device$/, /^\/api\/auth\/login-method$/, /^\/api\/auth\/push(\/remove)?$/,
  /^\/api\/chat\/(typing|read|tick|dms\/read|mentions\/clear)$/,
];

function peekClaims(req) {
  try {
    const t = String(req.headers.authorization || '').split(' ')[1];
    return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));
  } catch { return null; }
}

function impersonationGate(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const c = peekClaims(req);
  if (!c || !c.impersonatedBy) return next();
  const p = String(req.originalUrl || req.url).split('?')[0];
  if (ALLOW.some((r) => r.test(p))) return next();
  if (NOOP.some((r) => r.test(p))) return res.json({ success: true, data: null, impersonating: true });
  return res.status(403).json({ success: false, code: 'IMPERSONATE_READONLY', message: 'Mode login sebagai user: hanya bisa melihat. Aksi ini diblokir.' });
}

module.exports = { impersonationGate, peekClaims };
