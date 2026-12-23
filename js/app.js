'use strict';

const APP_NAME = 'MusikKu';
const COUNTRY = 'ID';
const PLACEHOLDER_ART =
  'data:image/svg+xml,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="#333"/><text x="24" y="31" font-size="20" text-anchor="middle" fill="#888">♪</text></svg>');

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('mk_' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('mk_' + key, JSON.stringify(value));
    } catch { /* penyimpanan penuh: abaikan */ }
  },
};

const state = {
  view: 'browse',
  filter: 'all',
  query: '',
  ytQuery: '', // pencarian YouTube langsung hanya dijalankan atas aksi eksplisit (hemat kuota)
  artist: null,
  queue: store.get('queue', []),
  index: store.get('index', -1),
  current: null,
  playback: null, // { kind: 'yt', ids, i } | { kind: 'audio', src, preview }
  loaded: false,
  resolving: false,
  favorites: store.get('favorites', []),
  history: store.get('history', []),
  recent: store.get('recent', []),
  shuffle: store.get('shuffle', false),
  repeat: store.get('repeat', 'off'), // off | all | one
  volume: store.get('volume', 80),
  autoplay: store.get('autoplay', true),
  keys: {
    youtube: store.get('ytKey', ''),
    jamendo: store.get('jamendoId', ''),
  },
};

// Hasil pencocokan lagu katalog -> ID video YouTube, disimpan agar tidak memakai kuota lagi.
const ytMap = store.get('ytMap', {});

/* ---------- Utilitas ---------- */

const keyOf = (t) => `${t.source}:${t.id}`;
const isFav = (t) => state.favorites.some((f) => keyOf(f) === keyOf(t));
const SOURCE_LABEL = { catalog: 'Lagu', youtube: 'YouTube', audius: 'Audius', jamendo: 'Jamendo' };

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function decodeHtml(s) {
  return new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent;
}

function debounce(fn, ms) {
  let t;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

function img(src, cls = 'art') {
  return el('img', { class: cls, src: src || PLACEHOLDER_ART, alt: '', loading: 'lazy', onerror: useFallbackArt });
}

function useFallbackArt(e) {
  if (e.currentTarget.src !== PLACEHOLDER_ART) e.currentTarget.src = PLACEHOLDER_ART;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

class NeedKeyError extends Error {
  constructor(label) {
    super(`API key ${label} belum diisi.`);
    this.needKey = true;
  }
}

const cache = new Map();

// fetch dengan batas waktu agar UI tidak menggantung saat jaringan lambat (penting di HP)
async function fetchT(url, ms = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Koneksi lambat, coba lagi.');
    if (!navigator.onLine) throw new Error('Tidak ada koneksi internet.');
    throw new Error('Gagal terhubung ke server, coba lagi.');
  } finally {
    clearTimeout(timer);
  }
}
function cached(key, fn, ttl = 10 * 60e3) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fn().catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { t: Date.now(), p });
  return p;
}

/* ---------- Katalog lagu (iTunes Search API, gratis tanpa key) ---------- */

const bigArt = (url, size = 600) => (url ? url.replace(/\/\d+x\d+bb\./, `/${size}x${size}bb.`) : '');

function fromItunes(r) {
  return {
    source: 'catalog',
    id: String(r.trackId),
    title: r.trackName,
    artist: r.artistName,
    artistId: r.artistId ? String(r.artistId) : '',
    album: r.collectionName || '',
    artwork: bigArt(r.artworkUrl100),
    duration: (r.trackTimeMillis || 0) / 1000,
    preview: r.previewUrl || '',
    link: r.trackViewUrl || '',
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

async function itunes(path, params) {
  const p = new URLSearchParams({ country: COUNTRY, ...params });
  const res = await fetchT(`https://itunes.apple.com/${path}?${p}`);
  if (!res.ok) {
    throw new Error(res.status === 403 || res.status === 429
      ? 'Terlalu banyak pencarian, tunggu sebentar lalu coba lagi.'
      : `Katalog error ${res.status}`);
  }
  return res.json();
}

function searchCatalog(q) {
  return cached(`cat|${q.toLowerCase()}`, async () => {
    const d = await itunes('search', { term: q, media: 'music', entity: 'song', limit: '40' });
    return dedupe(d.results.filter((r) => r.kind === 'song').map(fromItunes));
  });
}

function artistSongs(artistId) {
  return cached(`artist|${artistId}`, async () => {
    const d = await itunes('lookup', { id: artistId, entity: 'song', limit: '50' });
    return dedupe(d.results.filter((r) => r.wrapperType === 'track' && r.kind === 'song').map(fromItunes));
  });
}

function artistsFrom(tracks) {
  const m = new Map();
  for (const t of tracks) {
    if (t.artistId && !m.has(t.artistId)) m.set(t.artistId, { id: t.artistId, name: t.artist, artwork: t.artwork });
  }
  return [...m.values()];
}

function topSongs() {
  return cached('top', async () => {
    const res = await fetchT(`https://itunes.apple.com/${COUNTRY.toLowerCase()}/rss/topsongs/limit=30/json`);
    if (!res.ok) throw new Error(`Chart error ${res.status}`);
    const d = await res.json();
    return (d.feed?.entry || []).map((e) => {
      const links = [].concat(e.link || []);
      const artistHref = e['im:artist']?.attributes?.href || '';
      return {
        source: 'catalog',
        id: e.id.attributes['im:id'],
        title: e['im:name'].label,
        artist: e['im:artist'].label,
        artistId: (/\/(\d+)(?:\?|$)/.exec(artistHref) || [])[1] || '',
        album: e['im:collection']?.['im:name']?.label || '',
        artwork: bigArt(e['im:image'].at(-1).label),
        duration: 0,
        preview: links.find((l) => l.attributes?.['im:assetType'] === 'preview')?.attributes.href || '',
        link: links[0]?.attributes?.href || '',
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

async function ytSearch(q, maxResults) {
  const key = state.keys.youtube;
  if (!key) throw new NeedKeyError('YouTube');
  // search.list = 100 unit kuota per panggilan
  const p = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: String(maxResults), q, key,
  });
  const res = await fetchT(`https://www.googleapis.com/youtube/v3/search?${p}`);
  const data = await res.json();
  if (!res.ok) {
    const reason = data.error?.errors?.[0]?.reason;
    throw new Error(reason === 'quotaExceeded'
      ? 'Kuota YouTube hari ini habis.'
      : data.error?.message || `YouTube error ${res.status}`);
  }
  return (data.items || []).filter((it) => it.id?.videoId);
}

function searchYouTube(q) {
  return cached(`yt|${q.toLowerCase()}`, async () => (await ytSearch(q, 20)).map((it) => ({
    source: 'youtube',
    id: it.id.videoId,
    title: decodeHtml(it.snippet.title),
    artist: decodeHtml(it.snippet.channelTitle),
    artwork: (it.snippet.thumbnails?.high || it.snippet.thumbnails?.medium || {}).url || '',
    duration: 0,
    link: `https://www.youtube.com/watch?v=${it.id.videoId}`,
  })), 60 * 60e3);
}

// Cari video YouTube yang paling cocok untuk lagu katalog (utamakan audio resmi).
async function findOnYouTube(t) {
  const k = keyOf(t);
  if (ytMap[k]?.length) return ytMap[k];
  const items = await ytSearch(`${t.artist} ${t.title}`, 5);
  const want = `${t.title} ${t.album}`.toLowerCase();
  const artist = t.artist.toLowerCase();
  const scored = items.map((it, rank) => {
    const title = decodeHtml(it.snippet.title).toLowerCase();
    const channel = decodeHtml(it.snippet.channelTitle).toLowerCase();
    let s = -rank;
    if (channel.endsWith(' - topic')) s += 6;
    if (channel.includes(artist) || artist.includes(channel.replace(/vevo$|official$/, '').trim())) s += 4;
    if (/official/.test(title)) s += 2;
    for (const bad of ['cover', 'karaoke', 'live', 'remix', 'slowed', 'sped up', 'reaction', '8d', 'instrumental']) {
      if (title.includes(bad) && !want.includes(bad)) s -= 5;
    }
    return { id: it.id.videoId, s };
  });
  const ids = scored.sort((a, b) => b.s - a.s).map((x) => x.id);
  if (ids.length) {
    ytMap[k] = ids;
    const keys = Object.keys(ytMap);
    if (keys.length > 800) for (const old of keys.slice(0, keys.length - 800)) delete ytMap[old];
    store.set('ytMap', ytMap);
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

/* ---------- Komponen tampilan ---------- */

function trackList(tracks, mode, { numbered = true } = {}) {
  const ul = el('ul', { class: 'tracks' });
  tracks.forEach((t, i) => {
    const play = () => (mode === 'queue' ? playIndex(i) : playList(tracks, i));
    const li = el('li', {
      class: 'track', tabindex: '0', onclick: play,
      onkeydown: (e) => { if (e.key === 'Enter') play(); },
    },
    el('span', { class: 'num', text: numbered ? String(i + 1) : '' }),
    img(t.artwork),
    el('div', { class: 'meta' },
      el('div', { class: 'title', text: t.title }),
      el('div', { class: 'artist', text: t.artist })),
    t.source === 'catalog' ? el('span', { class: 'badge none' }) : el('span', { class: `badge ${t.source}`, text: SOURCE_LABEL[t.source] }),
    el('span', { class: 'dur', text: t.duration ? fmt(t.duration) : '' }),
    el('button', {
      class: 'icon fav', title: 'Favorit', 'aria-label': 'Favorit',
      onclick: (e) => { e.stopPropagation(); toggleFav(t); },
    }, '♥'),
    mode === 'queue'
      ? el('button', {
        class: 'icon', title: 'Hapus dari antrian', 'aria-label': 'Hapus dari antrian',
        onclick: (e) => { e.stopPropagation(); removeFromQueue(i); },
      }, '✕')
      : el('button', {
        class: 'icon', title: 'Tambah ke antrian', 'aria-label': 'Tambah ke antrian',
        onclick: (e) => { e.stopPropagation(); addToQueue(t); },
      }, '+'));
    li.dataset.key = keyOf(t);
    li.dataset.i = String(i);
    ul.append(li);
  });
  refreshHighlights(ul);
  return ul;
}

function cardRow(tracks, { wrap = false } = {}) {
  const row = el('div', { class: wrap ? 'cards wrap' : 'cards' });
  tracks.forEach((t, i) => {
    const play = () => playList(tracks, i);
    const card = el('div', {
      class: 'card', tabindex: '0', onclick: play,
      onkeydown: (e) => { if (e.key === 'Enter') play(); },
    },
    el('div', { class: 'card-art' },
      img(t.artwork, ''),
      el('button', { class: 'fab', 'aria-label': `Putar ${t.title}`, onclick: (e) => { e.stopPropagation(); play(); } }, '▶')),
    el('div', { class: 'title', text: t.title }),
    el('div', { class: 'artist', text: t.source === 'catalog' ? t.artist : `${t.artist} · ${SOURCE_LABEL[t.source]}` }));
    card.dataset.key = keyOf(t);
    row.append(card);
  });
  refreshHighlights(row);
  return row;
}

function artistRow(artists, { wrap = false } = {}) {
  const row = el('div', { class: wrap ? 'cards wrap' : 'cards' });
  for (const a of artists) {
    row.append(el('div', {
      class: 'card artist-card', tabindex: '0', onclick: () => openArtist(a),
      onkeydown: (e) => { if (e.key === 'Enter') openArtist(a); },
    },
    el('div', { class: 'card-art' }, img(a.artwork, '')),
    el('div', { class: 'title', text: a.name }),
    el('div', { class: 'artist', text: 'Artis' })));
  }
  return row;
}

function sectionHead(title, more) {
  return el('div', { class: 'section-head' },
    el('h3', { text: title }),
    more ? el('button', { class: 'link-btn', onclick: more.onclick }, more.label) : null);
}

function refreshHighlights(root = document) {
  const favKeys = new Set(state.favorites.map(keyOf));
  const curKey = state.current ? keyOf(state.current) : null;
  for (const node of $$('[data-key]', root)) {
    node.querySelector('.fav')?.classList.toggle('on', favKeys.has(node.dataset.key));
    const current = node.closest('#queue-list')
      ? Number(node.dataset.i) === state.index
      : node.dataset.key === curKey;
    node.classList.toggle('current', current);
  }
}

function errorBox(err) {
  const box = el('div', { class: 'error-box', text: err.message || String(err) });
  if (err.needKey) box.append(el('button', { class: 'ghost', onclick: openSettings }, 'Buka Pengaturan'));
  return box;
}

const loading = (tall) => el('div', { class: tall ? 'skeleton tall' : 'skeleton' });

// Section yang diisi secara asinkron agar halaman langsung tampil.
function asyncSection(title, loader, render, { hideOnEmpty = false, hideOnError = false, more, tall = false } = {}) {
  const body = el('div', {}, loading(tall));
  const sec = el('section', {}, sectionHead(title, more), body);
  loader().then((data) => {
    if (hideOnEmpty && (!data || !data.length)) return sec.remove();
    body.replaceChildren(data?.length ? render(data) : el('p', { class: 'muted', text: 'Tidak ada hasil.' }));
  }).catch((err) => {
    if (hideOnError) return sec.remove();
    body.replaceChildren(errorBox(err));
  });
  return sec;
}

/* ---------- Halaman: Beranda, Hasil Pencarian, Artis ---------- */

function renderBrowse() {
  const box = $('#browse');
  $('#filter-tabs').hidden = !state.query || !!state.artist;
  for (const t of $$('#filter-tabs .tab')) t.classList.toggle('active', t.dataset.filter === state.filter);
  if (state.artist) box.replaceChildren(renderArtist(state.artist));
  else if (state.query) box.replaceChildren(...renderSearch(state.query));
  else box.replaceChildren(...renderHome());
}

function renderHome() {
  const out = [];
  const h = new Date().getHours();
  out.push(el('h2', { text: h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam' }));

  if (state.history.length) {
    out.push(sectionHead('Terakhir diputar'), cardRow(state.history.slice(0, 15)));
    out.push(asyncSection('Mungkin kamu suka', recommendations, (t) => cardRow(t), { hideOnEmpty: true, hideOnError: true, tall: true }));
  }
  out.push(asyncSection('Top lagu Indonesia', topSongs, (t) => cardRow(t), { tall: true }));
  out.push(asyncSection('Trending di Audius (lagu penuh gratis)', trendingAudius, (t) => cardRow(t), { tall: true }));
  if (state.keys.jamendo) out.push(asyncSection('Populer di Jamendo', () => searchJamendo(''), (t) => cardRow(t), { hideOnError: true, tall: true }));
  if (!state.keys.youtube) {
    out.push(el('div', { class: 'info-box', style: 'margin-top:24px' },
      'Tanpa API key YouTube, lagu katalog hanya diputar preview 30 detik.',
      el('button', { class: 'ghost', onclick: openSettings }, 'Isi API key')));
  }
  return out;
}

async function recommendations() {
  const played = new Set(state.history.map(keyOf));
  const artistIds = [...new Set(state.history.filter((t) => t.artistId).map((t) => t.artistId))].slice(0, 3);
  const lists = await Promise.all(artistIds.map((id) => artistSongs(id).catch(() => [])));
  const picks = lists.flatMap((l) => shuffled(l.filter((t) => !played.has(keyOf(t)))).slice(0, 6));
  return shuffled(picks).slice(0, 15);
}

function renderSearch(q) {
  const f = state.filter;
  const songs = searchCatalog(q);

  if (f === 'songs') return [asyncSection('Lagu', () => songs, (t) => trackList(t, 'results'))];
  if (f === 'artists') return [asyncSection('Artis', async () => artistsFrom(await songs), (a) => artistRow(a, { wrap: true }))];
  if (f === 'audius') return [asyncSection('Audius', () => searchAudius(q), (t) => trackList(t, 'results'))];
  if (f === 'jamendo') return [asyncSection('Jamendo', () => searchJamendo(q), (t) => trackList(t, 'results'))];
  if (f === 'youtube') {
    if (state.ytQuery !== q) {
      return [el('div', { class: 'info-box', style: 'margin-top:12px' },
        'Pencarian langsung di YouTube memakai kuota (100 unit).',
        el('button', { class: 'primary', onclick: () => { state.ytQuery = q; renderBrowse(); } }, `Cari "${q}" di YouTube`))];
    }
    return [asyncSection('YouTube', () => searchYouTube(q), (t) => trackList(t, 'results'))];
  }

  // Semua: hasil teratas + lagu + artis + sumber gratis
  const top = el('div', { class: 'top-grid' }, loading(), loading());
  songs.then((list) => {
    if (!list.length) {
      top.replaceChildren(el('p', { class: 'muted', text: `Tidak ada lagu untuk "${q}" di katalog. Coba tab Audius atau YouTube.` }));
      return;
    }
    const artists = artistsFrom(list);
    const ql = q.toLowerCase();
    const topArtist = artists.find((a) => a.name.toLowerCase() === ql);
    const topCard = topArtist
      ? el('div', { class: 'top-card', tabindex: '0', onclick: () => openArtist(topArtist) },
        img(topArtist.artwork, 'round'),
        el('div', { class: 'big', text: topArtist.name }),
        el('div', { class: 'kind' }, el('b', { text: 'Artis' })),
        el('button', {
          class: 'fab', 'aria-label': `Putar ${topArtist.name}`,
          onclick: (e) => { e.stopPropagation(); playArtist(topArtist); },
        }, '▶'))
      : el('div', { class: 'top-card', tabindex: '0', onclick: () => playList(list, 0) },
        img(list[0].artwork, ''),
        el('div', { class: 'big', text: list[0].title }),
        el('div', { class: 'kind' }, 'Lagu · ', el('b', { text: list[0].artist })),
        el('button', {
          class: 'fab', 'aria-label': `Putar ${list[0].title}`,
          onclick: (e) => { e.stopPropagation(); playList(list, 0); },
        }, '▶'));
    top.replaceChildren(
      el('div', {}, el('h3', { text: 'Hasil teratas' }), topCard),
      el('div', {}, sectionHead('Lagu', { label: 'Lihat semua', onclick: () => setFilter('songs') }),
        trackList(list.slice(0, 5), 'results', { numbered: false })));
  }).catch((err) => top.replaceChildren(errorBox(err)));

  return [
    top,
    asyncSection('Artis', async () => artistsFrom(await songs).slice(0, 10), (a) => artistRow(a), { hideOnEmpty: true, hideOnError: true }),
    asyncSection('Dari Audius (lagu penuh gratis)', async () => (await searchAudius(q)).slice(0, 5),
      (t) => trackList(t, 'results', { numbered: false }),
      { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('audius') } }),
    state.keys.jamendo
      ? asyncSection('Dari Jamendo', async () => (await searchJamendo(q)).slice(0, 5),
        (t) => trackList(t, 'results', { numbered: false }),
        { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('jamendo') } })
      : null,
    el('div', { class: 'info-box', style: 'margin-top:24px' }, 'Tidak menemukan yang dicari?',
      el('button', { class: 'ghost', onclick: () => { state.ytQuery = q; setFilter('youtube'); } }, 'Cari langsung di YouTube')),
  ].filter(Boolean);
}

function renderArtist(a) {
  const songs = artistSongs(a.id);
  const wrap = el('div', {});
  wrap.append(
    el('button', { class: 'link-btn', style: 'margin-top:8px', onclick: closeArtist }, '← Kembali'),
    el('div', { class: 'artist-head' }, img(a.artwork, ''), el('div', {}, el('div', { class: 'muted', text: 'Artis' }), el('h1', { text: a.name }))),
    el('div', { class: 'actions' },
      el('button', { class: 'primary', onclick: () => playArtist(a) }, '▶ Putar'),
      el('button', { class: 'ghost', onclick: () => playArtist(a, true) }, '🔀 Acak')),
    asyncSection('Lagu', () => songs, (t) => trackList(t, 'results')));
  return wrap;
}

async function playArtist(a, shuffle = false) {
  try {
    const songs = await artistSongs(a.id);
    if (!songs.length) return toast('Lagu artis ini tidak ditemukan.');
    playList(shuffle ? shuffled(songs) : songs, 0);
  } catch (err) {
    toast(err.message);
  }
}

function openArtist(a) {
  if (state.query) addRecent(state.query);
  state.artist = a;
  closeSuggest();
  showView('browse');
  renderBrowse();
  $('.content').scrollTop = 0;
}

function closeArtist() {
  state.artist = null;
  renderBrowse();
}

function setFilter(f) {
  state.filter = f;
  renderBrowse();
  $('.content').scrollTop = 0;
}

function renderFavorites() {
  $('#fav-list').replaceChildren(state.favorites.length
    ? trackList(state.favorites, 'favorites')
    : el('p', { class: 'muted', text: 'Belum ada favorit. Klik ♥ pada lagu.' }));
}

function renderQueue() {
  $('#queue-list').replaceChildren(state.queue.length
    ? trackList(state.queue, 'queue')
    : el('p', { class: 'muted', text: 'Antrian kosong.' }));
}

/* ---------- Kotak pencarian + saran (autocomplete) ---------- */

const input = () => $('#search-input');
let suggestItems = [];
let suggestActive = -1;
let suggestToken = 0;

function addRecent(q) {
  q = q.trim();
  if (!q || parseYouTubeId(q)) return;
  state.recent = [q, ...state.recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  store.set('recent', state.recent);
}

async function updateSuggest() {
  const q = input().value.trim();
  const token = ++suggestToken;
  let items = [];
  if (!q) {
    items = state.recent.map((r) => ({ type: 'recent', q: r }));
  } else if (parseYouTubeId(q)) {
    items = [{ type: 'ytlink', q }];
  } else {
    items = [{ type: 'search', q }];
    if (q.length >= 2) {
      const songs = await searchCatalog(q).catch(() => []);
      if (token !== suggestToken) return;
      const artists = artistsFrom(songs).slice(0, 3);
      items.push(...artists.map((a) => ({ type: 'artist', artist: a })));
      items.push(...songs.slice(0, 6).map((t, i) => ({ type: 'song', track: t, list: songs, i })));
    }
  }
  suggestItems = items;
  suggestActive = -1;
  renderSuggest();
}

function renderSuggest() {
  const box = $('#suggest');
  box.replaceChildren();
  if (!suggestItems.length || document.activeElement !== input()) {
    box.hidden = true;
    return;
  }
  let lastType = '';
  suggestItems.forEach((it, i) => {
    const label = { recent: 'Pencarian terakhir', artist: 'Artis', song: 'Lagu' }[it.type];
    if (label && label !== lastType) box.append(el('li', { class: 'suggest-label', role: 'presentation', text: label }));
    lastType = label || lastType;
    let content;
    if (it.type === 'recent') {
      content = [el('span', { class: 'sug-icon', text: '🕘' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: it.q })),
        el('button', {
          type: 'button', class: 'icon x', title: 'Hapus', 'aria-label': 'Hapus dari riwayat',
          onclick: (e) => {
            e.stopPropagation();
            state.recent = state.recent.filter((r) => r !== it.q);
            store.set('recent', state.recent);
            updateSuggest();
          },
        }, '✕')];
    } else if (it.type === 'search') {
      content = [el('span', { class: 'sug-icon', text: '🔍' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: it.q }))];
    } else if (it.type === 'ytlink') {
      content = [el('span', { class: 'sug-icon', text: '▶' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: 'Putar link YouTube ini' }))];
    } else if (it.type === 'artist') {
      content = [img(it.artist.artwork, 'art round'), el('div', { class: 'meta' },
        el('div', { class: 'title', text: it.artist.name }), el('div', { class: 'artist', text: 'Artis' }))];
    } else {
      content = [img(it.track.artwork), el('div', { class: 'meta' },
        el('div', { class: 'title', text: it.track.title }), el('div', { class: 'artist', text: `Lagu · ${it.track.artist}` }))];
    }
    box.append(el('li', {
      class: 'sug' + (i === suggestActive ? ' active' : ''), role: 'option', id: `sug-${i}`,
      'aria-selected': String(i === suggestActive),
      onclick: () => chooseSuggest(i),
    }, ...content));
  });
  box.hidden = false;
  input().setAttribute('aria-activedescendant', suggestActive >= 0 ? `sug-${suggestActive}` : '');
}

function closeSuggest() {
  suggestToken++;
  $('#suggest').hidden = true;
  suggestActive = -1;
}

function chooseSuggest(i) {
  const it = suggestItems[i];
  if (!it) return;
  const q = input().value.trim();
  closeSuggest();
  if (it.type === 'recent') {
    input().value = it.q;
    commitSearch(it.q);
  } else if (it.type === 'search' || it.type === 'ytlink') {
    commitSearch(it.q);
  } else if (it.type === 'artist') {
    addRecent(q);
    openArtist(it.artist);
  } else if (it.type === 'song') {
    addRecent(q);
    playList(it.list, it.i);
  }
  input().blur();
}

const liveSearch = debounce(() => {
  const q = input().value.trim();
  if (parseYouTubeId(q)) return;
  setQuery(q.length >= 2 ? q : '');
}, 350);

function setQuery(q) {
  if (q === state.query && !state.artist) return;
  state.query = q;
  state.artist = null;
  if (state.view !== 'browse') showView('browse');
  renderBrowse();
}

async function commitSearch(raw) {
  liveSearch.cancel();
  const q = raw.trim();
  const ytId = parseYouTubeId(q);
  if (ytId) {
    input().value = '';
    toast('Memuat link YouTube…');
    const track = await youtubeFromId(ytId);
    addToQueue(track, true);
    toast(`Memutar: ${track.title}`);
    return;
  }
  addRecent(q);
  if (state.filter === 'youtube') state.ytQuery = q;
  state.query = '';
  setQuery(q);
}

function setupSearch() {
  const inp = input();
  inp.addEventListener('input', () => { liveSearch(); updateSuggestDebounced(); });
  inp.addEventListener('focus', updateSuggest);
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) closeSuggest(); }, 150));
  inp.addEventListener('keydown', (e) => {
    const n = suggestItems.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      suggestActive = (suggestActive + 1) % n;
      renderSuggest();
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      suggestActive = (suggestActive - 1 + n) % n;
      renderSuggest();
    } else if (e.key === 'Escape') {
      e.preventDefault(); // Chrome menghapus isi input[type=search] saat Esc
      closeSuggest();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitSearch();
    }
  });
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitSearch();
  });
  // Cegah blur saat klik saran
  $('#suggest').addEventListener('pointerdown', (e) => e.preventDefault());
}

function submitSearch() {
  if (suggestActive >= 0) return chooseSuggest(suggestActive);
  closeSuggest();
  commitSearch(input().value);
  input().blur();
}

const updateSuggestDebounced = debounce(updateSuggest, 350);

/* ---------- Antrian, riwayat & favorit ---------- */

function saveQueue() {
  store.set('queue', state.queue);
  store.set('index', state.index);
}

function playList(tracks, i) {
  if (state.view === 'browse' && state.query) addRecent(state.query);
  state.queue = tracks.slice();
  playIndex(i);
}

function addToQueue(track, playNow = false) {
  state.queue.push(track);
  if (playNow || state.index < 0) {
    playIndex(state.queue.length - 1);
  } else {
    saveQueue();
    renderQueue();
    toast('Ditambahkan ke antrian');
  }
}

function removeFromQueue(i) {
  const wasCurrent = i === state.index;
  state.queue.splice(i, 1);
  if (i < state.index) state.index--;
  if (wasCurrent) {
    if (state.queue.length) return playIndex(Math.min(i, state.queue.length - 1));
    return clearQueue();
  }
  saveQueue();
  renderQueue();
}

function clearQueue() {
  playToken++;
  stopAll();
  state.queue = [];
  state.index = -1;
  state.current = null;
  state.playback = null;
  state.loaded = false;
  setPlaying(false);
  showYouTube(false);
  updateNowPlaying();
  saveQueue();
  renderQueue();
  refreshHighlights();
}

function addHistory(t) {
  state.history = [t, ...state.history.filter((h) => keyOf(h) !== keyOf(t))].slice(0, 30);
  store.set('history', state.history);
}

function toggleFav(track) {
  if (isFav(track)) {
    state.favorites = state.favorites.filter((f) => keyOf(f) !== keyOf(track));
    toast('Dihapus dari favorit');
  } else {
    state.favorites.unshift(track);
    toast('Ditambahkan ke favorit');
  }
  store.set('favorites', state.favorites);
  if (state.view === 'favorites') renderFavorites();
  refreshHighlights();
  updateNowPlaying();
}

/* ---------- Mesin pemutar (audio HTML5 + YouTube IFrame) ---------- */

const audio = new Audio();
audio.preload = 'metadata';
let ytPlayer = null;
let ytReady = false;
let pendingYT = null;
let playToken = 0;
let previewNoticeShown = false;

window.onYouTubeIframeAPIReady = () => {
  ytPlayer = new YT.Player('yt-player', {
    width: '100%',
    height: '100%',
    playerVars: { playsinline: 1, rel: 0 },
    events: {
      onReady: () => {
        ytReady = true;
        ytPlayer.setVolume(state.volume);
        if (pendingYT) {
          const { id, autoplay } = pendingYT;
          pendingYT = null;
          if (autoplay) ytPlayer.loadVideoById(id);
          else ytPlayer.cueVideoById(id);
        }
      },
      onStateChange: onYouTubeState,
      onError: onYouTubeError,
    },
  });
};

function loadYouTubeApi() {
  document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));
}

const isYouTube = () => state.playback?.kind === 'yt';

function onYouTubeState(e) {
  if (!isYouTube()) return;
  const S = YT.PlayerState;
  if (e.data === S.PLAYING) {
    setPlaying(true);
    const pb = state.playback;
    // Simpan video yang berhasil diputar di urutan pertama
    if (pb.i > 0 && state.current?.source === 'catalog') {
      ytMap[keyOf(state.current)] = [pb.ids[pb.i], ...pb.ids.filter((_, j) => j !== pb.i)];
      store.set('ytMap', ytMap);
    }
  } else if (e.data === S.PAUSED || e.data === S.CUED) {
    setPlaying(false);
  } else if (e.data === S.ENDED) {
    setPlaying(false);
    onEnded();
  }
}

function onYouTubeError(e) {
  const pb = state.playback;
  if (pb?.kind !== 'yt') return;
  // 101/150 = pemilik video melarang diputar di luar YouTube -> coba kandidat lain
  if (pb.i < pb.ids.length - 1) {
    pb.i++;
    ytPlayer.loadVideoById(pb.ids[pb.i]);
    return;
  }
  const t = state.current;
  if (t?.preview) {
    toast('Video tidak bisa diputar di sini, memutar preview 30 detik.');
    state.playback = { kind: 'audio', src: t.preview, preview: true };
    updateNowPlaying();
    startPlayback(true);
    return;
  }
  toast(`Video tidak bisa diputar di sini (kode ${e.data}). Lanjut…`);
  const token = playToken;
  setTimeout(() => token === playToken && next(true), 1200);
}

audio.addEventListener('play', () => setPlaying(true));
audio.addEventListener('pause', () => setPlaying(false));
audio.addEventListener('ended', onEnded);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  toast('Lagu gagal dimuat. Lanjut ke berikutnya…');
  const token = playToken;
  setTimeout(() => token === playToken && next(true), 1200);
});

function showYouTube(show) {
  $('#yt-wrap').classList.toggle('hidden', !show);
  document.body.classList.toggle('yt-on', show);
}

function stopAll() {
  if (audio.getAttribute('src')) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (ytReady) {
    try { ytPlayer.stopVideo(); } catch { /* player belum siap */ }
  }
}

async function resolvePlayback(t) {
  if (t.source === 'youtube') return { kind: 'yt', ids: [t.id], i: 0 };
  if (t.source !== 'catalog') return { kind: 'audio', src: t.src };
  if (state.keys.youtube) {
    try {
      const ids = await findOnYouTube(t);
      if (ids.length) return { kind: 'yt', ids, i: 0 };
    } catch (err) {
      toast(`${err.message} Memutar preview 30 detik.`);
    }
  } else if (!previewNoticeShown) {
    previewNoticeShown = true;
    toast('Tanpa API key YouTube, lagu hanya diputar preview 30 detik.');
  }
  if (t.preview) return { kind: 'audio', src: t.preview, preview: true };
  throw new Error('Lagu ini tidak tersedia untuk diputar.');
}

async function playIndex(i, autoplay = true) {
  const t = state.queue[i];
  if (!t) return;
  const token = ++playToken;
  state.index = i;
  state.current = t;
  state.loaded = true;
  state.playback = null;
  state.resolving = true;
  stopAll();
  setPlaying(false);
  saveQueue();
  addHistory(t);
  updateNowPlaying();
  renderQueue();
  refreshHighlights();
  updateMediaSession();

  let pb;
  try {
    pb = await resolvePlayback(t);
  } catch (err) {
    if (token !== playToken) return;
    state.resolving = false;
    toast(err.message);
    setTimeout(() => token === playToken && next(true), 1500);
    return;
  }
  if (token !== playToken) return;
  state.resolving = false;
  state.playback = pb;
  updateNowPlaying();
  startPlayback(autoplay);
}

function startPlayback(autoplay) {
  const pb = state.playback;
  if (pb.kind === 'yt') {
    showYouTube(true);
    const id = pb.ids[pb.i];
    if (!ytReady) pendingYT = { id, autoplay };
    else if (autoplay) ytPlayer.loadVideoById(id);
    else ytPlayer.cueVideoById(id);
  } else {
    showYouTube(false);
    audio.src = pb.src;
    if (autoplay) {
      audio.play().catch((err) => {
        if (err.name !== 'AbortError') toast(`Gagal memutar: ${err.message}`);
      });
    }
  }
}

function togglePlay() {
  if (state.resolving) return;
  if (!state.current) {
    if (state.queue.length) playIndex(Math.max(0, state.index));
    return;
  }
  if (!state.loaded || !state.playback) return playIndex(state.index);
  if (isYouTube()) {
    if (!ytReady) return;
    if (ytPlayer.getPlayerState() === YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
    else ytPlayer.playVideo();
  } else if (audio.paused) {
    audio.play().catch(() => {});
  } else {
    audio.pause();
  }
}

function next(auto = false) {
  const n = state.queue.length;
  if (!n) return;
  if (state.shuffle && n > 1) {
    let i;
    do { i = Math.floor(Math.random() * n); } while (i === state.index);
    return playIndex(i);
  }
  const i = state.index + 1;
  if (i < n) return playIndex(i);
  if (state.repeat === 'all') return playIndex(0);
  if (state.autoplay) return radio();
  if (!auto) return playIndex(0);
  setPlaying(false);
}

// Saat antrian habis: lanjutkan dengan lagu dari artis yang sama + lagu populer.
async function radio() {
  const seed = state.current;
  if (!seed) return;
  const token = playToken;
  try {
    let pool = [];
    if (seed.source === 'catalog' && seed.artistId) pool = await artistSongs(seed.artistId);
    else if (seed.source === 'catalog' || seed.source === 'youtube') pool = await searchCatalog(seed.artist || seed.title);
    else if (seed.source === 'audius') pool = await trendingAudius();
    else if (seed.source === 'jamendo') pool = await searchJamendo('');
    const top = await topSongs().catch(() => []);
    const have = new Set(state.queue.map(keyOf));
    const fresh = [
      ...shuffled(pool.filter((t) => !have.has(keyOf(t)))).slice(0, 6),
      ...shuffled(top.filter((t) => !have.has(keyOf(t)))).slice(0, 4),
    ];
    if (token !== playToken) return;
    if (!fresh.length) return setPlaying(false);
    state.queue.push(...shuffled(fresh));
    toast('Antrian habis — memutar lagu serupa');
    playIndex(state.index + 1);
  } catch {
    setPlaying(false);
  }
}

function prev() {
  if (!state.queue.length) return;
  if (getTime() > 3) return seek(0);
  const i = state.index - 1;
  playIndex(i < 0 ? (state.repeat === 'all' ? state.queue.length - 1 : 0) : i);
}

function onEnded() {
  if (state.repeat === 'one') {
    seek(0);
    if (isYouTube()) ytPlayer.playVideo();
    else audio.play().catch(() => {});
  } else {
    next(true);
  }
}

function getTime() {
  if (isYouTube()) return ytReady ? ytPlayer.getCurrentTime() || 0 : 0;
  return audio.currentTime || 0;
}

function getDuration() {
  if (isYouTube()) return ytReady ? ytPlayer.getDuration() || 0 : 0;
  if (Number.isFinite(audio.duration)) return audio.duration;
  return state.playback?.preview ? 30 : state.current?.duration || 0;
}

function seek(sec) {
  if (isYouTube()) {
    if (ytReady) ytPlayer.seekTo(sec, true);
  } else if (audio.getAttribute('src')) {
    audio.currentTime = sec;
  }
}

function setVolume(v) {
  state.volume = v;
  audio.volume = v / 100;
  if (ytReady) ytPlayer.setVolume(v);
  store.set('volume', v);
}

/* ---------- UI pemutar ---------- */

function setPlaying(playing) {
  const btn = $('#btn-play');
  btn.textContent = playing ? '⏸' : '▶';
  btn.setAttribute('aria-label', playing ? 'Jeda' : 'Putar');
  btn.title = playing ? 'Jeda' : 'Putar';
}

function updateNowPlaying() {
  const t = state.current;
  $('#np-art').src = t?.artwork || PLACEHOLDER_ART;
  $('#np-title').textContent = t ? t.title : 'Belum ada lagu';
  let sub = 'Ketik judul lagu untuk mulai';
  if (t) {
    const pb = state.playback;
    const via = state.resolving ? 'mencari…'
      : pb?.preview ? 'Preview 30 dtk'
        : pb?.kind === 'yt' ? 'via YouTube'
          : t.source === 'catalog' ? '' : SOURCE_LABEL[t.source];
    sub = via ? `${t.artist} · ${via}` : t.artist;
  }
  $('#np-artist').textContent = sub;
  $('#np-fav').classList.toggle('on', !!t && isFav(t));
  $('#np-fav').disabled = !t;
  document.title = t ? `${t.title} • ${APP_NAME}` : APP_NAME;
}

function updateModeButtons() {
  $('#btn-shuffle').classList.toggle('on', state.shuffle);
  const rep = $('#btn-repeat');
  rep.classList.toggle('on', state.repeat !== 'off');
  rep.textContent = state.repeat === 'one' ? '🔂' : '🔁';
  rep.title = { off: 'Ulangi: mati', all: 'Ulangi: semua', one: 'Ulangi: satu lagu' }[state.repeat];
}

function updateMediaSession() {
  if (!('mediaSession' in navigator) || !state.current) return;
  const t = state.current;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || SOURCE_LABEL[t.source],
    artwork: t.artwork ? [{ src: t.artwork, sizes: '600x600' }] : [],
  });
}

let seeking = false;
function tick() {
  const dur = getDuration();
  const cur = getTime();
  if (!seeking) $('#seek').value = dur ? Math.round((cur / dur) * 1000) : 0;
  $('#time-cur').textContent = fmt(seeking ? ($('#seek').value / 1000) * dur : cur);
  $('#time-dur').textContent = fmt(dur);
}

function showView(view) {
  state.view = view;
  for (const b of $$('.nav[data-view]')) b.classList.toggle('active', b.dataset.view === view);
  for (const v of $$('.view')) v.classList.toggle('active', v.id === `view-${view}`);
  if (view === 'favorites') renderFavorites();
  if (view === 'queue') renderQueue();
}

function openSettings() {
  $('#key-youtube').value = state.keys.youtube;
  $('#key-jamendo').value = state.keys.jamendo;
  $('#opt-autoplay').checked = state.autoplay;
  $('#settings').showModal();
}

/* ---------- Inisialisasi ---------- */

function init() {
  for (const b of $$('.nav[data-view]')) {
    b.addEventListener('click', () => {
      if (b.dataset.view === 'browse' && state.view === 'browse') {
        // Klik Beranda lagi = kembali ke beranda
        input().value = '';
        state.query = '';
        state.artist = null;
        renderBrowse();
      }
      showView(b.dataset.view);
    });
  }
  $('#btn-settings').addEventListener('click', openSettings);
  $('#settings').addEventListener('close', () => {
    if ($('#settings').returnValue !== 'save') return;
    state.keys.youtube = $('#key-youtube').value.trim();
    state.keys.jamendo = $('#key-jamendo').value.trim();
    state.autoplay = $('#opt-autoplay').checked;
    store.set('ytKey', state.keys.youtube);
    store.set('jamendoId', state.keys.jamendo);
    store.set('autoplay', state.autoplay);
    for (const k of [...cache.keys()]) if (k.startsWith('jamendo|') || k.startsWith('yt|')) cache.delete(k);
    toast('Pengaturan disimpan');
    renderBrowse();
  });

  setupSearch();
  for (const tab of $$('#filter-tabs .tab')) {
    tab.addEventListener('click', () => {
      if (tab.dataset.filter === 'youtube') state.ytQuery = state.query; // klik tab = aksi eksplisit
      setFilter(tab.dataset.filter);
    });
  }

  $('#btn-play').addEventListener('click', togglePlay);
  $('#btn-next').addEventListener('click', () => next(false));
  $('#btn-prev').addEventListener('click', prev);
  $('#btn-shuffle').addEventListener('click', () => {
    state.shuffle = !state.shuffle;
    store.set('shuffle', state.shuffle);
    updateModeButtons();
  });
  $('#btn-repeat').addEventListener('click', () => {
    state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
    store.set('repeat', state.repeat);
    updateModeButtons();
  });
  $('#np-fav').addEventListener('click', () => state.current && toggleFav(state.current));
  $('#np-art').addEventListener('error', useFallbackArt);
  $('#btn-clear-queue').addEventListener('click', clearQueue);

  const seekEl = $('#seek');
  seekEl.addEventListener('input', () => { seeking = true; tick(); });
  seekEl.addEventListener('change', () => {
    seek((seekEl.value / 1000) * getDuration());
    seeking = false;
  });

  const volEl = $('#volume');
  volEl.value = state.volume;
  volEl.addEventListener('input', () => setVolume(Number(volEl.value)));
  setVolume(state.volume);

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog')) return;
    if (e.key === '/') {
      e.preventDefault();
      input().focus();
    } else if (e.code === 'Space' && !e.target.closest('button, [tabindex]')) {
      e.preventDefault();
      togglePlay();
    }
  });

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('previoustrack', prev);
    navigator.mediaSession.setActionHandler('nexttrack', () => next(false));
  }

  // Pulihkan antrian terakhir (tanpa autoplay)
  if (state.queue[state.index]) state.current = state.queue[state.index];
  else state.index = -1;
  updateNowPlaying();
  updateModeButtons();
  renderQueue();
  renderBrowse();

  loadYouTubeApi();
  setInterval(tick, 250);
}

init();
