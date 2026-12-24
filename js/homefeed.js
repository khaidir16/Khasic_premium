'use strict';
/* Rekomendasi tambahan di Beranda. Seksi yang butuh internet dimuat saat hampir terlihat (lazy) dan memakai
   cache bersama (artistSongs, chart, Untuk Kamu) agar tidak menambah banyak permintaan ke iTunes. */

const playedKeys = () => new Set([...state.plays.map((p) => p.k), ...state.listenLog.map((e) => e.k), ...state.history.map(keyOf)]);

// Lagu artis yang belum pernah diputar, diacak per hari. Dipakai "Mungkin kamu suka" (4 pertama per artis)
// dan "Lagi dari <artis>" (sisanya), sehingga isi kedua seksi tidak sama.
async function freshArtistSongs(id) {
  const played = playedKeys();
  const list = await artistSongs(id).catch(() => []);
  return shuffled(list.filter((t) => !played.has(keyOf(t))), `${todayKey()}|${id}`);
}

// Hitungan putar per lagu: statistik perangkat ini atau riwayat tersinkron (≥30 dtk), ambil yang terbesar
function playCounts(since = 0) {
  const by = new Map();
  const bump = (src, key, t, at) => {
    const e = by.get(key) || { t, plays: 0, log: 0, last: 0 };
    e[src]++;
    e.last = Math.max(e.last, at);
    by.set(key, e);
  };
  for (const p of state.plays) if (p.at >= since) bump('plays', p.k, p, p.at);
  for (const e of state.listenLog) if (e.at >= since && (e.s || 0) >= 30) bump('log', e.k, e, e.at);
  return [...by.values()].map((e) => ({ t: slimEntry(e.t), n: Math.max(e.plays, e.log), last: e.last }));
}

// Lagu yang paling sering kamu putar 4 minggu terakhir (tanpa internet)
function heavyRotation() {
  return playCounts(Date.now() - 28 * 86400e3).filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 20).map((x) => x.t);
}

// Lagu yang dulu sering diputar tapi sudah lebih dari 2 minggu tidak didengar
function rediscoverTracks() {
  const since = Date.now() - 14 * 86400e3;
  const lastAny = new Map();
  for (const e of state.listenLog) lastAny.set(e.k, Math.max(lastAny.get(e.k) || 0, e.at));
  return playCounts().filter((e) => e.n >= 2 && Math.max(e.last, lastAny.get(keyOf(e.t)) || 0) < since)
    .sort((a, b) => b.n - a.n).slice(0, 20).map((e) => e.t);
}

function moreFromArtistSections() {
  const artists = topArtistsForUser(3).filter((a) => a.id);
  if (!artists.length) return null;
  return el('div', { class: 'home-group' }, artists.map((a) => asyncSection(`Lagi dari ${a.name}`, async () => {
    primeArtistSongs(topArtistsForUser(6).map((x) => x.id).filter(Boolean));
    return (await freshArtistSongs(a.id)).slice(4, 16);
  }, (t) => trackCards(t, CTX.section(`Lagi dari ${a.name}`)), {
    hideOnEmpty: true, hideOnError: true, tall: true, lazy: true, more: { label: 'Buka artis', onclick: () => navigate(`/artist/${a.id}`) },
  })));
}

function forYouGroupSection(title, group, n = 15) {
  if (!topArtistsForUser(1).some((a) => a.id)) return null;
  return asyncSection(title, async () => {
    const mix = await forYou();
    return (mix?.groups?.[group] || []).map((x) => x.t).slice(0, n);
  }, (t) => trackCards(t, CTX.section(title)), {
    hideOnEmpty: true, hideOnError: true, tall: true, lazy: true, more: { label: 'Lihat semua', onclick: () => navigate('/foryou') },
  });
}

const FIXED_GENRE_ROWS = new Set(['1259', '51']);

function favGenreSections() {
  if (!topArtistsForUser(1).some((a) => a.id)) return null;
  // Berisi placeholder agar terdeteksi saat hampir terlihat (wadah kosong disembunyikan CSS)
  const box = el('div', { class: 'home-group' }, loading(true));
  // Genre favorit baru diketahui setelah Untuk Kamu dibuat; seksinya disisipkan saat siap
  whenNearView(box, () => forYou()).then((mix) => {
    const genres = (mix?.genres || []).filter((g) => !FIXED_GENRE_ROWS.has(g.id)).slice(0, 2);
    box.replaceChildren(...genres.map((g) => {
      const genre = GENRES.find((x) => x.id === g.id);
      return asyncSection(`Populer di ${g.name} untukmu`, async () => {
        const played = playedKeys();
        return (await chart('id', g.id)).filter((t) => !played.has(keyOf(t))).slice(0, 20);
      }, (t) => trackCards(t, CTX.section(`Populer di ${g.name}`)), {
        hideOnEmpty: true, hideOnError: true, tall: true, lazy: true,
        more: genre ? { onclick: () => navigate(`/genre/${g.id}`) } : null,
      });
    }));
  }).catch(() => box.remove());
  return box;
}

function chartRowSection(title, cc, genre, route) {
  return asyncSection(title, async () => (await chart(cc, genre)).slice(0, 20), (t) => trackCards(t, CTX.section(title)), {
    hideOnError: true, hideOnEmpty: true, tall: true, lazy: true, more: route ? { onclick: () => navigate(route) } : null,
  });
}

// Pembuat seksi tambahan untuk pageHome (urutan & tampil/sembunyi diatur di Panel Admin → Beranda)
const EXTRA_HOME_BUILDERS = {
  heavy: () => {
    const t = heavyRotation();
    return t.length >= 3 ? section('Sering kamu putar', trackCards(t, CTX.section('Sering kamu putar'))) : null;
  },
  morefrom: () => moreFromArtistSections(),
  fynew: () => forYouGroupSection('Lagu baru untukmu', 'discover'),
  fycollab: () => forYouGroupSection('Kolaborasi artis favoritmu', 'collab'),
  rediscover: () => {
    const t = rediscoverTracks();
    return t.length >= 3 ? section('Kenangan: sudah lama tidak diputar', trackCards(t, CTX.section('Kenangan'))) : null;
  },
  favgenre: () => favGenreSections(),
  indopop: () => chartRowSection('Indo Pop terpopuler', 'id', '1259', '/genre/1259'),
  kpop: () => chartRowSection('K-Pop terpopuler', 'id', '51', '/genre/51'),
  global: () => chartRowSection('Hits dunia', 'us', '', '/chart/us'),
};
