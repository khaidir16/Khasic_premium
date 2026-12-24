'use strict';
/* Inti: utilitas, penyimpanan, state global */

const APP_NAME = 'MusikKu';
const COUNTRY = 'ID';
const DEFAULT_COLOR = 'rgb(83, 83, 83)';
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
  route: { path: '/', params: new URLSearchParams(), full: '/' },
  filter: 'all',
  ytQuery: '', // pencarian YouTube langsung hanya atas aksi eksplisit (hemat kuota)

  // Antrian: "konteks" (playlist/album/dll.) + antrian manual pengguna (diputar lebih dulu)
  queue: store.get('queue', []),
  index: store.get('index', -1),
  context: store.get('context', null),
  userQueue: store.get('userQueue', []),
  current: store.get('current', null),
  fromUserQueue: store.get('fromUserQueue', false),

  playback: null, // { kind: 'yt', ids, i } | { kind: 'audio', src, preview }
  loaded: false,
  resolving: false,
  isPlaying: false,

  liked: store.get('favorites', []),
  playlists: store.get('playlists', []),
  followed: store.get('followed', []),
  savedAlbums: store.get('savedAlbums', []),
  history: store.get('history', []),
  recent: store.get('recent', []),
  recentContexts: store.get('recentContexts', []),
  plays: store.get('plays', []),

  shuffle: store.get('shuffle', false),
  repeat: store.get('repeat', 'off'), // off | all | one
  volume: store.get('volume', 80),
  muted: false,
  autoplay: store.get('autoplay', true),
  sleep: null, // { at: timestamp } | { eot: true }
  keys: {
    youtube: store.get('ytKey', '') || window.MUSIKKU_CONFIG?.youtubeKey || '',
    jamendo: store.get('jamendoId', '') || window.MUSIKKU_CONFIG?.jamendoId || '',
  },
};

// Hasil pencocokan lagu katalog -> ID video YouTube, disimpan agar tidak memakai kuota lagi.
const ytMap = store.get('ytMap', {});

const bus = new EventTarget();
const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
const on = (name, fn) => bus.addEventListener(name, (e) => fn(e.detail));

/* ---------- Utilitas ---------- */

const keyOf = (t) => `${t.source}:${t.id}`;
const isLiked = (t) => state.liked.some((f) => keyOf(f) === keyOf(t));
const SOURCE_LABEL = { catalog: 'Lagu', youtube: 'YouTube', audius: 'Audius', jamendo: 'Jamendo' };

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

function fmtTotal(sec) {
  const s = Math.round(sec || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h} j ${m} mnt`;
  if (m) return `${m} mnt ${s % 60} dtk`;
  return `${s} dtk`;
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

function seededRandom(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) >>> 0);
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, seed) {
  const rnd = seed == null ? Math.random : seededRandom(seed);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const todayKey = () => new Date().toISOString().slice(0, 10);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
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
function cached(key, fn, ttl = 10 * 60e3) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fn().catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { t: Date.now(), p });
  return p;
}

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

// Warna dominan dari sampul (untuk latar dinamis ala Spotify)
const colorCache = new Map();
function dominantColor(url) {
  if (!url || url.startsWith('data:')) return Promise.resolve(DEFAULT_COLOR);
  if (colorCache.has(url)) return colorCache.get(url);
  const p = new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(im, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0; let g = 0; let b = 0; let w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i]; const G = d[i + 1]; const B = d[i + 2];
          const max = Math.max(R, G, B); const min = Math.min(R, G, B);
          const sat = max ? (max - min) / max : 0;
          const lum = (max + min) / 510;
          const weight = 0.05 + sat * sat * (lum > 0.12 && lum < 0.9 ? 1 : 0.2);
          r += R * weight; g += G * weight; b += B * weight; w += weight;
        }
        r /= w; g /= w; b /= w;
        const f = Math.min(1.2, 150 / Math.max(r, g, b, 1)); // cukup gelap untuk teks putih
        resolve(`rgb(${Math.round(Math.min(255, r * f))}, ${Math.round(Math.min(255, g * f))}, ${Math.round(Math.min(255, b * f))})`);
      } catch {
        resolve(DEFAULT_COLOR);
      }
    };
    im.onerror = () => resolve(DEFAULT_COLOR);
    im.src = url.replace(/\/\d+x\d+bb\./, '/100x100bb.');
  });
  colorCache.set(url, p);
  return p;
}
