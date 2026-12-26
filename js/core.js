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
  featured: [],
  following: store.get('following', []),
  shareActivity: store.get('shareActivity', true),
  plays: store.get('plays', []),

  shuffle: store.get('shuffle', false),
  smartShuffle: store.get('smartShuffle', false), // Acak Pintar: acak + sisipkan lagu serupa
  smartKeys: new Set(store.get('smartKeys', [])), // lagu sisipan Acak Pintar di antrian
  fadeSec: [0, 3, 6, 10].includes(store.get('fadeSec', 0)) ? store.get('fadeSec', 0) : 0, // transisi halus antarlagu
  repeat: store.get('repeat', 'off'), // off | all | one
  volume: store.get('volume', 80),
  muted: false,
  autoplay: store.get('autoplay', true),
  backgroundAudio: store.get('backgroundAudio', true),
  keepScreenOn: store.get('keepScreenOn', true),
  videoSize: store.get('videoSize', 'small') === 'large' ? 'large' : 'small',
  theme: ['dark', 'light', 'auto'].includes(store.get('theme', 'dark')) ? store.get('theme', 'dark') : 'dark',
  accent: /^#[0-9a-f]{6}$/i.test(store.get('accent', '')) ? store.get('accent', '') : '', // '' = warna aplikasi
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
const SOURCE_LABEL = { catalog: 'Lagu', youtube: 'YouTube', audius: 'Audius', jamendo: 'Jamendo', radio: 'Radio' };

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
    else if (k === 'style' && typeof v === 'object') {
      // Variabel CSS (--nama) harus lewat setProperty; Object.assign mengabaikannya
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) node.style.setProperty(p, val);
        else node.style[p] = val;
      }
    }
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

// Sampul Apple (mzstatic) bisa diminta dalam ukuran & format apa pun. PNG 600×600 bisa >700 KB per gambar,
// jadi selalu minta JPG seukuran tampilannya (membuat halaman jauh lebih cepat selesai dimuat di HP).
function artUrl(url, size = 600) {
  if (typeof url !== 'string' || !url.includes('mzstatic.com/')) return url;
  return url.replace(/\/\d+x\d+bb(?:-\d+)?\.(?:png|jpe?g|webp)$/i, `/${size}x${size}bb.jpg`);
}

function img(src, cls = 'art', size = cls.split(' ').includes('art') ? 160 : 400) {
  return el('img', { class: cls, src: artUrl(src, size) || PLACEHOLDER_ART, alt: '', loading: 'lazy', decoding: 'async', onerror: useFallbackArt });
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
    im.src = artUrl(url, 100);
  });
  colorCache.set(url, p);
  return p;
}

/* ---------- Ikon SVG (menggantikan emoji agar tampilan seragam di semua perangkat) ---------- */

const F = (d) => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const ICONS = {
  home: '<path d="M3 10.2 12 3l9 7.2V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  library: '<path d="M5 4v16M10 4v16M14.5 4.6l5 15.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chart: '<path d="M5 20v-8M12 20V5M19 20v-5M3 20h18"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  prev: F('M6 4.5h2.2v15H6zM20 5.2v13.6a.8.8 0 0 1-1.2.7L9 12.7a.8.8 0 0 1 0-1.4l9.8-6.8a.8.8 0 0 1 1.2.7z'),
  play: F('M7.5 4.3v15.4a1 1 0 0 0 1.5.86l12.3-7.7a1 1 0 0 0 0-1.72L9 3.44a1 1 0 0 0-1.5.86z'),
  pause: F('M6 4h4.2v16H6zM13.8 4H18v16h-4.2z'),
  next: F('M15.8 4.5H18v15h-2.2zM4 5.2v13.6a.8.8 0 0 0 1.2.7l9.8-6.8a.8.8 0 0 0 0-1.4L5.2 4.5a.8.8 0 0 0-1.2.7z'),
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>',
  repeat1: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3M11 10l1.5-1v6"/>',
  mic: '<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V21"/>',
  queue: '<path d="M3 6h14M3 12h10M3 18h8"/>' + F('M16 13.5v7l5.5-3.5z'),
  moon: '<path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a6.6 6.6 0 0 0 10 10z"/>',
  vol: '<path d="M11 5 6.5 9H3v6h3.5l4.5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  'vol-low': '<path d="M11 5 6.5 9H3v6h3.5l4.5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M11 5 6.5 9H3v6h3.5l4.5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  shrink: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  more: F('M5 10.3a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zm7 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zm7 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4z'),
  heart: '<path class="heart-path" d="M12 20.3s-7.4-4.5-9.3-9.1C1.4 8 3.5 4.6 6.9 4.6c2 0 3.5 1 5.1 2.9 1.6-1.9 3.1-2.9 5.1-2.9 3.4 0 5.5 3.4 4.2 6.6-1.9 4.6-9.3 9.1-9.3 9.1z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'play-next': '<path d="M3 6h11M3 12h7M3 18h7"/>' + F('M14 11.5v9l7-4.5z'),
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
  minus: '<path d="M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grip: F('M9 4.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm-6 6a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm-6 6a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z'),
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.4 6.4L3 16M3 12a9 9 0 0 1 15.4-6.4L21 8M21 3v5h-5M3 21v-5h5"/>',
  stop: F('M6 6h12v12H6z'),
  note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
  megaphone: '<path d="M3 10v4h3l7 5V5L6 10z"/><path d="M17 9a4 4 0 0 1 0 6"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 6.3-6.3a4 4 0 0 1-5-5L13 5l-1.7-1.7z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'arrow-up': '<path d="m6 15 6-6 6 6"/>',
  'arrow-down': '<path d="m6 9 6 6 6-6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  monitor: '<rect x="2.5" y="4" width="19" height="12.5" rx="1.5"/><path d="M8 20.5h8M12 16.5v4"/>',
  devices: '<rect x="2" y="4" width="14" height="11" rx="1.5"/><path d="M6 19h6M9 15v4"/><rect x="17" y="8" width="5" height="12" rx="1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  karaoke: '<path d="m11 7 6 6M4 20l7.5-7.5"/><circle cx="15.5" cy="8.5" r="4.5"/><path d="M3 4l1 1M7 2v1.5M2 7h1.5"/>',
};

const GLYPH_ICONS = {
  '🏠': 'home', '🔍': 'search', '📚': 'library', '＋': 'plus', '📊': 'chart', '⚙': 'settings', '👤': 'user',
  '⬇': 'download', '🔀': 'shuffle', '⏮': 'prev', '▶': 'play', '⏸': 'pause', '⏭': 'next', '🔁': 'repeat',
  '🔂': 'repeat1', '🎤': 'mic', '☰': 'queue', '🌙': 'moon', '🔊': 'vol', '🔉': 'vol-low', '🔇': 'mute',
  '⤢': 'expand', '⌄': 'chevron-down', '‹': 'chevron-left', '›': 'chevron-right', '⋯': 'more', '♥': 'heart',
  '✕': 'x', '✓': 'check', '⤵': 'play-next', '📻': 'radio', '💿': 'disc', '↗': 'share', '🗑': 'trash', '✎': 'edit',
  '−': 'minus', '🕘': 'clock', '⠿': 'grip', '⎋': 'logout', '🔄': 'sync', '⏹': 'stop', '♪': 'note', '♫': 'note',
  '🛡': 'shield', '📣': 'megaphone', '🔧': 'wrench', '👁': 'eye', '⬆': 'arrow-up', '⬇︎': 'arrow-down', '🎙': 'karaoke', '🖼': 'image', '🖥': 'devices', '📱': 'devices', '👥': 'users', '🎧': 'users',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(name) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `ic ic-${name}`);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

function iconifyText(t) {
  const name = GLYPH_ICONS[t.nodeValue.trim()];
  const p = t.parentNode;
  if (!name || !p || p.closest?.('script, style, textarea, title, .no-ic')) return;
  t.replaceWith(icon(name));
}

// Ganti semua simbol emoji di dalam node dengan ikon SVG
function iconify(root) {
  if (root.nodeType === Node.TEXT_NODE) return iconifyText(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found = [];
  while (walker.nextNode()) if (GLYPH_ICONS[walker.currentNode.nodeValue.trim()]) found.push(walker.currentNode);
  found.forEach(iconifyText);
}

function watchIcons() {
  iconify(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') iconifyText(m.target);
      else m.addedNodes.forEach(iconify);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
