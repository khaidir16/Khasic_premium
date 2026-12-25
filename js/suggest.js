'use strict';
/* Rekomendasi lagu yang setema: lagu berikutnya harus mirip dengan lagu sebelumnya (atau isi playlist),
   bukan sekadar populer. Sinyalnya:
   - artis yang sama dan artis serupa (Deezer: daftar artis serupa + radio artis, lewat JSONP tanpa key);
   - genre lagu per lagu dari katalog iTunes (persis > satu keluarga > berdekatan; genre jauh dibuang);
   - chart genre yang sama hanya sebagai cadangan bila kandidat kurang.
   Dipakai oleh putar otomatis, Radio lagu, Acak Pintar, dan "Lagu yang disarankan". */

// Nama genre iTunes -> ID chart genre (semuanya dicek tersedia untuk Indonesia)
const GENRE_IDS = {
  'Pop': '14', 'Indo Pop': '1259', 'Indie Pop': '100020', 'Dangdut': '1274', 'Reggae': '24', 'Hip-Hop/Rap': '18',
  'Hip-Hop': '1073', 'Rap': '1076', 'Alternative': '20', 'Electronic': '7', 'Dance': '17', 'Rock': '21', 'Indie Rock': '1004',
  'Hard Rock': '1152', 'Metal': '1153', 'Punk': '1006', 'R&B/Soul': '15', 'K-Pop': '51', 'J-Pop': '27', 'Jazz': '11',
  'Soundtrack': '1169', 'Singer/Songwriter': '10', 'Latin': '12', 'Country': '6', 'Blues': '2', 'Folk': '1289',
  'House': '1048', 'Anime': '29', 'Afrobeats': '100051',
};

// Lagu dari YouTube tidak punya ID artis katalog: cari lewat nama (disimpan agar tidak mencari ulang)
const artistIdByName = store.get('artistIdByName', {});

async function resolveArtistId(name) {
  const k = normText(name);
  if (!k) return '';
  if (k in artistIdByName) return artistIdByName[k];
  let list;
  try { list = await searchCatalog(name); } catch { return ''; }
  artistIdByName[k] = list.find((t) => normText(mainArtist(t.artist)) === k)?.artistId || '';
  const keys = Object.keys(artistIdByName);
  if (keys.length > 500) for (const old of keys.slice(0, keys.length - 500)) delete artistIdByName[old];
  store.set('artistIdByName', artistIdByName);
  return artistIdByName[k];
}

/* ---------- Keluarga genre ---------- */

const GENRE_FAMILIES = [
  ['dangdut', /dangdut|koplo|campursari/],
  ['reggae', /reggae|ska|dub\b|dancehall/],
  ['kpop', /k-pop/],
  ['jpop', /j-pop|anime|j-rock/],
  ['metal', /metal|hardcore/],
  ['rock', /rock|alternative|punk|grunge|emo/],
  ['urban', /hip-hop|rap|r&b|soul|trap|afrobeat/],
  ['edm', /dance|electronic|house|techno|edm|breakbeat|trance|dubstep|drum/],
  ['jazz', /jazz|blues/],
  ['folk', /folk|country|americana|acoustic/],
  ['latin', /latin|reggaeton/],
  ['religi', /christian|gospel|religi|worship|islam/],
  ['classical', /classical|klasik/],
  ['pop', /pop|singer|songwriter|soundtrack/],
];
const familyOf = (g) => (GENRE_FAMILIES.find(([, re]) => re.test((g || '').toLowerCase())) || [''])[0];
const NEAR = new Set(['pop|rock', 'pop|urban', 'pop|edm', 'pop|kpop', 'pop|jpop', 'pop|folk', 'rock|metal', 'urban|edm', 'jazz|urban', 'rock|folk']);
const near = (a, b) => NEAR.has(`${a}|${b}`) || NEAR.has(`${b}|${a}`);
// Keluarga genre khusus yang sering tercampur ke pop umum oleh data artis serupa
const NICHE = new Set(['dangdut', 'reggae', 'metal', 'jazz', 'kpop', 'jpop', 'religi', 'latin', 'edm', 'classical', 'folk']);
// Cadangan chart per keluarga genre
const FAMILY_CHART = {
  pop: '14', rock: '21', metal: '1153', urban: '18', edm: '7', dangdut: '1274', reggae: '24', jazz: '11', folk: '1289',
  latin: '12', kpop: '51', jpop: '27', religi: '22', classical: '5',
};

// Nilai kecocokan genre lagu terhadap genre sasaran (Map genre -> bobot 0..1)
function genreScore(g, target) {
  if (!g || !target.size) return 0;
  const f = familyOf(g);
  let best = -4;
  for (const [tg, w] of target) {
    const tf = familyOf(tg);
    const s = g === tg ? 4 : f && f === tf ? 3 : f && tf && near(f, tf) ? 0.5 : -4;
    best = Math.max(best, s * (s > 0 ? w : 1));
  }
  return best;
}

/* ---------- Artis serupa (Deezer) ---------- */

let jsonpSeq = 0;
function jsonp(url, ms = 7000) {
  return new Promise((resolve, reject) => {
    const cb = `__mkDz${++jsonpSeq}`;
    const s = document.createElement('script');
    const done = (fn, v) => { clearTimeout(timer); delete window[cb]; s.remove(); fn(v); };
    const timer = setTimeout(() => done(reject, new Error('Deezer tidak merespons')), ms);
    window[cb] = (d) => done(resolve, d);
    s.onerror = () => done(reject, new Error('Deezer gagal dimuat'));
    s.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    document.head.append(s);
  });
}

const simArtistStore = store.get('simArtists', {}); // nama artis -> { at, list: [{ name, w }] }

// Artis serupa beserta bobot 0..1: gabungan daftar "artis serupa" dan artis di radio artis Deezer
async function similarArtists(name) {
  const k = normText(name);
  if (!k) return [];
  const hit = simArtistStore[k];
  if (hit && Date.now() - hit.at < 14 * 864e5) return hit.list;
  return cached(`sim|${k}`, async () => {
    const found = await jsonp(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=3`);
    const a = (found.data || []).find((x) => normText(x.name) === k);
    let list = [];
    if (a) {
      const [rel, rad] = await Promise.all([
        jsonp(`https://api.deezer.com/artist/${a.id}/related?limit=20`).catch(() => ({})),
        jsonp(`https://api.deezer.com/artist/${a.id}/radio?limit=50`).catch(() => ({})),
      ]);
      const w = new Map();
      (rel.data || []).forEach((x, i) => w.set(x.name, (w.get(x.name) || 0) + Math.max(0.3, 1 - i * 0.04)));
      for (const t of rad.data || []) {
        const n = t.artist?.name;
        if (n && normText(n) !== k) w.set(n, (w.get(n) || 0) + 0.6); // radio artis = gaya musik yang mirip
      }
      const max = Math.max(1, ...w.values());
      list = [...w.entries()].map(([n, v]) => ({ name: n, w: Math.min(1, v / max) })).sort((x, y) => y.w - x.w).slice(0, 20);
    }
    simArtistStore[k] = { at: Date.now(), list };
    const keys = Object.keys(simArtistStore);
    if (keys.length > 300) for (const old of keys.slice(0, keys.length - 300)) delete simArtistStore[old];
    store.set('simArtists', simArtistStore);
    return list;
  }, 24 * 3600e3);
}

/* ---------- Pemilih lagu setema ---------- */

// artists: [{ name, id, w }] artis acuan; genres: Map genre -> bobot; exclude: lagu yang tidak boleh muncul
async function themedPicks({ artists, genres, exclude = [], n = 10, seed = '', ownShare = 0.3, extra = [] }) {
  const keys = new Set(exclude.map(keyOf));
  const sigs = new Set(exclude.map(songSig));
  const own = new Set(artists.map((a) => normText(a.name)));
  // Kumpulkan artis serupa dari 3 artis acuan teratas
  const pool = new Map(); // nama artis ternormalisasi -> { name, id, w, own }
  for (const a of artists) pool.set(normText(a.name), { name: a.name, id: a.id || '', w: a.w, own: true });
  const sims = await Promise.all(artists.slice(0, 3).map((a) => similarArtists(a.name).catch(() => [])));
  sims.forEach((list, i) => {
    for (const s of list) {
      const k = normText(s.name);
      if (own.has(k)) continue;
      const cur = pool.get(k) || { name: s.name, id: '', w: 0, own: false };
      cur.w += s.w * artists[i].w;
      pool.set(k, cur);
    }
  });
  // Artis tambahan dari chart genre khusus (sudah punya ID katalog, tidak perlu dicari)
  for (const a of extra) {
    const k = normText(a.name);
    if (!own.has(k) && !pool.has(k)) pool.set(k, { name: a.name, id: a.id, w: a.w, own: false });
  }
  const ranked = [...pool.values()].sort((a, b) => Number(b.own) - Number(a.own) || b.w - a.w).slice(0, 16);
  // Hemat batas iTunes (±20 permintaan/menit): paling banyak 5 nama artis baru dicari sekaligus
  await Promise.all(ranked.filter((a) => !a.id).slice(0, 5).map(async (a) => { a.id = await resolveArtistId(a.name); }));
  const usable = ranked.filter((a) => a.id);
  primeArtistSongs(usable.map((a) => a.id));
  const lists = await Promise.all(usable.map((a) => artistSongs(a.id).catch(() => [])));

  // Genre sasaran yang belum diketahui: ambil dari lagu artis acuan
  if (!genres.size) {
    const c = new Map();
    usable.forEach((a, i) => { if (a.own) for (const t of lists[i]) if (t.genre) c.set(t.genre, (c.get(t.genre) || 0) + a.w); });
    const top = Math.max(0, ...c.values());
    for (const [g, v] of c) if (v >= top * 0.4) genres.set(g, v / top);
  }

  const rnd = seededRandom(seed || String(Date.now()));
  const seen = new Set();
  const cands = [];
  usable.forEach((a, i) => {
    // Profil genre artis: porsi lagunya yang genrenya persis sama dengan sasaran (artis "dangdut" vs artis yang kebetulan pop)
    const exact = lists[i].filter((t) => genres.has(t.genre)).length;
    const profile = lists[i].length ? exact / lists[i].length : 0;
    for (const t of lists[i].slice(0, 30)) {
      const sig = songSig(t);
      if (keys.has(keyOf(t)) || sigs.has(sig) || seen.has(sig)) continue;
      seen.add(sig);
      const g = genreScore(t.genre, genres);
      if (g < 0) continue; // genre jauh: dibuang
      cands.push({ t, artist: normText(a.name), own: a.own, s: g + (a.own ? 2 : 2.5 * Math.min(1, a.w)) + 2 * profile + rnd() * 2 });
    }
  });
  cands.sort((x, y) => y.s - x.s);
  // Variasi: maks. 2 lagu per artis serupa, porsi artis acuan dibatasi
  const out = [];
  const per = new Map();
  // Artis serupa sedikit (data Deezer kosong): lebih banyak lagu artis acuan daripada chart yang belum tentu senuansa
  const simCount = new Set(cands.filter((c) => !c.own).map((c) => c.artist)).size;
  const ownMax = Math.max(1, Math.round(n * (simCount < 3 ? Math.max(ownShare, 0.7) : ownShare)));
  let ownCount = 0;
  for (const c of cands) {
    if (out.length >= n) break;
    if ((per.get(c.artist) || 0) >= (c.own ? ownMax : 2)) continue;
    if (c.own && ownCount >= ownMax) continue;
    per.set(c.artist, (per.get(c.artist) || 0) + 1);
    if (c.own) ownCount++;
    out.push(c);
  }
  // Cadangan: chart genre yang sama (bukan chart umum)
  if (out.length < n && genres.size) {
    const g = [...genres.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const gid = GENRE_IDS[g] || FAMILY_CHART[familyOf(g)];
    if (gid) {
      const extra = shuffled(await chart('id', gid).catch(() => []), seed).filter((t) => {
        const sig = songSig(t);
        if (keys.has(keyOf(t)) || sigs.has(sig) || seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });
      for (const t of extra) {
        if (out.length >= n) break;
        out.push({ t, artist: normText(mainArtist(t.artist)), s: 0 });
      }
    }
  }
  // Urutkan agar artis yang sama tidak berurutan
  const res = [];
  const rest = [...out];
  while (rest.length) {
    const last = res.at(-1);
    const i = rest.findIndex((c) => !last || c.artist !== last.artist);
    res.push(...rest.splice(i < 0 ? 0 : i, 1));
  }
  return res.map((c) => c.t);
}

// Lagu-lagu yang setema dengan satu lagu (putar otomatis & Radio lagu)
async function similarTo(track, { n = 10, exclude = [], seed = '' } = {}) {
  const name = mainArtist(track.artist);
  const id = track.source === 'catalog' && track.artistId ? track.artistId : await resolveArtistId(name);
  // Genre sasaran: genre lagu ini + genre dominan artisnya (label genre per lagu di katalog kadang kurang tepat,
  // mis. lagu koplo berlabel "Indo Pop" padahal sebagian besar lagu artisnya "Dangdut")
  const songs = id ? await artistSongs(id).catch(() => []) : [];
  const genres = new Map();
  const own = track.genre || songs.find((s) => s.id === String(track.id))?.genre || '';
  const count = new Map();
  for (const s of songs) if (s.genre) count.set(s.genre, (count.get(s.genre) || 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]);
  if (top[0]) genres.set(top[0][0], 0.8);
  if (top[1] && top[1][1] >= top[0][1] * 0.6) genres.set(top[1][0], 0.6);
  if (own) genres.set(own, 1);
  // Genre khusus (mis. Dangdut, Reggae, Metal) yang cukup besar porsinya di katalog artis: ikutkan artis dari
  // chart genre itu, karena data artis serupa sering mengelompokkannya ke pop umum
  let extra = [];
  const niche = top.find(([g, c]) => NICHE.has(familyOf(g)) && c >= songs.length * 0.3);
  if (niche) {
    genres.set(niche[0], Math.max(genres.get(niche[0]) || 0, 0.9));
    const gid = GENRE_IDS[niche[0]] || FAMILY_CHART[familyOf(niche[0])];
    const ch = gid ? await chart('id', gid).catch(() => []) : [];
    const seen = new Set([normText(name)]);
    for (const t of ch) {
      const k = normText(mainArtist(t.artist));
      if (!t.artistId || seen.has(k)) continue;
      seen.add(k);
      extra.push({ name: mainArtist(t.artist), id: t.artistId, w: 0.7 });
      if (extra.length >= 6) break;
    }
  }
  return themedPicks({
    artists: [{ name, id, w: 1 }], genres, exclude: [track, ...exclude], n, seed, ownShare: 0.3, extra,
  });
}

// Saran untuk sekumpulan lagu (playlist, antrian Acak Pintar)
async function suggestFor(tracks, { n = 10, seed = '', name = '' } = {}) {
  const count = new Map();
  const genres = new Map();
  for (const t of tracks) {
    if (t.source === 'radio') continue;
    const a = mainArtist(t.artist);
    const k = normText(a);
    if (!k) continue;
    const c = count.get(k) || { name: a, id: '', n: 0 };
    c.n++;
    if (t.source === 'catalog' && t.artistId) c.id = t.artistId;
    count.set(k, c);
    if (t.genre) genres.set(t.genre, (genres.get(t.genre) || 0) + 1);
  }
  const maxG = Math.max(0, ...genres.values());
  for (const [g, v] of genres) if (v < maxG * 0.25) genres.delete(g); else genres.set(g, v / maxG);
  const top = [...count.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  if (!top.length) {
    const byName = name ? await searchCatalog(name).catch(() => []) : [];
    const pool = byName.length ? byName : await chart('id').catch(() => []);
    return shuffled(pool, seed).slice(0, n);
  }
  const maxN = top[0].n;
  return themedPicks({
    artists: top.map((a) => ({ name: a.name, id: a.id, w: Math.max(0.3, a.n / maxN) })),
    genres, exclude: tracks, n, seed, ownShare: 0.4,
  });
}
