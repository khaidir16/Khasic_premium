'use strict';

const APP_NAME = 'MusikKu';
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
    localStorage.setItem('mk_' + key, JSON.stringify(value));
  },
};

const state = {
  view: 'browse',
  source: 'all',
  lastQuery: '',
  queue: store.get('queue', []),
  index: store.get('index', -1),
  current: null,
  loaded: false,
  favorites: store.get('favorites', []),
  shuffle: store.get('shuffle', false),
  repeat: store.get('repeat', 'off'), // off | all | one
  volume: store.get('volume', 80),
  keys: {
    youtube: store.get('ytKey', ''),
    jamendo: store.get('jamendoId', ''),
  },
};

/* ---------- Utilitas ---------- */

const keyOf = (t) => `${t.source}:${t.id}`;
const isFav = (t) => state.favorites.some((f) => keyOf(f) === keyOf(t));

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function decodeHtml(s) {
  return new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent;
}

function isoDuration(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

function useFallbackArt(e) {
  if (e.currentTarget.src !== PLACEHOLDER_ART) e.currentTarget.src = PLACEHOLDER_ART;
}

class NeedKeyError extends Error {
  constructor(source) {
    super(`API key ${SOURCES[source].label} belum diisi.`);
    this.needKey = true;
  }
}

/* ---------- Sumber musik ---------- */

async function searchAudius(q) {
  const base = 'https://api.audius.co/v1/tracks';
  const params = new URLSearchParams({ app_name: APP_NAME, limit: '20' });
  let url;
  if (q) {
    params.set('query', q);
    url = `${base}/search?${params}`;
  } else {
    url = `${base}/trending?${params}`;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Audius error ${res.status}`);
  const { data = [] } = await res.json();
  return data
    .filter((t) => t.is_streamable !== false && !t.is_stream_gated)
    .map((t) => ({
      source: 'audius',
      id: t.id,
      title: t.title,
      artist: t.user?.name || '',
      artwork: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
      duration: t.duration || 0,
      src: `${base}/${t.id}/stream?app_name=${APP_NAME}`,
      link: t.permalink ? `https://audius.co${t.permalink}` : '',
    }));
}

async function searchJamendo(q) {
  if (!state.keys.jamendo) throw new NeedKeyError('jamendo');
  const params = new URLSearchParams({
    client_id: state.keys.jamendo,
    format: 'json',
    limit: '20',
    audioformat: 'mp32',
    imagesize: '300',
  });
  if (q) params.set('search', q);
  else params.set('order', 'popularity_week');
  const res = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params}`);
  const data = await res.json();
  if (!res.ok || data.headers?.status !== 'success') {
    throw new Error(data.headers?.error_message || `Jamendo error ${res.status}`);
  }
  return data.results
    .filter((t) => t.audio)
    .map((t) => ({
      source: 'jamendo',
      id: String(t.id),
      title: t.name,
      artist: t.artist_name,
      artwork: t.image || t.album_image || '',
      duration: t.duration || 0,
      src: t.audio,
      link: t.shareurl || '',
    }));
}

async function searchYouTube(q) {
  const key = state.keys.youtube;
  if (!key) throw new NeedKeyError('youtube');
  let url;
  if (q) {
    // search.list = 100 unit kuota per panggilan
    const p = new URLSearchParams({
      part: 'snippet', type: 'video', videoEmbeddable: 'true', videoCategoryId: '10',
      maxResults: '20', q, key,
    });
    url = `https://www.googleapis.com/youtube/v3/search?${p}`;
  } else {
    // videos.list chart = 1 unit kuota, dipakai untuk halaman awal
    const p = new URLSearchParams({
      part: 'snippet,contentDetails', chart: 'mostPopular', videoCategoryId: '10',
      regionCode: 'ID', maxResults: '20', key,
    });
    url = `https://www.googleapis.com/youtube/v3/videos?${p}`;
  }
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `YouTube error ${res.status}`);
  return (data.items || [])
    .map((it) => {
      const id = typeof it.id === 'string' ? it.id : it.id?.videoId;
      const sn = it.snippet || {};
      const th = sn.thumbnails || {};
      return {
        source: 'youtube',
        id,
        title: decodeHtml(sn.title),
        artist: decodeHtml(sn.channelTitle),
        artwork: (th.high || th.medium || th.default || {}).url || '',
        duration: it.contentDetails ? isoDuration(it.contentDetails.duration) : 0,
        link: `https://www.youtube.com/watch?v=${id}`,
      };
    })
    .filter((t) => t.id);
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
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`);
    if (res.ok) {
      const d = await res.json();
      track.title = d.title || track.title;
      track.artist = d.author_name || '';
    }
  } catch { /* judul default sudah cukup */ }
  return track;
}

const SOURCES = {
  youtube: { label: 'YouTube', search: searchYouTube },
  audius: { label: 'Audius', search: searchAudius },
  jamendo: { label: 'Jamendo', search: searchJamendo },
};

/* ---------- Render daftar lagu ---------- */

function trackList(tracks, mode) {
  const ul = el('ul', { class: 'tracks' });
  tracks.forEach((t, i) => {
    const favBtn = el('button', {
      class: 'icon fav' + (isFav(t) ? ' on' : ''), title: 'Favorit', 'aria-label': 'Favorit',
      onclick: (e) => { e.stopPropagation(); toggleFav(t); },
    }, '♥');
    const actionBtn = mode === 'queue'
      ? el('button', {
        class: 'icon', title: 'Hapus dari antrian', 'aria-label': 'Hapus dari antrian',
        onclick: (e) => { e.stopPropagation(); removeFromQueue(i); },
      }, '✕')
      : el('button', {
        class: 'icon', title: 'Tambah ke antrian', 'aria-label': 'Tambah ke antrian',
        onclick: (e) => { e.stopPropagation(); addToQueue(t); },
      }, '+');
    const li = el('li', {
      class: 'track', tabindex: '0',
      onclick: () => (mode === 'queue' ? playIndex(i) : playList(tracks, i)),
      onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); },
    },
    el('span', { class: 'num', text: String(i + 1) }),
    el('img', {
      class: 'art', src: t.artwork || PLACEHOLDER_ART, alt: '', loading: 'lazy', onerror: useFallbackArt,
    }),
    el('div', { class: 'meta' },
      el('div', { class: 'title', text: t.title }),
      el('div', { class: 'artist', text: t.artist })),
    el('span', { class: `badge ${t.source}`, text: SOURCES[t.source].label }),
    el('span', { class: 'dur', text: t.duration ? fmt(t.duration) : '' }),
    favBtn,
    actionBtn);
    li.dataset.key = keyOf(t);
    li.dataset.i = String(i);
    ul.append(li);
  });
  refreshHighlights(ul);
  return ul;
}

function refreshHighlights(root = document) {
  for (const li of $$('li.track', root)) {
    li.querySelector('.fav').classList.toggle('on', state.favorites.some((f) => keyOf(f) === li.dataset.key));
    const inQueue = !!li.closest('#queue-list');
    const current = inQueue
      ? Number(li.dataset.i) === state.index
      : !!state.current && keyOf(state.current) === li.dataset.key;
    li.classList.toggle('current', current);
  }
}

function errorBox(err) {
  const box = el('div', { class: 'error-box', text: err.message || String(err) });
  if (err.needKey) {
    box.append(el('button', { class: 'ghost', onclick: openSettings }, 'Buka Pengaturan'));
  }
  return box;
}

let searchToken = 0;
async function doSearch(q) {
  q = q.trim();
  const ytId = parseYouTubeId(q);
  if (ytId) {
    const track = await youtubeFromId(ytId);
    addToQueue(track, true);
    toast(`Memutar: ${track.title}`);
    $('#search-input').value = '';
    return;
  }

  state.lastQuery = q;
  const token = ++searchToken;
  const results = $('#results');
  results.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));

  const sources = state.source === 'all' ? Object.keys(SOURCES) : [state.source];
  const settled = await Promise.allSettled(sources.map((s) => SOURCES[s].search(q)));
  if (token !== searchToken) return; // ada pencarian yang lebih baru

  results.replaceChildren();
  sources.forEach((s, i) => {
    const r = settled[i];
    const section = el('section', {},
      el('h3', { text: `${q ? 'Hasil dari' : 'Populer di'} ${SOURCES[s].label}` }));
    if (r.status === 'rejected') section.append(errorBox(r.reason));
    else if (!r.value.length) section.append(el('p', { class: 'muted', text: 'Tidak ada hasil.' }));
    else section.append(trackList(r.value, 'results'));
    results.append(section);
  });
}

function renderFavorites() {
  const box = $('#fav-list');
  box.replaceChildren(state.favorites.length
    ? trackList(state.favorites, 'favorites')
    : el('p', { class: 'muted', text: 'Belum ada favorit. Klik ♥ pada lagu.' }));
}

function renderQueue() {
  const box = $('#queue-list');
  box.replaceChildren(state.queue.length
    ? trackList(state.queue, 'queue')
    : el('p', { class: 'muted', text: 'Antrian kosong.' }));
}

/* ---------- Antrian & favorit ---------- */

function saveQueue() {
  store.set('queue', state.queue);
  store.set('index', state.index);
}

function playList(tracks, i) {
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
    stopAll();
    state.index = -1;
    state.current = null;
    state.loaded = false;
    setPlaying(false);
    updateNowPlaying();
  }
  saveQueue();
  renderQueue();
}

function clearQueue() {
  stopAll();
  state.queue = [];
  state.index = -1;
  state.current = null;
  state.loaded = false;
  setPlaying(false);
  showYouTube(false);
  updateNowPlaying();
  saveQueue();
  renderQueue();
  refreshHighlights();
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
          autoplay ? ytPlayer.loadVideoById(id) : ytPlayer.cueVideoById(id);
        }
      },
      onStateChange: onYouTubeState,
      onError: (e) => {
        // 101/150 = pemilik video melarang embed
        toast(`Video tidak bisa diputar di sini (kode ${e.data}). Lanjut ke berikutnya…`);
        setTimeout(() => next(true), 1200);
      },
    },
  });
};

function loadYouTubeApi() {
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.append(s);
}

function onYouTubeState(e) {
  if (state.current?.source !== 'youtube') return;
  const S = YT.PlayerState;
  if (e.data === S.PLAYING) setPlaying(true);
  else if (e.data === S.PAUSED || e.data === S.CUED) setPlaying(false);
  else if (e.data === S.ENDED) { setPlaying(false); onEnded(); }
}

audio.addEventListener('play', () => setPlaying(true));
audio.addEventListener('pause', () => setPlaying(false));
audio.addEventListener('ended', onEnded);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  toast('Lagu gagal dimuat. Lanjut ke berikutnya…');
  setTimeout(() => next(true), 1200);
});

const isYouTube = () => state.current?.source === 'youtube';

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

function playIndex(i, autoplay = true) {
  const t = state.queue[i];
  if (!t) return;
  state.index = i;
  state.current = t;
  state.loaded = true;
  stopAll();

  if (t.source === 'youtube') {
    showYouTube(true);
    if (ytReady) autoplay ? ytPlayer.loadVideoById(t.id) : ytPlayer.cueVideoById(t.id);
    else pendingYT = { id: t.id, autoplay };
  } else {
    showYouTube(false);
    audio.src = t.src;
    if (autoplay) {
      audio.play().catch((err) => {
        if (err.name !== 'AbortError') toast(`Gagal memutar: ${err.message}`);
      });
    }
  }

  saveQueue();
  updateNowPlaying();
  renderQueue();
  refreshHighlights();
  updateMediaSession();
}

function togglePlay() {
  if (!state.current) {
    if (state.queue.length) playIndex(Math.max(0, state.index));
    return;
  }
  if (!state.loaded) return playIndex(state.index);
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
  let i;
  if (state.shuffle && n > 1) {
    do { i = Math.floor(Math.random() * n); } while (i === state.index);
  } else {
    i = state.index + 1;
    if (i >= n) {
      if (auto && state.repeat !== 'all') { setPlaying(false); return; }
      i = 0;
    }
  }
  playIndex(i);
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
  return Number.isFinite(audio.duration) ? audio.duration : state.current?.duration || 0;
}

function seek(sec) {
  if (isYouTube()) { if (ytReady) ytPlayer.seekTo(sec, true); }
  else if (audio.getAttribute('src')) audio.currentTime = sec;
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
  $('#np-artist').textContent = t ? `${t.artist} · ${SOURCES[t.source].label}` : 'Pilih lagu untuk diputar';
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
    album: SOURCES[t.source].label,
    artwork: t.artwork ? [{ src: t.artwork, sizes: '480x480' }] : [],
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
  $('#settings').showModal();
}

/* ---------- Inisialisasi ---------- */

function init() {
  for (const b of $$('.nav[data-view]')) b.addEventListener('click', () => showView(b.dataset.view));
  $('#btn-settings').addEventListener('click', openSettings);
  $('#settings').addEventListener('close', () => {
    if ($('#settings').returnValue !== 'save') return;
    state.keys.youtube = $('#key-youtube').value.trim();
    state.keys.jamendo = $('#key-jamendo').value.trim();
    store.set('ytKey', state.keys.youtube);
    store.set('jamendoId', state.keys.jamendo);
    toast('Pengaturan disimpan');
    doSearch(state.lastQuery);
  });

  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    showView('browse');
    doSearch($('#search-input').value);
  });

  for (const tab of $$('#source-tabs .tab')) {
    tab.addEventListener('click', () => {
      state.source = tab.dataset.source;
      for (const t of $$('#source-tabs .tab')) t.classList.toggle('active', t === tab);
      doSearch(state.lastQuery);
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
  $('#btn-clear-queue').addEventListener('click', clearQueue);
  $('#np-art').addEventListener('error', useFallbackArt);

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
    if (e.code !== 'Space' || e.target.closest('input, textarea, button, dialog, [tabindex]')) return;
    e.preventDefault();
    togglePlay();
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

  loadYouTubeApi();
  setInterval(tick, 250);
  doSearch('');
}

init();
