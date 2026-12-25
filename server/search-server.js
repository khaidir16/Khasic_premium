'use strict';
/* Server pencarian YouTube cadangan untuk MusikKu (Node 18+, tanpa dependensi).
   Aplikasi memakai YouTube Data API lebih dulu; server ini hanya dipakai saat kuota API habis atau API gagal.
   Server membaca halaman hasil pencarian YouTube dan mengembalikan data berbentuk hasil search.list,
   ditambah `_dur` (durasi dalam detik).

   Pemakaian:  node server/search-server.js [port]      (bawaan 8787)
   Endpoint:   GET /yt?q=<kata kunci>&n=<jumlah, maks 20>   GET /health */

const http = require('http');

const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const ALLOWED = new Set(['https://khasic-8137b.web.app', 'https://khasic-8137b.firebaseapp.com']);
const isLocal = (o) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');
const PER_IP_PER_MIN = 30;
const GLOBAL_PER_MIN = 300;
const CACHE_TTL = 24 * 3600e3;
const CACHE_MAX = 3000;

const cache = new Map(); // kata kunci -> { t, items }
const hits = new Map(); // ip -> [waktu permintaan]
let globalHits = [];
const stats = { started: Date.now(), served: 0, cached: 0, failed: 0, limited: 0 };

function rateOk(ip) {
  const now = Date.now();
  globalHits = globalHits.filter((t) => now - t < 60e3);
  const mine = (hits.get(ip) || []).filter((t) => now - t < 60e3);
  if (mine.length >= PER_IP_PER_MIN || globalHits.length >= GLOBAL_PER_MIN) return false;
  mine.push(now);
  globalHits.push(now);
  hits.set(ip, mine);
  if (hits.size > 5000) hits.clear();
  return true;
}

const secs = (s) => (s || '').split(':').reduce((a, p) => a * 60 + (Number(p) || 0), 0);

// Kumpulkan objek videoRenderer dari ytInitialData
function collectVideos(node, out) {
  if (!node || typeof node !== 'object' || out.length >= 40) return;
  if (Array.isArray(node)) { for (const x of node) collectVideos(x, out); return; }
  if (node.videoRenderer?.videoId) { out.push(node.videoRenderer); return; }
  for (const k of Object.keys(node)) collectVideos(node[k], out);
}

async function searchYouTube(q, n, attempt = 0) {
  // sp=EgIQAQ%3D%3D: hanya video
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let html;
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+1',
      },
    });
    if (!res.ok) throw new Error(`YouTube ${res.status}`);
    html = await res.text();
  } finally {
    clearTimeout(timer);
  }
  const m = /var ytInitialData = (\{.*?\});<\/script>/s.exec(html);
  if (!m) {
    // Sesekali YouTube mengirim halaman versi lain: coba sekali lagi
    if (attempt < 1) { await new Promise((r) => setTimeout(r, 1500)); return searchYouTube(q, n, attempt + 1); }
    throw new Error('format halaman YouTube berubah');
  }
  const vids = [];
  collectVideos(JSON.parse(m[1]), vids);
  return vids.filter((v) => v.lengthText).slice(0, n).map((v) => ({
    id: { videoId: v.videoId },
    snippet: {
      title: (v.title?.runs || []).map((r) => r.text).join('') || v.title?.simpleText || '',
      channelTitle: (v.ownerText?.runs || v.longBylineText?.runs || [])[0]?.text || '',
      thumbnails: { high: { url: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` } },
    },
    _dur: secs(v.lengthText?.simpleText),
  }));
}

function send(res, code, body, origin) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  res.writeHead(code, headers);
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  const allowed = ALLOWED.has(origin) || isLocal(origin) ? origin : '';
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(allowed ? 204 : 403, allowed
      ? { 'Access-Control-Allow-Origin': allowed, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } : {});
    return res.end();
  }
  if (url.pathname === '/health') {
    return send(res, 200, { ok: true, uptime: Math.round((Date.now() - stats.started) / 1000), ...stats, cacheSize: cache.size }, allowed);
  }
  if (url.pathname !== '/yt' || req.method !== 'GET') return send(res, 404, { error: 'not found' }, allowed);
  // Hanya untuk aplikasi MusikKu (browser selalu mengirim Origin pada permintaan lintas domain)
  if (!allowed) return send(res, 403, { error: 'origin not allowed' });
  const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
  const n = Math.min(20, Math.max(1, Number(url.searchParams.get('n')) || 5));
  if (!q) return send(res, 400, { error: 'q kosong' }, allowed);
  const key = `${q.toLowerCase()}|${n}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL) {
    stats.cached++;
    return send(res, 200, { items: hit.items, cached: true }, allowed);
  }
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '';
  if (!rateOk(ip)) {
    stats.limited++;
    return send(res, 429, { error: 'terlalu banyak permintaan' }, allowed);
  }
  try {
    const items = await searchYouTube(q, n);
    cache.set(key, { t: Date.now(), items });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    stats.served++;
    send(res, 200, { items }, allowed);
  } catch (err) {
    stats.failed++;
    console.warn(new Date().toISOString(), 'gagal:', q, err.message);
    send(res, 502, { error: err.message }, allowed);
  }
});

module.exports = { searchYouTube };

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Server pencarian MusikKu di http://127.0.0.1:${PORT}`));
}
