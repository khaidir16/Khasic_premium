'use strict';
/* Sumber data: katalog iTunes, chart, genre, album, artis, Audius, Jamendo, YouTube, lirik */

const bigArt = (url, size = 600) => (url ? artUrl(url, size) : '');
const idFromUrl = (re, u) => (re.exec(u || '') || [])[1] || '';
const albumIdFromUrl = (u) => idFromUrl(/\/album\/(?:[^/?]*\/)?(\d+)/, u);
const artistIdFromUrl = (u) => idFromUrl(/\/artist\/(?:[^/?]*\/)?(\d+)/, u);
const cleanAlbum = (name) => (name || '').replace(/\s+-\s+(Single|EP)$/i, '');

const GENRES = [
  { id: '1259', name: 'Indo Pop', color: '#e8115b' },
  { id: '14', name: 'Pop', color: '#148a08' },
  { id: '51', name: 'K-Pop', color: '#dc148c' },
  { id: '18', name: 'Hip-Hop/Rap', color: '#bc5900' },
  { id: '21', name: 'Rock', color: '#e91429' },
  { id: '15', name: 'R&B/Soul', color: '#1e3264' },
  { id: '17', name: 'Dance', color: '#8d67ab' },
  { id: '7', name: 'Electronic', color: '#0d73ec' },
  { id: '20', name: 'Alternatif', color: '#608108' },
  { id: '10', name: 'Singer/Songwriter', color: '#a56752' },
  { id: '11', name: 'Jazz', color: '#477d95' },
  { id: '16', name: 'Soundtrack', color: '#7358ff' },
  { id: '27', name: 'J-Pop', color: '#e1118c' },
  { id: '12', name: 'Latin', color: '#e1640e' },
  { id: '22', name: 'Rohani', color: '#27856a' },
  { id: '5', name: 'Klasik', color: '#7d4b32' },
];

const CHARTS = [
  { id: 'id', name: 'Top 50 Indonesia', color: '#e8115b' },
  { id: 'us', name: 'Top 50 Amerika Serikat', color: '#1e3264' },
  { id: 'gb', name: 'Top 50 Inggris', color: '#8d67ab' },
  { id: 'jp', name: 'Top 50 Jepang', color: '#e1640e' },
];

/* ---------- Katalog lagu (iTunes Search API, gratis tanpa key) ---------- */

function fromItunes(r) {
  return {
    source: 'catalog',
    id: String(r.trackId),
    title: r.trackName,
    artist: r.artistName,
    artistId: r.artistId ? String(r.artistId) : '',
    album: r.collectionName || '',
    albumId: r.collectionId ? String(r.collectionId) : '',
    artwork: bigArt(r.artworkUrl100),
    duration: (r.trackTimeMillis || 0) / 1000,
    preview: r.previewUrl || '',
    link: r.trackViewUrl || '',
    year: (r.releaseDate || '').slice(0, 4),
    genre: r.primaryGenreName || '',
    trackNumber: r.trackNumber || 0,
    discNumber: r.discNumber || 1,
    explicit: r.trackExplicitness === 'explicit',
  };
}

function albumType(name, count) {
  if (/\s-\s+Single$/i.test(name) || count <= 3) return 'Single';
  if (/\s-\s+EP$/i.test(name) || count <= 6) return 'EP';
  return 'Album';
}

function fromItunesAlbum(r) {
  return {
    id: String(r.collectionId),
    name: cleanAlbum(r.collectionName),
    artist: r.artistName,
    artistId: r.artistId ? String(r.artistId) : '',
    artwork: bigArt(r.artworkUrl100),
    year: (r.releaseDate || '').slice(0, 4),
    date: r.releaseDate || '',
    count: r.trackCount || 0,
    type: albumType(r.collectionName, r.trackCount || 0),
    copyright: r.copyright || '',
    genre: r.primaryGenreName || '',
  };
}

function dedupe(tracks) {
  const seen = new Set();
  return tracks.filter((t) => {
    const k = `${t.title}|${t.artist}`.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Catatan: jangan kirim media=music. Dengan parameter itu, iTunes mengalihkan permintaan dari iPhone/iPad
// ke aplikasi Music (musics://) sehingga pencarian gagal. Hasil tanpa parameter itu identik.
async function itunes(path, params) {
  const p = new URLSearchParams({ country: COUNTRY, ...params });
  const res = await fetchT(`https://itunes.apple.com/${path}?${p}`);
  if (!res.ok) {
    throw new Error(res.status === 403 || res.status === 429
      ? 'Terlalu banyak permintaan, tunggu sebentar lalu coba lagi.'
      : `Katalog error ${res.status}`);
  }
  return res.json();
}

function searchCatalog(q) {
  return cached(`cat|${q.toLowerCase()}`, async () => {
    const d = await itunes('search', { term: q, entity: 'song', limit: '40' });
    return dedupe(d.results.filter((r) => r.kind === 'song').map(fromItunes));
  });
}

function searchAlbums(q) {
  return cached(`albums|${q.toLowerCase()}`, async () => {
    const d = await itunes('search', { term: q, entity: 'album', limit: '25' });
    return d.results.filter((r) => r.collectionId).map(fromItunesAlbum);
  });
}

function artistsFrom(tracks) {
  const m = new Map();
  for (const t of tracks) {
    if (t.artistId && !m.has(t.artistId)) m.set(t.artistId, { id: t.artistId, name: t.artist, artwork: t.artwork });
  }
  return [...m.values()];
}

const lookupArtistSongs = (id) => itunes('lookup', { id, entity: 'song', limit: '50' })
  .then((d) => dedupe(d.results.filter((r) => r.wrapperType === 'track' && r.kind === 'song').map(fromItunes)));

// Isi cache artistSongs untuk banyak artis dengan satu permintaan lookup (hemat batas iTunes ±20/menit).
// Entri cache langsung dipasang (berisi janji) agar seksi lain yang memuat bersamaan ikut memakainya.
function primeArtistSongs(ids) {
  const need = [...new Set(ids.map(String))].filter((id) => {
    const hit = cache.get(`artist-songs|${id}`);
    return !hit || Date.now() - hit.t >= 10 * 60e3;
  });
  if (need.length < 2) return Promise.resolve();
  const all = lookupMany(need, { entity: 'song', limit: '50' }).then((rows) => {
    const by = new Map(need.map((id) => [id, []]));
    let cur = null;
    for (const r of rows) {
      if (r.wrapperType === 'artist') cur = String(r.artistId);
      else if (r.wrapperType === 'track' && r.kind === 'song' && by.has(cur)) by.get(cur).push(r);
    }
    return by;
  });
  for (const id of need) {
    const key = `artist-songs|${id}`;
    const p = all.then((by) => (by.get(id)?.length ? dedupe(by.get(id).map(fromItunes)) : lookupArtistSongs(id)))
      .catch(() => lookupArtistSongs(id))
      .catch((err) => { cache.delete(key); throw err; });
    cache.set(key, { t: Date.now(), p });
  }
  return all.then(() => {}, () => {});
}

function artistSongs(artistId) {
  return cached(`artist-songs|${artistId}`, () => lookupArtistSongs(artistId));
}

function artistInfo(artistId) {
  return cached(`artist-info|${artistId}`, async () => {
    const d = await itunes('lookup', { id: artistId });
    const a = d.results[0];
    if (!a) throw new Error('Artis tidak ditemukan.');
    return { id: String(a.artistId), name: a.artistName, genre: a.primaryGenreName || '', genreId: String(a.primaryGenreId || '') };
  }, 60 * 60e3);
}

// Lagu populer: hasil pencarian iTunes diurutkan berdasarkan popularitas
function artistPopular(artistId, name) {
  return cached(`artist-pop|${artistId}`, async () => {
    const d = await itunes('search', { term: name, entity: 'song', attribute: 'artistTerm', limit: '60' });
    let songs = dedupe(d.results.filter((r) => r.kind === 'song' && String(r.artistId) === artistId).map(fromItunes));
    if (songs.length < 5) songs = dedupe([...songs, ...(await artistSongs(artistId))]);
    return songs.slice(0, 30);
  });
}

function artistAlbums(artistId) {
  return cached(`artist-albums|${artistId}`, async () => {
    const d = await itunes('lookup', { id: artistId, entity: 'album', limit: '200' });
    const seen = new Set();
    return d.results
      .filter((r) => r.wrapperType === 'collection')
      .map(fromItunesAlbum)
      .filter((a) => {
        const k = a.name.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, 30 * 60e3);
}

function albumDetail(albumId) {
  return cached(`album|${albumId}`, async () => {
    const d = await itunes('lookup', { id: albumId, entity: 'song' });
    const info = d.results.find((r) => r.wrapperType === 'collection');
    if (!info) throw new Error('Album tidak ditemukan.');
    const album = fromItunesAlbum(info);
    const tracks = d.results
      .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
      .map(fromItunes)
      .sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber);
    album.type = albumType(info.collectionName, tracks.length || album.count);
    return { album, tracks };
  }, 30 * 60e3);
}

/* ---------- Chart & genre (RSS iTunes, gratis) ---------- */

function feedEntries(d) {
  return [].concat(d.feed?.entry || []);
}

function fromFeedSong(e) {
  const links = [].concat(e.link || []);
  const collectionHref = e['im:collection']?.link?.attributes?.href || links[0]?.attributes?.href || '';
  return {
    source: 'catalog',
    id: e.id.attributes['im:id'],
    title: e['im:name'].label,
    artist: e['im:artist'].label,
    artistId: artistIdFromUrl(e['im:artist']?.attributes?.href),
    album: cleanAlbum(e['im:collection']?.['im:name']?.label || ''),
    albumId: albumIdFromUrl(collectionHref),
    artwork: bigArt([].concat(e['im:image']).at(-1).label),
    duration: 0,
    preview: links.find((l) => l.attributes?.['im:assetType'] === 'preview')?.attributes.href || '',
    link: links[0]?.attributes?.href || '',
  };
}

function chart(cc = 'id', genre = '') {
  return cached(`chart|${cc}|${genre}`, async () => {
    const g = genre ? `/genre=${genre}` : '';
    const res = await fetchT(`https://itunes.apple.com/${cc}/rss/topsongs/limit=50${g}/json`);
    if (!res.ok) throw new Error(`Chart error ${res.status}`);
    return feedEntries(await res.json()).map(fromFeedSong);
  }, 30 * 60e3);
}

function topAlbums(cc = 'id', genre = '') {
  return cached(`top-albums|${cc}|${genre}`, async () => {
    const g = genre ? `/genre=${genre}` : '';
    const res = await fetchT(`https://itunes.apple.com/${cc}/rss/topalbums/limit=25${g}/json`);
    if (!res.ok) throw new Error(`Chart error ${res.status}`);
    return feedEntries(await res.json()).map((e) => {
      const name = e['im:name'].label;
      const count = Number(e['im:itemCount']?.label || 0);
      return {
        id: e.id.attributes['im:id'],
        name: cleanAlbum(name),
        artist: e['im:artist'].label,
        artistId: artistIdFromUrl(e['im:artist']?.attributes?.href),
        artwork: bigArt([].concat(e['im:image']).at(-1).label),
        year: (e['im:releaseDate']?.label || '').slice(0, 4),
        date: e['im:releaseDate']?.label || '',
        count,
        type: albumType(name, count || 10),
      };
    });
  }, 30 * 60e3);
}

/* ---------- Sumber musik gratis: Audius & Jamendo ---------- */

const AUDIUS = 'https://api.audius.co/v1/tracks';

function fromAudius(t) {
  return {
    source: 'audius',
    id: t.id,
    title: t.title,
    artist: t.user?.name || '',
    artwork: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
    duration: t.duration || 0,
    src: `${AUDIUS}/${t.id}/stream?app_name=${APP_NAME}`,
    link: t.permalink ? `https://audius.co${t.permalink}` : '',
  };
}

async function audiusFetch(url) {
  const res = await fetchT(url);
  if (!res.ok) throw new Error(`Audius error ${res.status}`);
  const { data = [] } = await res.json();
  return data.filter((t) => t.is_streamable !== false && !t.is_stream_gated).map(fromAudius);
}

function searchAudius(q) {
  const p = new URLSearchParams({ app_name: APP_NAME, limit: '20', query: q });
  return cached(`audius|${q.toLowerCase()}`, () => audiusFetch(`${AUDIUS}/search?${p}`));
}

function trendingAudius() {
  const p = new URLSearchParams({ app_name: APP_NAME, limit: '20' });
  return cached('audius-trending', () => audiusFetch(`${AUDIUS}/trending?${p}`), 30 * 60e3);
}

function searchJamendo(q) {
  if (!state.keys.jamendo) return Promise.reject(new NeedKeyError('Jamendo'));
  return cached(`jamendo|${q.toLowerCase()}`, async () => {
    const params = new URLSearchParams({
      client_id: state.keys.jamendo, format: 'json', limit: '20', audioformat: 'mp32', imagesize: '300',
    });
    if (q) params.set('search', q);
    else params.set('order', 'popularity_week');
    const res = await fetchT(`https://api.jamendo.com/v3.0/tracks/?${params}`);
    const data = await res.json();
    if (!res.ok || data.headers?.status !== 'success') {
      throw new Error(data.headers?.error_message || `Jamendo error ${res.status}`);
    }
    return data.results.filter((t) => t.audio).map((t) => ({
      source: 'jamendo',
      id: String(t.id),
      title: t.name,
      artist: t.artist_name,
      artwork: t.image || t.album_image || '',
      duration: t.duration || 0,
      src: t.audio,
      link: t.shareurl || '',
    }));
  });
}

/* ---------- YouTube ---------- */

// Kuota API habis: langsung pakai server cadangan selama 1 jam (tanpa mencoba API dulu), lalu coba API lagi
let ytQuotaOutUntil = store.get('ytQuotaOut', 0);
let searchServerDownUntil = 0;

// Server pencarian cadangan (folder server/, alamatnya di config/app.searchServer). null = tidak tersedia.
async function serverYtSearch(q, maxResults) {
  const base = (rc.searchServer || '').replace(/\/+$/, '');
  if (!/^https:\/\/[\w.-]+$/.test(base) || Date.now() < searchServerDownUntil) return null;
  try {
    const res = await fetchT(`${base}/yt?${new URLSearchParams({ q, n: String(maxResults) })}`, 6000);
    if (!res.ok) {
      searchServerDownUntil = Date.now() + (res.status === 429 ? 60e3 : 5 * 60e3);
      return null;
    }
    const d = await res.json();
    return Array.isArray(d.items) ? d.items.filter((it) => /^[\w-]{11}$/.test(it.id?.videoId || '')) : null;
  } catch {
    searchServerDownUntil = Date.now() + 5 * 60e3;
    return null;
  }
}

async function ytApiSearch(q, maxResults, key) {
  // search.list = 100 unit kuota per panggilan
  const p = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: String(maxResults), q, key,
  });
  const res = await fetchT(`https://www.googleapis.com/youtube/v3/search?${p}`);
  const data = await res.json();
  if (!res.ok) {
    const reason = data.error?.errors?.[0]?.reason;
    const quota = ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(reason) || res.status === 429;
    if (quota) {
      ytQuotaOutUntil = Date.now() + 3600e3;
      store.set('ytQuotaOut', ytQuotaOutUntil);
    }
    throw new Error(quota ? 'Kuota YouTube hari ini habis.' : data.error?.message || `YouTube error ${res.status}`);
  }
  recordYtSearch();
  return (data.items || []).filter((it) => it.id?.videoId);
}

// Kuota API dipakai lebih dulu; server cadangan hanya saat kuota habis atau API gagal
async function ytSearch(q, maxResults) {
  const key = state.keys.youtube;
  if (key && Date.now() >= ytQuotaOutUntil) {
    try {
      return await ytApiSearch(q, maxResults, key);
    } catch (err) {
      const backup = await serverYtSearch(q, maxResults);
      if (backup) return backup;
      throw err;
    }
  }
  const backup = await serverYtSearch(q, maxResults);
  if (backup) return backup;
  if (!key) throw new NeedKeyError('YouTube');
  throw new Error('Kuota YouTube hari ini habis.');
}

function searchYouTube(q) {
  return cached(`yt|${q.toLowerCase()}`, async () => (await ytSearch(q, 20)).map((it) => ({
    source: 'youtube',
    id: it.id.videoId,
    title: decodeHtml(it.snippet.title),
    artist: decodeHtml(it.snippet.channelTitle),
    artwork: (it.snippet.thumbnails?.high || it.snippet.thumbnails?.medium || {}).url || '',
    duration: it._dur || 0,
    link: `https://www.youtube.com/watch?v=${it.id.videoId}`,
  })), 60 * 60e3);
}

function isoDuration(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

// videos.list hanya 1 unit kuota
async function ytDurations(ids) {
  const p = new URLSearchParams({ part: 'contentDetails', id: ids.join(','), key: state.keys.youtube });
  try {
    const res = await fetchT(`https://www.googleapis.com/youtube/v3/videos?${p}`);
    if (!res.ok) return {};
    const d = await res.json();
    return Object.fromEntries((d.items || []).map((it) => [it.id, isoDuration(it.contentDetails?.duration)]));
  } catch {
    return {};
  }
}

async function catalogDuration(t) {
  if (t.duration || t.source !== 'catalog') return t.duration || 0;
  try {
    const d = await itunes('lookup', { id: t.id });
    return (d.results?.[0]?.trackTimeMillis || 0) / 1000;
  } catch {
    return 0;
  }
}

// Cari video YouTube yang paling cocok untuk lagu katalog:
// utamakan channel resmi/"- Topic" dan durasi yang sama dengan lagu aslinya (agar lirik pas, tanpa intro video klip).
async function findOnYouTube(t) {
  const k = keyOf(t);
  if (ytMap[k]?.length) return ytMap[k];
  // Cache bersama (Firebase): lagu yang pernah dicocokkan pengguna lain tidak memakai kuota lagi
  const shared = await cloudGetYt(k);
  if (shared) {
    ytMap[k] = shared;
    store.set('ytMap', ytMap);
    return shared;
  }
  const [items, songDur] = await Promise.all([ytSearch(`${t.artist} ${t.title} audio`, 5), catalogDuration(t)]);
  // Hasil server cadangan sudah membawa durasi; hasil API perlu videos.list (1 unit)
  const durs = !items.length ? {} : items.every((it) => it._dur)
    ? Object.fromEntries(items.map((it) => [it.id.videoId, it._dur]))
    : await ytDurations(items.map((it) => it.id.videoId));
  const want = `${t.title} ${t.album || ''}`.toLowerCase();
  const artist = mainArtist(t.artist).toLowerCase();
  const scored = items.map((it, rank) => {
    const title = decodeHtml(it.snippet.title).toLowerCase();
    const channel = decodeHtml(it.snippet.channelTitle).toLowerCase();
    const chanName = channel.replace(/\s*-\s*topic$|vevo$|\s*official$/g, '').trim();
    let s = -rank * 0.5;
    if (channel.endsWith(' - topic')) s += 6;
    if (chanName && (channel.includes(artist) || artist.includes(chanName))) s += 4;
    if (/official/.test(title)) s += 2;
    if (/official audio|audio resmi/.test(title)) s += 2;
    for (const bad of ['cover', 'karaoke', 'live', 'remix', 'slowed', 'sped up', 'reaction', '8d', 'instrumental', 'nightcore']) {
      if (title.includes(bad) && !want.includes(bad)) s -= 5;
    }
    const vd = durs[it.id.videoId];
    if (songDur && vd) {
      const diff = Math.abs(vd - songDur);
      s += diff <= 3 ? 4 : diff <= 10 ? 3 : diff <= 25 ? 1 : diff > 120 ? -8 : diff > 60 ? -4 : 0;
    }
    return { id: it.id.videoId, s };
  });
  const ids = scored.sort((a, b) => b.s - a.s).map((x) => x.id);
  if (ids.length) {
    ytMap[k] = ids;
    const keys = Object.keys(ytMap);
    if (keys.length > 800) for (const old of keys.slice(0, keys.length - 800)) delete ytMap[old];
    store.set('ytMap', ytMap);
    cloudPutYt(k, ids);
  }
  return ids;
}

function parseYouTubeId(text) {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(text);
  return m ? m[1] : null;
}

// Tempel link YouTube tidak butuh API key: judul diambil lewat oEmbed.
async function youtubeFromId(id) {
  const link = `https://www.youtube.com/watch?v=${id}`;
  const track = {
    source: 'youtube', id, title: 'Video YouTube', artist: '', duration: 0, link,
    artwork: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
  try {
    const res = await fetchT(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, 5000);
    if (res.ok) {
      const d = await res.json();
      track.title = d.title || track.title;
      track.artist = d.author_name || '';
    }
  } catch { /* judul default sudah cukup */ }
  return track;
}

/* ---------- Lirik (LRCLIB, gratis tanpa key) ---------- */

const cleanTitle = (t) => (t || '')
  .replace(/\s*[([](feat\.?|ft\.?|from|with|prod\.?)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+(single|ep)$/i, '')
  .trim();
const mainArtist = (a) => (a || '').split(/,|&| feat\.? | ft\.? | x /i)[0].trim();

function parseLrc(text) {
  const lines = [];
  for (const raw of (text || '').split('\n')) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: words });
  }
  return lines.sort((a, b) => a.t - b.t);
}

function fetchLyrics(t) {
  return cached(`lyrics|${keyOf(t)}`, async () => {
    let best = null;
    if (t.source === 'catalog') {
      const p = new URLSearchParams({ track_name: t.title, artist_name: t.artist });
      if (t.album) p.set('album_name', t.album);
      if (t.duration) p.set('duration', String(Math.round(t.duration)));
      const res = await fetchT(`https://lrclib.net/api/get?${p}`, 10000);
      if (res.ok) best = await res.json();
    }
    if (!best || (!best.syncedLyrics && !best.plainLyrics && !best.instrumental)) {
      const p = new URLSearchParams({ track_name: cleanTitle(t.title), artist_name: mainArtist(t.artist) });
      const res = await fetchT(`https://lrclib.net/api/search?${p}`, 10000);
      const list = res.ok ? await res.json() : [];
      const dur = t.duration || 0;
      list.sort((a, b) => (!!b.syncedLyrics - !!a.syncedLyrics)
        || (dur ? Math.abs(a.duration - dur) - Math.abs(b.duration - dur) : 0));
      best = list[0] || null;
    }
    if (!best) return null;
    if (best.instrumental) return { instrumental: true };
    const synced = best.syncedLyrics ? parseLrc(best.syncedLyrics) : null;
    return { synced: synced?.length ? synced : null, plain: best.plainLyrics || '' };
  }, 60 * 60e3);
}
