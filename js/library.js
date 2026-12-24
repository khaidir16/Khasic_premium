'use strict';
/* Koleksi pengguna: Lagu yang Disukai, playlist, artis diikuti, album tersimpan, statistik */

function libraryChanged() {
  emit('library');
}

/* ---------- Lagu yang Disukai ---------- */

function toggleLike(track) {
  if (isLiked(track)) {
    state.liked = state.liked.filter((f) => keyOf(f) !== keyOf(track));
    toast('Dihapus dari Lagu yang Disukai');
  } else {
    state.liked.unshift({ ...track, addedAt: Date.now() });
    toast('Ditambahkan ke Lagu yang Disukai');
  }
  store.set('favorites', state.liked);
  libraryChanged();
}

/* ---------- Playlist ---------- */

const getPlaylist = (id) => state.playlists.find((p) => p.id === id);

function savePlaylists() {
  store.set('playlists', state.playlists);
  libraryChanged();
}

function createPlaylist({ name, tracks = [], open = true } = {}) {
  const n = state.playlists.length + 1;
  const p = {
    id: uid(),
    name: name || `Playlist Saya #${n}`,
    desc: '',
    tracks: tracks.map((t) => ({ ...t, addedAt: Date.now() })),
    created: Date.now(),
    updated: Date.now(),
  };
  state.playlists.unshift(p);
  savePlaylists();
  toast(`Playlist "${p.name}" dibuat`);
  if (open) navigate(`/playlist/${p.id}`);
  return p;
}

function readonlyGuard(p) {
  if (p?.role !== 'viewer') return false;
  toast('Playlist ini milik orang lain dan hanya bisa diputar.');
  return true;
}

function addToPlaylist(pid, tracks) {
  const p = getPlaylist(pid);
  if (!p || readonlyGuard(p)) return;
  const have = new Set(p.tracks.map(keyOf));
  const fresh = [].concat(tracks).filter((t) => !have.has(keyOf(t)));
  if (!fresh.length) return toast(`Sudah ada di "${p.name}"`);
  p.tracks.push(...fresh.map((t) => ({ ...t, addedAt: Date.now() })));
  p.updated = Date.now();
  savePlaylists();
  toast(fresh.length === 1 ? `Ditambahkan ke "${p.name}"` : `${fresh.length} lagu ditambahkan ke "${p.name}"`);
}

function removeFromPlaylist(pid, index) {
  const p = getPlaylist(pid);
  if (!p || readonlyGuard(p)) return;
  const [t] = p.tracks.splice(index, 1);
  p.updated = Date.now();
  savePlaylists();
  if (t) toast(`Dihapus dari "${p.name}"`);
}

function movePlaylistTrack(pid, from, to) {
  const p = getPlaylist(pid);
  if (!p || readonlyGuard(p)) return;
  const [t] = p.tracks.splice(from, 1);
  p.tracks.splice(to, 0, t);
  p.updated = Date.now();
  savePlaylists();
}

function updatePlaylist(pid, { name, desc }) {
  const p = getPlaylist(pid);
  if (!p || readonlyGuard(p) || p.role === 'collab') return;
  p.name = name?.trim() || p.name;
  p.desc = (desc || '').trim();
  p.updated = Date.now();
  savePlaylists();
}

function deletePlaylist(pid) {
  const p = getPlaylist(pid);
  if (!p) return;
  if (p.sharedId && p.role !== 'owner') return leaveShared(pid);
  if (!confirm(`Hapus playlist "${p.name}"? Tindakan ini tidak bisa dibatalkan.`)) return;
  if (p.sharedId && cloud.db) cloud.db.collection('shared').doc(p.sharedId).delete().catch(() => {});
  state.playlists = state.playlists.filter((x) => x.id !== pid);
  state.recentContexts = state.recentContexts.filter((c) => !(c.type === 'playlist' && c.id === pid));
  store.set('recentContexts', state.recentContexts);
  savePlaylists();
  toast('Playlist dihapus');
  if (state.route.path === `/playlist/${pid}`) navigate('/library', { replace: true });
}

function playlistArtworks(p) {
  return [...new Set(p.tracks.map((t) => t.artwork).filter(Boolean))].slice(0, 4);
}

/* ---------- Artis diikuti & album tersimpan ---------- */

const isFollowing = (id) => state.followed.some((a) => a.id === id);

function toggleFollow(artist) {
  if (isFollowing(artist.id)) {
    state.followed = state.followed.filter((a) => a.id !== artist.id);
    toast(`Berhenti mengikuti ${artist.name}`);
  } else {
    state.followed.unshift({ id: artist.id, name: artist.name, artwork: artist.artwork || '', addedAt: Date.now() });
    toast(`Mengikuti ${artist.name}`);
  }
  store.set('followed', state.followed);
  libraryChanged();
}

const isAlbumSaved = (id) => state.savedAlbums.some((a) => a.id === id);

function toggleSaveAlbum(album) {
  if (isAlbumSaved(album.id)) {
    state.savedAlbums = state.savedAlbums.filter((a) => a.id !== album.id);
    toast('Dihapus dari Koleksi Kamu');
  } else {
    const { id, name, artist, artistId, artwork, year, type } = album;
    state.savedAlbums.unshift({ id, name, artist, artistId, artwork, year, type, addedAt: Date.now() });
    toast('Disimpan ke Koleksi Kamu');
  }
  store.set('savedAlbums', state.savedAlbums);
  libraryChanged();
}

/* ---------- Konteks yang baru diputar (untuk akses cepat di Beranda) ---------- */

function pushRecentContext(ctx) {
  if (!ctx || !ctx.route || !['playlist', 'album', 'artist', 'liked', 'mix', 'genre', 'chart', 'featured', 'artistradio', 'foryou', 'releases', 'blend'].includes(ctx.type)) return;
  const k = `${ctx.type}:${ctx.id || ''}`;
  state.recentContexts = [
    { ...ctx, at: Date.now() },
    ...state.recentContexts.filter((c) => `${c.type}:${c.id || ''}` !== k),
  ].slice(0, 12);
  store.set('recentContexts', state.recentContexts);
}

/* ---------- Statistik pemutaran (ala Wrapped) ---------- */

// Lagu dihitung "diputar" setelah didengar 30 detik, seperti Spotify.
const listen = { key: null, sec: 0, entry: null, log: null, lastTick: 0 };
let playsDirty = false;

/* Riwayat putar: setiap lagu/video yang mulai diputar (berapa pun lamanya), disimpan di perangkat ini */
const HISTORY_MAX = 500;
const slimEntry = (t) => { const { addedAt, k, at, s, ...rest } = t; return rest; };
function loadListenLog() {
  const saved = store.get('listenLog', null);
  if (Array.isArray(saved)) return saved;
  // Pertama kali: isi dari data statistik yang sudah ada
  return state.plays.slice(-HISTORY_MAX).map((p) => ({ ...slimEntry(p), k: p.k || keyOf(p), at: p.at, s: p.s || 0 }));
}
state.listenLog = loadListenLog();

function logListenStart(t) {
  const k = keyOf(t);
  const last = state.listenLog[state.listenLog.length - 1];
  // Lagu yang sama dilanjutkan sebentar kemudian (mis. setelah halaman dimuat ulang) tidak dicatat dua kali
  if (last && last.k === k && Date.now() - last.at < 10 * 60e3 && (last.s || 0) < 30) {
    listen.log = last;
    return;
  }
  listen.log = { ...slimEntry(t), k, at: Date.now(), s: 0 };
  state.listenLog.push(listen.log);
  if (state.listenLog.length > HISTORY_MAX) state.listenLog.splice(0, state.listenLog.length - HISTORY_MAX);
  store.set('listenLog', state.listenLog);
  schedulePushHistory(); // lama didengar lagu sebelumnya ikut terkirim
}

function removeHistoryEntry(entry) {
  const i = state.listenLog.indexOf(entry);
  if (i < 0) return;
  state.listenLog.splice(i, 1);
  if (listen.log === entry) listen.log = null;
  store.set('listenLog', state.listenLog);
  markHistoryRemoved(entry);
  emit('history');
}

function clearListenHistory() {
  state.listenLog = [];
  listen.log = null;
  state.history = [];
  store.set('listenLog', []);
  store.set('history', []);
  markHistoryCleared();
  emit('history');
}

function startListen(t) {
  flushPlays();
  listen.key = keyOf(t);
  listen.sec = 0;
  listen.entry = null;
  listen.lastTick = performance.now();
  logListenStart(t);
}

function trackListening() {
  const now = performance.now();
  if (remoteActive()) { listen.lastTick = now; return; } // diputar di perangkat lain, dihitung di sana
  const dt = Math.min(1, (now - listen.lastTick) / 1000);
  listen.lastTick = now;
  if (!state.isPlaying || !state.current || keyOf(state.current) !== listen.key) return;
  listen.sec += dt;
  if (!listen.entry && listen.sec >= 30) {
    const { addedAt, ...t } = state.current;
    listen.entry = { ...t, k: keyOf(t), at: Date.now(), s: 30 };
    state.plays.push(listen.entry);
    recordPlay(t);
    scheduleBadgeCheck();
    publishTaste();
    if (state.plays.length > 2000) state.plays.splice(0, state.plays.length - 2000);
    playsDirty = true;
  }
  if (listen.entry) listen.entry.s = Math.round(listen.sec);
  if (listen.log) listen.log.s = Math.max(listen.log.s || 0, Math.round(listen.sec));
  playsDirty = true;
}

function flushPlays() {
  if (!playsDirty) return;
  store.set('plays', state.plays);
  store.set('listenLog', state.listenLog);
  playsDirty = false;
}

function statsFor(days) {
  const since = days ? Date.now() - days * 86400e3 : 0;
  const plays = state.plays.filter((p) => p.at >= since);
  const tracks = new Map();
  const artists = new Map();
  let sec = 0;
  for (const p of plays) {
    sec += p.s || 0;
    const t = tracks.get(p.k) || { track: p, count: 0, sec: 0 };
    t.count++;
    t.sec += p.s || 0;
    tracks.set(p.k, t);
    const ak = p.artistId || p.artist;
    const a = artists.get(ak) || { id: p.artistId, name: p.artist, artwork: p.artwork, count: 0, sec: 0 };
    a.count++;
    a.sec += p.s || 0;
    artists.set(ak, a);
  }
  const byCount = (a, b) => b.count - a.count || b.sec - a.sec;
  return {
    plays: plays.length,
    sec,
    topTracks: [...tracks.values()].sort(byCount),
    topArtists: [...artists.values()].sort(byCount),
  };
}

// Artis teratas (dari statistik, atau riwayat bila belum ada)
// Artis favorit untuk rekomendasi: gabungan statistik (per perangkat), riwayat putar (tersinkron), lagu yang
// disukai, artis yang diikuti, dan lagu terakhir. Jadi rekomendasi tetap ada di perangkat baru/setelah riwayat dihapus.
function topArtistsForUser(n = 6) {
  const score = new Map();
  const recent = Date.now() - 90 * 86400e3;
  const add = (id, name, artwork, w) => {
    if (!id) return;
    const k = String(id);
    const e = score.get(k) || { id: k, name: '', artwork: '', count: 0, w: 0 };
    e.w += w;
    e.count++;
    // Nama terpendek biasanya nama artis tunggal (bukan "A, B & C")
    if (name && (!e.name || name.length < e.name.length)) e.name = name;
    if (!e.artwork && artwork) e.artwork = artwork;
    score.set(k, e);
  };
  for (const p of state.plays) add(p.artistId, p.artist, p.artwork, p.at >= recent ? 1 : 0.5);
  for (const e of state.listenLog) add(e.artistId, e.artist, e.artwork, (e.s || 0) >= 30 ? 0.6 : 0.3);
  for (const t of state.liked) add(t.artistId, t.artist, t.artwork, 2);
  for (const a of state.followed) add(a.id, a.name, a.artwork, 5);
  for (const t of state.history) add(t.artistId, t.artist, t.artwork, 0.3);
  return [...score.values()].sort((a, b) => b.w - a.w).slice(0, n);
}
