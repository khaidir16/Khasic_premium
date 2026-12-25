'use strict';
/* Pra-cache: cocokkan lagu populer (chart iTunes per negara & genre, plus lagu teratas artis-artisnya) ke video
   YouTube lewat pencarian server, lalu simpan ke cache bersama yt/catalog:{id}. Lagu yang sudah ada di cache
   diputar penuh oleh aplikasi tanpa memakai kuota API.

   Penilaian video sama dengan aplikasi (js/sources.js findOnYouTube); video yang meragukan tidak disimpan.
   Cache yang sudah ada (termasuk perbaikan admin) tidak ditimpa.

   Pemakaian: node server/precache.js [--max N] [--daily]
     --max N   paling banyak N lagu dicari per putaran (bawaan 2500)
     --daily   ulangi setiap 24 jam (hanya lagu yang belum ada di cache yang dicari) */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { searchYouTube } = require('./search-server');
const { DOCS, BASE, call } = require('./fb');

const args = process.argv.slice(2);
const MAX = args.includes('--max') ? Number(args[args.indexOf('--max') + 1]) || 2500 : 2500;
const DAILY = args.includes('--daily');
const GAP_MS = 2500; // jeda antar pencarian YouTube agar tidak dianggap robot
const STATE_FILE = path.join(os.homedir(), '.musikku-precache.json'); // lagu yang tidak cocok: dicoba lagi setelah 30 hari
const RETRY_AFTER = 30 * 864e5;

const COUNTRIES = ['id', 'us', 'gb', 'jp'];
// Genre di aplikasi (GENRES) + genre di js/suggest.js (GENRE_IDS)
const GENRES = ['1259', '14', '51', '18', '21', '15', '17', '7', '20', '10', '11', '16', '27', '12', '22', '5', '100020', '1274', '24',
  '1073', '1076', '1004', '1152', '1153', '1006', '1169', '6', '2', '1289', '1048', '29', '100051'];
const BAD = ['cover', 'karaoke', 'live', 'remix', 'slowed', 'sped up', 'reaction', '8d', 'instrumental', 'nightcore'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const mainArtist = (a) => (a || '').split(/,|&| feat\.? | ft\.? | x /i)[0].trim();

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if ((res.status === 403 || res.status === 429) && attempt < 3) { await sleep(60e3); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 2) throw err;
      await sleep(5000);
    } finally {
      clearTimeout(timer);
    }
  }
}

// API lookup iTunes dibatasi ±20 permintaan/menit (RSS chart tidak dibatasi)
let itunesLast = 0;
async function itunesLookup(params) {
  const wait = itunesLast + 3200 - Date.now();
  if (wait > 0) await sleep(wait);
  itunesLast = Date.now();
  return getJson(`https://itunes.apple.com/lookup?${new URLSearchParams(params)}`);
}

const fromItunes = (r) => ({
  id: String(r.trackId), title: r.trackName, artist: r.artistName, artistId: String(r.artistId || ''),
  album: r.collectionName || '', dur: (r.trackTimeMillis || 0) / 1000,
});

async function collectSongs() {
  const byCountry = new Map(COUNTRIES.map((cc) => [cc, new Set()]));
  for (const cc of COUNTRIES) {
    for (const g of cc === 'id' ? ['', ...GENRES] : ['']) {
      try {
        const d = await getJson(`https://itunes.apple.com/${cc}/rss/topsongs/limit=100${g ? `/genre=${g}` : ''}/json`);
        for (const e of [].concat(d.feed?.entry || [])) byCountry.get(cc).add(e.id.attributes['im:id']);
      } catch (err) {
        log('chart gagal', cc, g, err.message);
      }
    }
  }
  const songs = new Map();
  for (const [cc, ids] of byCountry) {
    const list = [...ids].filter((id) => !songs.has(id));
    for (let i = 0; i < list.length; i += 150) {
      const d = await itunesLookup({ id: list.slice(i, i + 150).join(','), country: cc }).catch(() => ({ results: [] }));
      for (const r of d.results || []) if (r.kind === 'song') songs.set(String(r.trackId), fromItunes(r));
    }
  }
  log('lagu dari chart:', songs.size);
  // Tambah 10 lagu teratas dari artis yang paling sering muncul di chart
  const count = new Map();
  for (const s of songs.values()) if (s.artistId) count.set(s.artistId, (count.get(s.artistId) || 0) + 1);
  const artists = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([id]) => id);
  for (let i = 0; i < artists.length; i += 20) {
    const d = await itunesLookup({ id: artists.slice(i, i + 20).join(','), entity: 'song', limit: '10', country: 'id' }).catch(() => ({ results: [] }));
    for (const r of d.results || []) if (r.wrapperType === 'track' && r.kind === 'song') songs.set(String(r.trackId), fromItunes(r));
  }
  log('lagu + lagu teratas artis:', songs.size);
  return [...songs.values()].filter((s) => s.title && s.artist && s.dur > 30);
}

async function existingKeys(ids) {
  const have = new Set();
  for (let i = 0; i < ids.length; i += 100) {
    const docs = ids.slice(i, i + 100).map((id) => `${BASE}/yt/catalog:${id}`);
    const res = await call(`${DOCS}:batchGet`, { method: 'POST', body: { documents: docs } });
    for (const r of res) if (r.found) have.add(r.found.name.split('catalog:')[1]);
  }
  return have;
}

// Sama dengan penilaian di aplikasi: channel resmi/"- Topic", nama artis, "official", durasi sama
function pick(song, items) {
  const want = `${song.title} ${song.album}`.toLowerCase();
  const artist = mainArtist(song.artist).toLowerCase();
  const scored = items.map((it, rank) => {
    const title = (it.snippet.title || '').toLowerCase();
    const channel = (it.snippet.channelTitle || '').toLowerCase();
    const chanName = channel.replace(/\s*-\s*topic$|vevo$|\s*official$/g, '').trim();
    let s = -rank * 0.5;
    if (channel.endsWith(' - topic')) s += 6;
    if (chanName && (channel.includes(artist) || artist.includes(chanName))) s += 4;
    if (/official/.test(title)) s += 2;
    if (/official audio|audio resmi/.test(title)) s += 2;
    for (const bad of BAD) if (title.includes(bad) && !want.includes(bad)) s -= 5;
    const diff = it._dur ? Math.abs(it._dur - song.dur) : 999;
    s += diff <= 3 ? 4 : diff <= 10 ? 3 : diff <= 25 ? 1 : diff > 120 ? -8 : diff > 60 ? -4 : 0;
    return { id: it.id.videoId, s, diff };
  }).sort((a, b) => b.s - a.s);
  const best = scored[0];
  if (!best || best.diff > 25 || best.s < 4) return null;
  return scored.filter((x) => x.s > 0).slice(0, 5).map((x) => x.id);
}

async function writeCache(batch) {
  if (!batch.length) return 0;
  const now = Date.now();
  const res = await call(`${DOCS}:batchWrite`, {
    method: 'POST',
    body: {
      writes: batch.map(({ id, ids }) => ({
        update: { name: `${BASE}/yt/catalog:${id}`, fields: { ids: { arrayValue: { values: ids.map((v) => ({ stringValue: v })) } }, at: { integerValue: String(now) } } },
        currentDocument: { exists: false }, // jangan timpa cache/perbaikan yang sudah ada
      })),
    },
  });
  return (res.status || []).filter((s) => !s.code).length;
}

async function run() {
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { miss: {} };
  const songs = await collectSongs();
  const have = await existingKeys(songs.map((s) => s.id));
  const now = Date.now();
  const todo = songs.filter((s) => !have.has(s.id) && !(now - (state.miss[s.id] || 0) < RETRY_AFTER)).slice(0, MAX);
  log(`sudah di cache: ${have.size}, perlu dicari: ${todo.length}`);
  let saved = 0;
  let miss = 0;
  let errors = 0;
  let pending = [];
  for (const [i, song] of todo.entries()) {
    try {
      const items = await searchYouTube(`${song.artist} ${song.title} audio`, 6);
      errors = 0;
      const ids = pick(song, items);
      if (ids) pending.push({ id: song.id, ids });
      else { state.miss[song.id] = Date.now(); miss++; }
    } catch (err) {
      errors++;
      log('pencarian gagal:', song.artist, '-', song.title, err.message);
      // YouTube mulai menolak: hentikan putaran ini agar alamat IP tidak diblokir
      if (errors >= 5 || /429|403/.test(err.message)) { log('dihentikan: YouTube menolak permintaan'); break; }
    }
    if (pending.length >= 50) { saved += await writeCache(pending); pending = []; fs.writeFileSync(STATE_FILE, JSON.stringify(state)); }
    if ((i + 1) % 100 === 0) log(`${i + 1}/${todo.length} dicari • tersimpan ${saved} • tidak cocok ${miss}`);
    await sleep(GAP_MS + Math.random() * 1500);
  }
  saved += await writeCache(pending);
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  log(`selesai: tersimpan ${saved}, tidak cocok ${miss}, total di cache untuk lagu chart ${have.size + saved}`);
}

(async () => {
  do {
    try { await run(); } catch (err) { log('putaran gagal:', err.message); }
    if (DAILY) await sleep(24 * 3600e3);
  } while (DAILY);
})();
