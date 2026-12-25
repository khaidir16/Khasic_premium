'use strict';
/* "Untuk Kamu" (mix mingguan berisi lagu & artis baru sesuai selera) dan "Radar Rilis" (rilis artis yang diikuti) */

const FY_SIZE = 30;
const GENRE_FALLBACK_NAMES = { 1259: 'Indo Pop', 100020: 'Indie Pop', 14: 'Pop' };

// Senin minggu ini (tanggal lokal): mix tetap sama sepanjang minggu, diperbarui setiap Senin
function weekStart(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const lc = (s) => (s || '').toLowerCase().trim();
const splitArtists = (s) => (s || '').split(/,|&| feat\.? | ft\.? | x | with /i).map((x) => x.trim()).filter(Boolean);

function knownTaste() {
  const keys = new Set([...state.plays.map((p) => p.k), ...state.history.map(keyOf), ...state.liked.map(keyOf)]);
  const artists = new Set();
  for (const t of [...state.plays, ...state.history, ...state.liked, ...state.followed]) {
    for (const a of splitArtists(t.artist || t.name)) artists.add(lc(a));
  }
  return { keys, artists };
}

// Satu permintaan lookup untuk banyak artis sekaligus (hemat batas iTunes ±20/menit)
async function lookupMany(ids, params) {
  const out = [];
  for (let i = 0; i < ids.length; i += 10) {
    const d = await itunes('lookup', { id: ids.slice(i, i + 10).join(','), ...params });
    out.push(...d.results);
  }
  return out;
}

async function buildForYou() {
  const top = topArtistsForUser(8).filter((a) => a.id);
  if (!top.length) return null;
  const topIds = top.slice(0, 6).map((a) => String(a.id));
  const taste = knownTaste();
  const seed = weekStart();

  // 1) Genre & kolaborator dari album terbaru artis favorit
  const rows = await lookupMany(topIds, { entity: 'album', limit: '10', sort: 'recent' });
  const genres = new Map();
  const addGenre = (id, name, w) => { if (!id) return; const g = genres.get(id) || { id, name, w: 0 }; g.w += w; genres.set(id, g); };
  const collabIds = new Map();
  let cur = null; // hasil lookup tersusun per artis: entri artis lalu album-albumnya
  for (const r of rows) {
    if (r.wrapperType === 'artist') {
      cur = r;
      addGenre(String(r.primaryGenreId || ''), r.primaryGenreName, 2);
      continue;
    }
    if (r.wrapperType !== 'collection') continue;
    if (/indo pop/i.test(r.primaryGenreName || '')) addGenre('1259', 'Indo Pop', 1);
    // Album milik artis lain = kolaborasi (mis. "Lafa Pratomo, Hindia & Banda Neira")
    const id = String(r.artistId || '');
    if (id && !topIds.includes(id) && !collabIds.has(id) && !splitArtists(r.artistName).every((a) => taste.artists.has(lc(a)))) {
      collabIds.set(id, { name: r.artistName, via: cur?.artistName || top[0].name });
    }
  }
  // Utamakan genre spesifik (mis. Indo Pop, Indie Pop) dibanding genre umum yang didominasi hits global
  const GENERIC = new Set(['14', '15', '18', '21', '7', '17']);
  const ranked = [...genres.values()].sort((a, b) => b.w - a.w);
  const specific = ranked.filter((g) => !GENERIC.has(g.id));
  const pickGenres = (specific.length >= 2 ? specific : [...specific, ...ranked.filter((g) => GENERIC.has(g.id))]).slice(0, 2);
  if (!pickGenres.length) pickGenres.push({ id: '1259', name: 'Indo Pop', w: 0 });

  // 2) Artis baru: lagu populer di genre favoritmu dari artis yang belum pernah kamu dengar
  const charts = await Promise.all(pickGenres.map((g) => chart('id', g.id).then((l) => l.map((t) => ({ t, why: `Populer di ${g.name || GENRE_FALLBACK_NAMES[g.id] || 'genre favoritmu'}` }))).catch(() => [])));
  const discover = shuffled(charts.flat(), `${seed}d`)
    .filter(({ t }) => !taste.keys.has(keyOf(t)) && !splitArtists(t.artist).some((a) => taste.artists.has(lc(a))));

  // 3) Kolaborasi: lagu dari artis yang pernah berkolaborasi dengan artis favoritmu
  const collabList = [...collabIds.entries()].slice(0, 6);
  const collabRows = collabList.length ? await lookupMany(collabList.map(([id]) => id), { entity: 'song', limit: '12' }).catch(() => []) : [];
  const collab = shuffled(collabRows.filter((r) => r.wrapperType === 'track' && r.kind === 'song').map(fromItunes), `${seed}c`)
    .filter((t) => !taste.keys.has(keyOf(t)))
    .map((t) => ({ t, why: `Pernah berkolaborasi dengan ${collabIds.get(String(t.artistId))?.via || top[0].name}` }));

  // 4) Lagu yang belum pernah kamu dengar dari artis favoritmu
  primeArtistSongs(topIds);
  const deepLists = await Promise.all(topIds.slice(0, 4).map((id) => artistSongs(id).catch(() => [])));
  const deep = shuffled(dedupe(deepLists.flat()), `${seed}k`)
    .filter((t) => !taste.keys.has(keyOf(t)))
    .map((t) => ({ t, why: `Karena kamu suka ${t.artist}` }));

  // Gabungkan: maks. 2 lagu per artis, urutan bergantian agar bervariasi
  const perArtist = new Map();
  const seen = new Set();
  const take = (list, n) => {
    const out = [];
    for (const x of list) {
      const k = keyOf(x.t);
      const a = lc(splitArtists(x.t.artist)[0]);
      if (out.length >= n || seen.has(k) || (perArtist.get(a) || 0) >= 2) continue;
      seen.add(k);
      perArtist.set(a, (perArtist.get(a) || 0) + 1);
      out.push(x);
    }
    return out;
  };
  const groups = { discover: take(discover, 12), collab: take(collab, 8), deep: [] };
  groups.deep = take(deep, FY_SIZE - groups.discover.length - groups.collab.length);
  if (groups.discover.length + groups.collab.length + groups.deep.length < FY_SIZE) {
    groups.discover.push(...take(discover, FY_SIZE - groups.discover.length - groups.collab.length - groups.deep.length));
  }
  const strip = (l) => l.map(({ t, why }) => ({ t, why }));
  const favGenres = pickGenres.map((g) => ({ id: g.id, name: g.name || GENRE_FALLBACK_NAMES[g.id] || '' })).filter((g) => g.id && g.name);
  return { week: seed, sig: topIds.join(','), built: Date.now(), genres: favGenres, groups: { discover: strip(groups.discover), collab: strip(groups.collab), deep: strip(groups.deep) } };
}

let forYouPending = null;
function forYou({ refresh = false } = {}) {
  const saved = store.get('foryou', null);
  if (!refresh && saved?.week === weekStart() && fyTracks(saved).length && saved.genres) return Promise.resolve(saved);
  if (!forYouPending) {
    forYouPending = buildForYou()
      .then((mix) => { if (mix) store.set('foryou', mix); return mix; })
      .finally(() => { forYouPending = null; });
  }
  return forYouPending;
}

function fyTracks(mix) {
  const g = mix?.groups || {};
  const lists = [g.discover || [], g.collab || [], g.deep || []];
  const out = [];
  for (let i = 0; out.length < FY_SIZE && lists.some((l) => l[i]); i++) {
    for (const l of lists) if (l[i]) out.push(l[i].t);
  }
  return out;
}

const playForYou = (shuffle) => guardPlay(async () => {
  const mix = await forYou();
  const tracks = fyTracks(mix);
  if (!tracks.length) throw new Error('Putar beberapa lagu dulu agar Untuk Kamu bisa dibuat.');
  playContext(maybeShuffle(tracks, shuffle), 0, CTX.foryou(tracks[0]));
});

const fyCover = () => el('div', { class: 'gcover fy-cover' }, el('small', { text: 'Mingguan' }), el('span', { text: 'Untuk Kamu' }));
const radarCover = (n) => el('div', { class: 'gcover radar-cover' }, el('small', { text: 'Rilis baru' }), el('span', { text: 'Radar Rilis' }), n ? el('b', { class: 'new-dot', text: String(n) }) : null);

function pageForYou(page) {
  const head = loading(true);
  page.append(head);
  forYou().then((mix) => {
    const tracks = fyTracks(mix);
    if (!mix || !tracks.length) {
      head.replaceWith(content(el('div', { class: 'empty' }, el('h2', { text: 'Belum ada cukup data' }),
        el('p', { class: 'muted', text: 'Dengarkan beberapa lagu (min. 30 detik) atau ikuti artis, lalu kembali ke sini. Untuk Kamu dibuat dari seleramu.' }))));
      return;
    }
    const ctx = CTX.foryou(tracks[0]);
    setPageColor(page, '#7c5cff');
    const monday = new Date(`${mix.week}T00:00:00`);
    head.replaceWith(pageHeader({
      cover: fyCover(), kind: 'Playlist', title: 'Untuk Kamu',
      desc: 'Lagu & artis baru yang belum pernah kamu dengar, dipilih dari seleramu. Diperbarui setiap Senin.',
      meta: [`${tracks.length} lagu • minggu ${monday.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })}`],
    }));
    const startAt = (t) => playContext(tracks, Math.max(0, tracks.findIndex((x) => keyOf(x) === keyOf(t))), ctx);
    const group = (title, list) => (list?.length ? section(title, el('div', {},
      trackList(list.map((x) => x.t), { context: ctx, numbered: false, showAlbum: false, onPlay: (i) => startAt(list[i].t) }),
      el('p', { class: 'muted small fy-why', text: [...new Set(list.map((x) => tr(x.why)))].slice(0, 3).join(' • ') }))) : null);
    page.append(content(
      el('div', { class: 'action-bar' },
        el('button', { class: 'fab big', 'aria-label': 'Putar Untuk Kamu', 'data-ctx-play': ctxKeyOf(ctx), onclick: ctxPlay(ctxKeyOf(ctx), () => playForYou()) }, '▶'),
        el('button', { class: 'icon big', title: 'Acak', 'aria-label': 'Putar acak', onclick: () => playForYou(true) }, '🔀'),
        el('button', {
          class: 'ghost', onclick: () => createPlaylist({ name: `Untuk Kamu • ${monday.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })}`, tracks, open: false }),
        }, '＋', ' Simpan ke Koleksi')),
      group('Artis baru untukmu', mix.groups.discover),
      group('Kolaborasi artis favoritmu', mix.groups.collab),
      group('Belum pernah kamu dengar', mix.groups.deep)));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

/* ---------- Radar Rilis ---------- */

const RADAR_DAYS = 180;

function radarArtists() {
  return [...state.followed.map((a) => ({ ...a, followed: true })), ...topArtistsForUser(8)]
    .filter((a, i, arr) => a.id && arr.findIndex((b) => String(b.id) === String(a.id)) === i).slice(0, 40);
}

function releasesFor(artists, days = RADAR_DAYS) {
  if (!artists.length) return Promise.resolve([]);
  const ids = artists.map((a) => String(a.id));
  return cached(`radar|${ids.join(',')}|${days}`, async () => {
    const rows = await lookupMany(ids, { entity: 'album', limit: '6', sort: 'recent' });
    const since = Date.now() - days * 86400e3;
    const seenKeys = new Set();
    const followed = new Set(state.followed.map((a) => String(a.id)));
    // Album kolaborasi bisa tercatat atas nama artis lain: tandai berdasarkan artis yang di-lookup
    let cur = null;
    const albums = [];
    for (const r of rows) {
      if (r.wrapperType === 'artist') cur = String(r.artistId);
      else if (r.wrapperType === 'collection') albums.push({ ...fromItunesAlbum(r), followed: followed.has(cur) || followed.has(String(r.artistId)) });
    }
    return albums
      .filter((a) => Date.parse(a.date) >= since && Date.parse(a.date) <= Date.now() + 86400e3)
      .filter((a) => { const k = lc(a.name) + lc(a.artist); if (seenKeys.has(k)) return false; seenKeys.add(k); return true; })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, 6 * 3600e3);
}

// "Baru" = belum pernah terlihat di Radar Rilis (pakai ID, karena ada rilis yang bertanggal di masa depan)
function seenReleaseIds() {
  const s = store.get('releasesSeenIds', null);
  return s ? new Set(s) : null;
}
const isNewRelease = (a, seen = seenReleaseIds()) => (seen ? !seen.has(String(a.id)) : Date.parse(a.date) > Date.now() - 14 * 86400e3);
const newCount = (albums) => { const seen = seenReleaseIds(); return albums.filter((a) => isNewRelease(a, seen)).length; };
function markReleasesSeen(albums) {
  const s = seenReleaseIds() || new Set();
  for (const a of albums) s.add(String(a.id));
  store.set('releasesSeenIds', [...s].slice(-400));
}

const playRadar = (shuffle) => guardPlay(async () => {
  const albums = (await releasesFor(radarArtists())).slice(0, 10);
  if (!albums.length) throw new Error('Belum ada rilis baru dari artis yang kamu ikuti.');
  const rows = await itunes('lookup', { id: albums.map((a) => a.id).join(','), entity: 'song', limit: '50' });
  const byAlbum = new Map(albums.map((a) => [String(a.id), []]));
  for (const r of rows.results) if (r.wrapperType === 'track' && r.kind === 'song') byAlbum.get(String(r.collectionId))?.push(fromItunes(r));
  const tracks = dedupe([...byAlbum.values()].flatMap((l) => l.sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber)));
  if (!tracks.length) throw new Error('Lagu rilis baru belum tersedia.');
  playContext(maybeShuffle(tracks, shuffle), 0, CTX.releases(tracks[0]));
});

let radarFilter = 'all';
function pageReleases(page) {
  const head = loading(true);
  page.append(head);
  const artists = radarArtists();
  releasesFor(artists).then((albums) => {
    const seen = seenReleaseIds();
    markReleasesSeen(albums);
    setPageColor(page, '#ff5a36');
    head.replaceWith(pageHeader({
      cover: radarCover(0), kind: 'Rilis', title: 'Radar Rilis',
      desc: `Album & single terbaru (${RADAR_DAYS} hari terakhir) dari artis yang kamu ikuti dan sering kamu putar.`,
      meta: [`${albums.length} rilis • ${artists.length} artis`],
    }));
    const list = radarFilter === 'followed' ? albums.filter((a) => a.followed) : albums;
    const ctx = CTX.releases();
    page.append(content(
      el('div', { class: 'action-bar' },
        el('button', { class: 'fab big', 'aria-label': 'Putar semua rilis baru', 'data-ctx-play': ctxKeyOf(ctx), onclick: ctxPlay(ctxKeyOf(ctx), () => playRadar()) }, '▶'),
        el('button', { class: 'icon big', title: 'Acak', 'aria-label': 'Putar acak', onclick: () => playRadar(true) }, '🔀')),
      el('div', { class: 'tabs' }, [['all', 'Semua'], ['followed', 'Artis yang diikuti']].map(([k, label]) =>
        el('button', { class: `tab${radarFilter === k ? ' active' : ''}`, onclick: () => { radarFilter = k; renderRoute({ keepScroll: true }); } }, label))),
      list.length
        ? cardRow(list.map((a) => card({
          art: img(a.artwork, ''), title: a.name, cls: isNewRelease(a, seen) ? 'is-new' : '',
          subtitle: `${a.artist} • ${relativeDate(a.date)}`,
          onclick: () => navigate(`/album/${a.id}`), onplay: ctxPlay(`album:${a.id}`, () => playAlbum(a.id)), ctx: `album:${a.id}`,
        })), true)
        : el('p', { class: 'muted', text: radarFilter === 'followed'
          ? 'Belum ada rilis dari artis yang kamu ikuti. Ikuti artis dari halaman artis.'
          : 'Belum ada rilis baru. Ikuti artis atau putar lagu agar radar tahu seleramu.' })));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

/* ---------- Beranda ---------- */

function forYouHomeSection() {
  if (!topArtistsForUser(1).some((a) => a.id) && !state.followed.length) return null;
  return asyncSection('Dibuat untuk kamu', async () => {
    const [mix, albums] = await Promise.all([forYou().catch(() => null), releasesFor(radarArtists()).catch(() => [])]);
    return [mix, albums];
  }, ([mix, albums]) => {
    const tracks = fyTracks(mix);
    const n = newCount(albums);
    return cardRow([
      tracks.length ? card({
        art: fyCover(), title: 'Untuk Kamu', subtitle: 'Lagu & artis baru sesuai seleramu • diperbarui setiap Senin',
        onclick: () => navigate('/foryou'), onplay: ctxPlay('foryou:', () => playForYou()), ctx: 'foryou:',
      }) : null,
      card({
        art: radarCover(n), title: 'Radar Rilis', subtitle: n ? `${n} rilis baru dari artismu` : `${albums.length} rilis terbaru dari artismu`,
        onclick: () => navigate('/releases'), onplay: ctxPlay('releases:', () => playRadar()), ctx: 'releases:',
      }),
    ].filter(Boolean));
  }, { hideOnError: true, tall: true });
}
