'use strict';
/* Saran lagu untuk sekumpulan lagu (playlist atau antrian): lagu lain dari artis-artis di dalamnya
   ditambah lagu populer dari genre yang sama (chart iTunes Indonesia per genre).
   Dipakai oleh "Lagu yang disarankan" di playlist dan Acak Pintar. */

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

async function suggestFor(tracks, { n = 10, seed = '', name = '' } = {}) {
  const keys = new Set(tracks.map(keyOf));
  const sigs = new Set(tracks.map(songSig));
  const count = new Map();
  for (const t of tracks) {
    const a = mainArtist(t.artist);
    const k = normText(a);
    if (!k || t.source === 'radio') continue;
    const c = count.get(k) || { name: a, id: '', n: 0 };
    c.n++;
    if (t.source === 'catalog' && t.artistId) c.id = t.artistId;
    count.set(k, c);
  }
  const top = [...count.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  // Hemat batas iTunes (±20 permintaan/menit): paling banyak 4 nama artis dicari sekaligus
  await Promise.all(top.filter((a) => !a.id).slice(0, 4).map(async (a) => { a.id = await resolveArtistId(a.name); }));
  const ids = [...new Set(top.map((a) => a.id).filter(Boolean))];
  primeArtistSongs(ids);
  const lists = await Promise.all(ids.map((id) => artistSongs(id).catch(() => [])));

  const genreCount = new Map();
  for (const l of lists) for (const t of l) if (GENRE_IDS[t.genre]) genreCount.set(t.genre, (genreCount.get(t.genre) || 0) + 1);
  const genres = [...genreCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => GENRE_IDS[g]);
  const [charts, byName] = await Promise.all([
    Promise.all((genres.length ? genres : ['']).map((g) => chart('id', g).catch(() => []))),
    !tracks.length && name ? searchCatalog(name).catch(() => []) : [],
  ]);

  const seen = new Set();
  const fresh = (t) => {
    const s = songSig(t);
    if (keys.has(keyOf(t)) || sigs.has(s) || seen.has(s)) return false;
    seen.add(s);
    return true;
  };
  const fromArtists = shuffled([...byName, ...lists.flatMap((l) => l.slice(0, 25))], `${seed}a`).filter(fresh);
  const fromGenre = shuffled(charts.flat(), `${seed}g`).filter(fresh);
  // Selang-seling: 3 lagu dari artis yang sama, 2 lagu dari genre yang sama
  const out = [];
  let i = 0;
  let j = 0;
  while (out.length < n && (i < fromArtists.length || j < fromGenre.length)) {
    for (let k = 0; k < 3 && i < fromArtists.length; k++) out.push(fromArtists[i++]);
    for (let k = 0; k < 2 && j < fromGenre.length; k++) out.push(fromGenre[j++]);
  }
  return out.slice(0, n);
}
