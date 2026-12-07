// Pratinjau link untuk chat: ambil judul/deskripsi/gambar (Open Graph) dari halaman publik.
// Aman dari SSRF: hanya https, nama host dicek, IP hasil DNS dicek (bukan privat/loopback), redirect diperiksa ulang tiap lompatan.
const dns = require('dns');
const net = require('net');
const https = require('https');
const axios = require('axios');
const chat = require('./chatService');

const MAX_BYTES = 200 * 1024;
const TTL_MS = 60 * 60 * 1000;
const MAX_CACHE = 500;
const cache = new Map();

function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const p = ip.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 192 && p[1] === 0) || p[0] >= 224;
  }
  if (v === 6) {
    const l = ip.toLowerCase();
    if (l === '::' || l === '::1' || l.startsWith('fc') || l.startsWith('fd') || /^fe[89ab]/.test(l)) return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    return m ? isPrivateIp(m[1]) : false;
  }
  return true;
}

// lookup khusus: tolak kalau salah satu hasil DNS adalah alamat internal
function safeLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, Object.assign({}, options, { all: true }), (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return cb(new Error('Alamat tidak diizinkan'));
    if (options && options.all) return cb(null, addrs);
    return cb(null, addrs[0].address, addrs[0].family);
  });
}
const agent = new https.Agent({ lookup: safeLookup, keepAlive: false });

function decodeEntities(s) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|#39|nbsp);/gi, (m, e) => {
    const l = e.toLowerCase();
    if (l === 'amp') return '&'; if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"';
    if (l === 'apos' || l === '#39') return "'"; if (l === 'nbsp') return ' ';
    const n = l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    return Number.isFinite(n) && n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : '';
  });
}
const tidy = (s, max) => decodeEntities(s).replace(/\s+/g, ' ').trim().substring(0, max);

function metaContent(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const t of tags) {
    const k = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(t);
    if (!k || k[1].toLowerCase() !== key) continue;
    const c = /content\s*=\s*"([^"]*)"/i.exec(t) || /content\s*=\s*'([^']*)'/i.exec(t);
    if (c) return c[1];
  }
  return '';
}

// Ambil data pratinjau dari HTML (hanya bagian <head> yang dibaca)
function parseMeta(html, baseUrl) {
  const head = String(html || '').slice(0, MAX_BYTES);
  const title = tidy(metaContent(head, 'og:title') || metaContent(head, 'twitter:title') || ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1]) || '', 120);
  const description = tidy(metaContent(head, 'og:description') || metaContent(head, 'twitter:description') || metaContent(head, 'description'), 200);
  const site = tidy(metaContent(head, 'og:site_name'), 60);
  let image = '';
  const rawImg = decodeEntities(metaContent(head, 'og:image') || metaContent(head, 'twitter:image'));
  if (rawImg) { try { const u = new URL(rawImg, baseUrl); if (u.protocol === 'https:' && u.href.length <= 500) image = u.href; } catch (e) { /* abaikan */ } }
  return { title, description, site, image };
}

async function getOnce(url) {
  return axios.get(url, {
    httpsAgent: agent, timeout: 5000, maxRedirects: 0, responseType: 'stream', validateStatus: () => true,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AMPremiumPreview/1.0)', Accept: 'text/html,application/xhtml+xml' },
  });
}
async function readLimited(stream) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0; let done = false;
    const finish = () => { if (done) return; done = true; try { stream.destroy(); } catch (e) { /* abaikan */ } resolve(Buffer.concat(chunks).toString('utf8')); };
    const t = setTimeout(finish, 4000);
    stream.on('data', (c) => { chunks.push(c); size += c.length; if (size >= MAX_BYTES) { clearTimeout(t); finish(); } });
    stream.on('end', () => { clearTimeout(t); finish(); });
    stream.on('error', (e) => { clearTimeout(t); if (done) return; done = true; if (chunks.length) resolve(Buffer.concat(chunks).toString('utf8')); else reject(e); });
  });
}

// Mengembalikan { url, title, description, site, image } atau null kalau tidak ada pratinjau.
async function fetchPreview(rawUrl) {
  let url = String(rawUrl || '').trim().substring(0, 500);
  if (!chat.isSafePublicUrl(url)) return null;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL_MS) return hit.v;
  let result = null;
  try {
    let cur = url;
    for (let hop = 0; hop < 3; hop++) {
      const r = await getOnce(cur);
      if (r.status >= 300 && r.status < 400 && r.headers.location) {
        try { r.data.destroy(); } catch (e) { /* abaikan */ }
        const next = new URL(r.headers.location, cur).toString();
        if (!chat.isSafePublicUrl(next)) break;
        cur = next; continue;
      }
      if (r.status >= 200 && r.status < 300 && /text\/html|application\/xhtml/i.test(String(r.headers['content-type'] || ''))) {
        const html = await readLimited(r.data);
        const m = parseMeta(html, cur);
        if (m.title || m.description) result = Object.assign({ url: cur }, m);
      } else { try { r.data.destroy(); } catch (e) { /* abaikan */ } }
      break;
    }
  } catch (e) { result = null; }
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(url, { t: Date.now(), v: result });
  return result;
}

function _clear() { cache.clear(); }
module.exports = { isPrivateIp, parseMeta, fetchPreview, safeLookup, _clear };
