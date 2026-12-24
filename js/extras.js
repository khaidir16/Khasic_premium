'use strict';
/* Fitur tambahan: cari lewat lirik, cari dengan suara, Rilis Baru, Radio FM online, Mode Karaoke */

/* ---------- Cari lewat lirik (YouTube: video lirik mencantumkan lirik di judul/deskripsi) ---------- */

function guessSongFromVideoTitle(title) {
  let s = decodeHtml(title)
    .replace(/[|｜~].*$/, '')
    .replace(/[([【][^)\]】]*(lirik|lyric|lyrics|official|video|audio|karaoke|cover|version|versi|mv|hd|4k|live|terjemahan)[^)\]】]*[)\]】]/gi, '')
    .replace(/\b(lirik lagu|lirik|lyrics?|official (music )?video|video lirik|official audio)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = s.split(/\s[-–—]\s/);
  if (parts.length >= 2) s = `${parts[0]} ${parts.slice(1).join(' ')}`;
  return s.trim();
}

function lyricsSearch(phrase) {
  return cached(`lyr-search|${phrase.toLowerCase()}`, async () => {
    const items = await ytSearch(`${phrase} lirik`, 8);
    const votes = new Map();
    const guesses = [...new Set(items.map((it) => guessSongFromVideoTitle(it.snippet.title)).filter((g) => g.length > 2))].slice(0, 5);
    const lists = await Promise.all(guesses.map((g) => searchCatalog(g).catch(() => [])));
    lists.forEach((list, rank) => {
      list.slice(0, 2).forEach((t, j) => {
        const k = `${cleanTitle(t.title)}|${mainArtist(t.artist)}`.toLowerCase();
        const v = votes.get(k) || { track: t, score: 0 };
        v.score += (5 - rank) * (j === 0 ? 2 : 1);
        votes.set(k, v);
      });
    });
    return [...votes.values()].sort((a, b) => b.score - a.score).map((v) => v.track).slice(0, 10);
  }, 60 * 60e3);
}

const looksLikeLyric = (q) => q.trim().split(/\s+/).length >= 3;

/* ---------- Cari dengan suara (Web Speech API) ---------- */

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;

function voiceSearch() {
  if (!SpeechRec) return toast('Browser ini belum mendukung pencarian suara.');
  if (recognizer) { recognizer.stop(); return; }
  const btn = $('#mic-btn');
  const inp = $('#search-input');
  recognizer = new SpeechRec();
  recognizer.lang = 'id-ID';
  recognizer.interimResults = true;
  recognizer.maxAlternatives = 1;
  let finalText = '';
  recognizer.onstart = () => { btn.classList.add('listening'); inp.placeholder = 'Mendengarkan… ucapkan judul lagu atau artis'; };
  recognizer.onresult = (e) => {
    const r = [...e.results].map((x) => x[0].transcript).join('');
    inp.value = r;
    if (e.results[e.results.length - 1].isFinal) finalText = r;
  };
  recognizer.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Izinkan akses mikrofon untuk mencari dengan suara.');
    else if (e.error === 'no-speech') toast('Tidak terdengar suara, coba lagi.');
    else if (e.error !== 'aborted') toast(`Pencarian suara gagal (${e.error}).`);
  };
  recognizer.onend = () => {
    btn.classList.remove('listening');
    inp.placeholder = 'Apa yang ingin kamu dengarkan?';
    recognizer = null;
    const q = (finalText || inp.value).trim();
    if (q) commitSearch(q);
  };
  try {
    recognizer.start();
  } catch {
    recognizer = null;
  }
}

/* ---------- Rilis Baru dari artis yang diikuti / sering diputar ---------- */

function newReleases() {
  const artists = [...state.followed, ...topArtistsForUser(8)]
    .filter((a, i, arr) => a.id && arr.findIndex((b) => b.id === a.id) === i).slice(0, 10);
  if (!artists.length) return Promise.resolve([]);
  return cached(`releases|${artists.map((a) => a.id).join(',')}`, async () => {
    const lists = await Promise.all(artists.map((a) => itunes('lookup', { id: a.id, entity: 'album', limit: '6', sort: 'recent' })
      .then((d) => d.results.filter((r) => r.wrapperType === 'collection').map(fromItunesAlbum))
      .catch(() => [])));
    const since = Date.now() - 180 * 86400e3;
    const seen = new Set();
    return lists.flat()
      .filter((a) => Date.parse(a.date) >= since && Date.parse(a.date) <= Date.now() + 86400e3)
      .filter((a) => { const k = a.name.toLowerCase() + a.artist; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 20);
  }, 6 * 3600e3);
}

function releaseCards(albums) {
  return cardRow(albums.map((a) => card({
    art: img(a.artwork, ''),
    title: a.name,
    subtitle: `${a.artist} • ${relativeDate(a.date)}`,
    onclick: () => navigate(`/album/${a.id}`),
    onplay: ctxPlay(`album:${a.id}`, () => playAlbum(a.id)),
    ctx: `album:${a.id}`,
  })));
}

function relativeDate(iso) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400e3);
  if (days <= 0) return 'Hari ini';
  if (days === 1) return 'Kemarin';
  if (days < 7) return `${days} hari lalu`;
  if (days < 30) return `${Math.floor(days / 7)} minggu lalu`;
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ---------- Radio FM online (Radio Browser, gratis) ---------- */

const RADIO_HOSTS = ['https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];
const RADIO_CATS = [
  { id: 'id', name: 'Populer di Indonesia', params: { countrycode: 'ID' }, color: '#e8115b' },
  { id: 'pop', name: 'Pop', params: { tag: 'pop' }, color: '#148a08' },
  { id: 'dangdut', name: 'Dangdut & Koplo', params: { tagList: 'dangdut' }, color: '#bc5900' },
  { id: 'religi', name: 'Religi', params: { tag: 'islamic', countrycode: 'ID' }, color: '#27856a' },
  { id: 'kpop', name: 'K-Pop', params: { tag: 'k-pop' }, color: '#dc148c' },
  { id: 'jazz', name: 'Jazz', params: { tag: 'jazz' }, color: '#477d95' },
  { id: 'lofi', name: 'Lo-fi & Santai', params: { tag: 'lofi' }, color: '#7358ff' },
  { id: 'news', name: 'Berita', params: { tag: 'news', countrycode: 'ID' }, color: '#1e3264' },
  { id: 'world', name: 'Populer di dunia', params: {}, color: '#8d67ab' },
];

function fromStation(s) {
  return {
    source: 'radio',
    id: s.stationuuid,
    title: s.name.trim(),
    artist: [s.state || s.country, (s.tags || '').split(',').slice(0, 2).join(', ')].filter(Boolean).join(' • ') || 'Radio',
    artwork: s.favicon?.startsWith('https://') ? s.favicon : '',
    src: s.url_resolved,
    live: true,
    link: s.homepage || '',
  };
}

async function radioFetch(path, params) {
  const p = new URLSearchParams({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '60', ...params });
  let lastErr;
  for (const host of RADIO_HOSTS) {
    try {
      const res = await fetchT(`${host}/json/${path}?${p}`, 10000);
      if (!res.ok) throw new Error(`Radio error ${res.status}`);
      const list = await res.json();
      // Hanya stream HTTPS non-HLS agar bisa diputar langsung di browser/HP
      return list.filter((s) => s.url_resolved?.startsWith('https://') && !s.hls && /MP3|AAC|OGG/i.test(s.codec || 'MP3')).map(fromStation);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function radioStations(catId) {
  const cat = RADIO_CATS.find((c) => c.id === catId) || RADIO_CATS[0];
  return cached(`radio|${cat.id}`, () => radioFetch('stations/search', cat.params), 30 * 60e3);
}

function searchRadio(q) {
  return cached(`radio-q|${q.toLowerCase()}`, () => radioFetch('stations/search', { name: q }), 30 * 60e3);
}

function radioClicked(t) {
  // Etika API Radio Browser: laporkan klik agar peringkat stasiun akurat
  fetch(`${RADIO_HOSTS[0]}/json/url/${t.id}`).catch(() => {});
}

function radioCover(t) {
  const color = RADIO_CATS[[...t.title].reduce((s, c) => s + c.charCodeAt(0), 0) % RADIO_CATS.length].color;
  const wrap = el('div', { class: 'rcover', style: { '--rc': color } }, el('span', { text: t.title }));
  if (t.artwork) {
    const im = el('img', { src: t.artwork, alt: '', loading: 'lazy', onerror: (e) => e.currentTarget.remove() });
    wrap.append(im);
  }
  return wrap;
}

function radioCards(stations, ctx, { wrap = false } = {}) {
  return cardRow(stations.map((t, i) => card({
    art: radioCover(t), title: t.title, subtitle: t.artist,
    onclick: () => playContext(stations, i, ctx),
    onplay: (e) => { e.stopPropagation(); playContext(stations, i, ctx); },
    key: keyOf(t),
  })), wrap);
}

function pageRadio(page, catId = 'id') {
  page.classList.add('padded');
  const cat = RADIO_CATS.find((c) => c.id === catId) || RADIO_CATS[0];
  const ctx = { type: 'radio-cat', id: cat.id, name: `Radio • ${cat.name}`, route: `/radio/${cat.id}` };
  const results = el('div');
  const input = el('input', { type: 'search', class: 'finder-input', placeholder: 'Cari stasiun radio (mis. Prambors, Delta, Hard Rock)' });
  input.addEventListener('input', debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) return results.replaceChildren();
    results.replaceChildren(loading(true));
    try {
      const list = await searchRadio(q);
      results.replaceChildren(list.length ? radioCards(list, { ...ctx, name: `Radio "${q}"` }, { wrap: true }) : el('p', { class: 'muted', text: 'Stasiun tidak ditemukan.' }));
    } catch (err) {
      results.replaceChildren(errorBox(err));
    }
  }, 450));
  page.append(
    el('div', { class: 'radio-head' }, el('h1', { class: 'page-title' }, '📻', ' Radio'),
      el('span', { class: 'live-badge', text: 'LIVE' })),
    el('p', { class: 'muted', text: 'Siaran radio langsung dari Indonesia dan seluruh dunia. Gratis, tanpa batas.' }),
    input, results,
    el('div', { class: 'tabs radio-tabs' }, RADIO_CATS.map((c) => el('a', { class: `tab${c.id === cat.id ? ' active' : ''}`, href: `#/radio/${c.id}` }, c.name))),
    asyncSection(cat.name, () => radioStations(cat.id), (list) => radioCards(list, ctx, { wrap: true })),
    el('p', { class: 'muted small' }, 'Data stasiun dari ', el('a', { href: 'https://www.radio-browser.info', target: '_blank', rel: 'noopener', class: 'link' }, 'Radio Browser'), '. Iklan radio (jika ada) berasal dari stasiunnya.'));
}

/* ---------- Mode Karaoke ---------- */

let karaokeOpen = false;
const karaoke = { key: null, lines: [], active: -2, plain: '' };

async function openKaraoke() {
  const t = state.current;
  if (!t) return toast('Putar lagu dulu untuk karaoke.');
  if (t.source === 'radio') return toast('Karaoke tidak tersedia untuk radio.');
  karaokeOpen = true;
  bumpCounter('karaoke');
  const ov = $('#karaoke');
  ov.hidden = false;
  document.body.classList.add('karaoke-on');
  history.pushState({ overlay: 'karaoke' }, '', location.href);
  dominantColor(t.artwork).then((c) => ov.style.setProperty('--kc', c));
  $('#k-title').textContent = `${t.title} — ${t.artist}`;
  const stage = $('#k-stage');
  stage.replaceChildren(el('p', { class: 'k-line next', text: 'Memuat lirik…' }));
  karaoke.key = keyOf(t);
  karaoke.lines = [];
  karaoke.active = -2;
  // Layar penuh untuk seluruh halaman (bukan elemen karaoke) agar player YouTube tetap bisa tampil di atasnya
  try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* opsional */ }
  positionYouTube();
  let data = null;
  try { data = await fetchLyrics(t); } catch { /* tampilkan pesan di bawah */ }
  if (!karaokeOpen || karaoke.key !== keyOf(state.current || {})) return;
  if (data?.synced && !state.playback?.preview) {
    karaoke.lines = data.synced;
    syncKaraoke(getTime(), true);
  } else {
    stage.replaceChildren(el('div', { class: 'k-plain' },
      (data?.plain || (data?.synced || []).map((l) => l.text).join('\n') || 'Lirik tidak tersedia untuk lagu ini.').split('\n').map((l) => el('p', { text: l || ' ' }))));
  }
}

function closeKaraoke() {
  if (!karaokeOpen) return;
  if (history.state?.overlay === 'karaoke') history.back();
  else hideKaraoke();
}

function hideKaraoke() {
  karaokeOpen = false;
  $('#karaoke').hidden = true;
  document.body.classList.remove('karaoke-on');
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  positionYouTube();
}

window.addEventListener('popstate', () => {
  if (karaokeOpen && history.state?.overlay !== 'karaoke') hideKaraoke();
});

function syncKaraoke(time, force = false) {
  if (!karaokeOpen || !karaoke.lines.length) return;
  if (state.current && keyOf(state.current) !== karaoke.key) { openKaraoke(); return; }
  let idx = -1;
  for (let i = 0; i < karaoke.lines.length; i++) {
    if (karaoke.lines[i].t <= time + 0.2) idx = i; else break;
  }
  if (idx === karaoke.active && !force) return;
  karaoke.active = idx;
  const L = karaoke.lines;
  const line = (i, cls) => el('p', { class: `k-line ${cls}`, text: (L[i]?.text || '♪').trim() || '♪' });
  const nodes = [];
  if (idx - 1 >= 0) nodes.push(line(idx - 1, 'prev'));
  nodes.push(idx >= 0 ? line(idx, 'now') : el('p', { class: 'k-line now intro', text: '♪ ♪ ♪' }));
  for (let i = idx + 1; i <= idx + 2 && i < L.length; i++) nodes.push(line(i, 'next'));
  $('#k-stage').replaceChildren(...nodes);
}
