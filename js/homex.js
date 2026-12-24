'use strict';
/* Beranda beragam ala Spotify: chip filter, akses cepat campuran, sampul bergaya (editorial & RADIO),
   radio artis, Lanjutkan mendengarkan, dan Rilis Baru Indonesia. */

/* ---------- Chip filter Beranda ---------- */

const HOME_CHIPS = [['all', 'Semua'], ['music', 'Musik'], ['radio', 'Radio'], ['new', 'Rilis baru']];
// Seksi yang tidak disebut di sini tampil di "Semua" & "Musik"
const HOME_TAGS = {
  quick: ['all', 'music', 'radio', 'new'],
  jumpback: ['all', 'music', 'radio'],
  artistradio: ['all', 'music', 'radio'],
  radio: ['all', 'radio'],
  picks: ['all', 'music', 'new'],
  foryou: ['all', 'music', 'new'],
  releases: ['all', 'music', 'new'],
  newid: ['all', 'music', 'new'],
  albums: ['all', 'music', 'new'],
  featured: ['all', 'music', 'new'],
};
let homeChip = 'all';
const homeSectionVisible = (id) => homeChip === 'all' || (HOME_TAGS[id] || ['all', 'music']).includes(homeChip);

function homeChips() {
  return el('div', { class: 'home-chips tabs' }, HOME_CHIPS.map(([k, label]) => el('button', {
    class: `tab${homeChip === k ? ' active' : ''}`, 'aria-pressed': String(homeChip === k),
    onclick: () => { homeChip = homeChip === k && k !== 'all' ? 'all' : k; renderRoute(); },
  }, label)));
}

/* ---------- Sampul bergaya ---------- */

const RADIO_COLORS = ['#9ec5fe', '#b9a7ff', '#ffd84d', '#ff9ec4', '#8fe3b5', '#ffb38a', '#7fe0e8'];
const colorFor = (s) => RADIO_COLORS[[...String(s)].reduce((n, c) => n + c.charCodeAt(0), 0) % RADIO_COLORS.length];

// Sampul radio artis: warna pastel, label RADIO, foto bulat, nama artis
function radioArtistCover(a) {
  return el('div', { class: 'ra-cover', style: { '--ra': colorFor(a.name) } },
    el('span', { class: 'ra-label', text: 'RADIO' }),
    el('div', { class: 'ra-ring' }, img(a.artwork, '', 300)),
    el('b', { class: 'ra-name', text: a.name }));
}

// Sampul editorial: gambar penuh + pita judul berwarna (mis. "RILIS BARU / Indonesia")
function brandCover({ art, kicker, title, color }) {
  const im = el('div', { class: 'bc-img' });
  const box = el('div', { class: 'brand-cover', style: { '--bc': color } }, im,
    el('div', { class: 'bc-band' }, el('small', { text: kicker }), el('b', { text: title })));
  Promise.resolve(art).then((url) => {
    if (url) im.style.backgroundImage = `url("${artUrl(url, 400)}")`;
  }).catch(() => {});
  return box;
}

/* ---------- Radio artis ---------- */

// Lagu artis + kolaborator + lagu populer di genre yang sama, bergantian (±40 lagu, tetap sama sepanjang hari)
function artistRadioTracks(id) {
  return cached(`aradio|${id}|${todayKey()}`, async () => {
    const rows = await itunes('lookup', { id, entity: 'album', limit: '25' }).then((d) => d.results).catch(() => []);
    const artist = rows.find((r) => r.wrapperType === 'artist');
    const collabIds = [...new Set(rows.filter((r) => r.wrapperType === 'collection' && String(r.artistId) !== String(id))
      .map((r) => String(r.artistId)))].slice(0, 8);
    const [own, collabRows, genreChart] = await Promise.all([
      artistSongs(id).catch(() => []),
      collabIds.length ? lookupMany(collabIds, { entity: 'song', limit: '6' }).catch(() => []) : [],
      artist?.primaryGenreId ? chart('id', String(artist.primaryGenreId)).catch(() => []) : [],
    ]);
    const seed = `${todayKey()}|${id}`;
    const a = shuffled(own, seed).slice(0, 16);
    const c = shuffled(dedupe(collabRows.filter((r) => r.wrapperType === 'track' && r.kind === 'song').map(fromItunes)), `${seed}c`).slice(0, 14);
    const g = shuffled(genreChart.filter((t) => String(t.artistId) !== String(id)), `${seed}g`).slice(0, 10);
    const out = [];
    const seen = new Set();
    for (let i = 0; out.length < 40 && (a[i] || c[i] || g[i]); i++) {
      for (const t of [a[i], c[i], g[i]]) if (t && !seen.has(keyOf(t))) { seen.add(keyOf(t)); out.push(t); }
    }
    return { name: artist?.artistName || own[0]?.artist || 'Artis', tracks: out, art: own[0]?.artwork || '' };
  }, 6 * 3600e3);
}

const artistRadioCtx = (id, name, art) => ({ type: 'artistradio', id: String(id), name: `${name} Radio`, route: `/artistradio/${id}`, art: art || '' });

const playArtistRadio = (id, shuffle) => guardPlay(async () => {
  const r = await artistRadioTracks(id);
  if (!r.tracks.length) throw new Error('Radio artis ini belum tersedia.');
  playContext(maybeShuffle(r.tracks, shuffle), 0, artistRadioCtx(id, r.name, r.art));
});

function pageArtistRadio(page, id) {
  const head = loading(true);
  page.append(head);
  artistRadioTracks(id).then((r) => {
    if (!r.tracks.length) { head.replaceWith(content(el('p', { class: 'muted', text: 'Radio artis ini belum tersedia.' }))); return; }
    const ctx = artistRadioCtx(id, r.name, r.art);
    setPageColor(page, colorFor(r.name));
    head.replaceWith(pageHeader({
      cover: radioArtistCover({ name: r.name, artwork: r.art }), kind: 'Radio', title: `${r.name} Radio`,
      desc: `Lagu dari ${r.name}, kolaboratornya, dan artis serupa. Diperbarui setiap hari.`,
      meta: [`${r.tracks.length} lagu`],
    }));
    page.append(content(
      el('div', { class: 'action-bar' },
        el('button', { class: 'fab big', 'aria-label': `Putar ${r.name} Radio`, 'data-ctx-play': ctxKeyOf(ctx), onclick: ctxPlay(ctxKeyOf(ctx), () => playArtistRadio(id)) }, '▶'),
        el('button', { class: 'icon big', title: 'Acak', 'aria-label': 'Putar acak', onclick: () => playArtistRadio(id, true) }, '🔀'),
        el('button', { class: 'ghost', onclick: () => createPlaylist({ name: `${r.name} Radio`, tracks: r.tracks, open: false }) }, '＋', ' Simpan ke Koleksi'),
        el('a', { class: 'ghost', href: `#/artist/${id}` }, 'Buka artis')),
      trackList(r.tracks, { context: ctx, showAlbum: false })));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

function artistRadioSection() {
  const artists = topArtistsForUser(8).filter((a) => a.id);
  if (!artists.length) return null;
  return section('Radio artis untukmu', cardRow(artists.map((a) => card({
    art: radioArtistCover(a), title: `${a.name} Radio`, subtitle: `Bersama ${a.name} & artis serupa`,
    onclick: () => navigate(`/artistradio/${a.id}`),
    onplay: ctxPlay(`artistradio:${a.id}`, () => playArtistRadio(a.id)), ctx: `artistradio:${a.id}`,
  }))));
}

/* ---------- Rilis Baru Indonesia ---------- */

function newIndoReleases() {
  return cached(`newid|${todayKey()}`, async () => {
    const lists = await Promise.all([topAlbums('id'), topAlbums('id', '1259')].map((p) => p.catch(() => [])));
    const seen = new Set();
    const all = lists.flat().filter((a) => { if (seen.has(a.id)) return false; seen.add(a.id); return true; });
    const since = Date.now() - 60 * 86400e3;
    const fresh = all.filter((a) => Date.parse(a.date || '') >= since);
    return (fresh.length >= 6 ? fresh : all).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, 3 * 3600e3);
}

function pageNewReleases(page) {
  const head = loading(true);
  page.append(head);
  newIndoReleases().then((albums) => {
    setPageColor(page, '#e8115b');
    head.replaceWith(pageHeader({
      cover: brandCover({ art: albums[0]?.artwork, kicker: 'RILIS BARU', title: 'Indonesia', color: '#e8115b' }),
      kind: 'Playlist', title: 'Rilis Baru Indonesia', desc: 'Album & single terbaru yang sedang populer di Indonesia.',
      meta: [`${albums.length} rilis`],
    }));
    page.append(content(albums.length
      ? albumCards(albums.map((a) => ({ ...a, artist: `${a.artist}${a.date ? ` • ${relativeDate(a.date)}` : ''}` })), { wrap: true })
      : el('p', { class: 'muted', text: 'Belum ada rilis baru.' })));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

/* ---------- Baris editorial ala "New Music Friday" ---------- */

// Daftar gambar sampul kandidat (beberapa chart bisa punya lagu teratas yang sama)
const artList = (p) => p.then((l) => l.map((x) => x.artwork).filter(Boolean).slice(0, 8)).catch(() => []);

function picksSection() {
  const friday = new Date().getDay() === 5;
  const items = [
    { name: 'Rilis Baru Indonesia', route: '/newreleases', kicker: 'RILIS BARU', title: 'Indonesia', color: '#e8115b', arts: artList(newIndoReleases()),
      desc: 'Album & single terbaru yang lagi ramai di Indonesia' },
    { name: 'Top 50 Indonesia', route: '/chart/id', kicker: 'TOP 50', title: 'Indonesia', color: '#ff8a00', arts: artList(chart('id')), play: () => playChart('id'), ctx: 'chart:id',
      desc: 'Lagu paling banyak diputar minggu ini' },
    { name: 'Hits Indo Pop', route: '/genre/1259', kicker: 'HITS', title: 'Indo Pop', color: '#1ed760', arts: artList(chart('id', '1259')), play: () => playGenre('1259'), ctx: 'genre:1259',
      desc: 'Deretan hits pop Indonesia terbaru' },
    { name: 'K-Pop Terpopuler', route: '/genre/51', kicker: 'K-POP', title: 'Terpopuler', color: '#7c5cff', arts: artList(chart('id', '51')), play: () => playGenre('51'), ctx: 'genre:51',
      desc: 'Lagu K-Pop yang sedang naik daun' },
    { name: 'Akustik Santai', route: '/genre/10', kicker: 'AKUSTIK', title: 'Santai', color: '#19b4c9', arts: artList(chart('id', '10')), play: () => playGenre('10'), ctx: 'genre:10',
      desc: 'Penyanyi-penulis lagu untuk menemani santai' },
    { name: 'Hits Dunia', route: '/chart/us', kicker: 'GLOBAL', title: 'Hits Dunia', color: '#3d91f4', arts: artList(chart('us')), play: () => playChart('us'), ctx: 'chart:us',
      desc: 'Lagu yang sedang mendunia saat ini' },
  ];
  // Tiap sampul memakai gambar berbeda: ambil kandidat pertama yang belum dipakai sampul sebelumnya
  let chain = Promise.resolve(new Set());
  for (const x of items) {
    const pick = chain.then(async (used) => {
      const url = (await x.arts).find((a) => !used.has(a)) || '';
      used.add(url);
      return { url, used };
    });
    x.art = pick.then((r) => r.url);
    chain = pick.then((r) => r.used);
  }
  return section(friday ? 'Jumat Musik Baru!' : 'Pilihan minggu ini', cardRow(items.map((x) => card({
    art: brandCover(x), title: x.name, subtitle: x.desc, cls: 'brand-card',
    onclick: () => navigate(x.route),
    onplay: x.play ? ctxPlay(x.ctx, x.play) : null, ctx: x.ctx || null,
  }))));
}

/* ---------- Lanjutkan mendengarkan & akses cepat ---------- */

function jumpBackSection() {
  const items = state.recentContexts.filter((c) => c.route && (c.type !== 'playlist' || getPlaylist(c.id))).slice(0, 10);
  if (items.length < 2) return null;
  return section('Lanjutkan mendengarkan', cardRow(items.map((c) => card({
    art: contextCover(c), title: c.name, round: c.type === 'artist',
    subtitle: { playlist: 'Playlist', album: 'Album', artist: 'Artis', liked: 'Playlist', mix: 'Mix harian', genre: 'Genre', chart: 'Chart',
      featured: 'Pilihan Editor', artistradio: 'Radio', foryou: 'Dibuat untuk kamu', releases: 'Rilis', blend: 'Blend' }[c.type] || '',
    onclick: () => navigate(c.route), onplay: ctxPlay(ctxKeyOf(c), () => playRecentContext(c)), ctx: ctxKeyOf(c),
  }))));
}

// 8 kotak akses cepat: Disukai, konteks terakhir, Untuk Kamu, radio artis favorit, Daily Mix, lalu chart
function quickItems() {
  const items = [{ type: 'liked', id: '', name: 'Lagu yang Disukai', route: '/liked' }];
  const add = (c) => { if (c && items.length < 8 && !items.some((x) => ctxKeyOf(x) === ctxKeyOf(c))) items.push(c); };
  state.recentContexts.filter((c) => c.type !== 'liked' && c.route && (c.type !== 'playlist' || getPlaylist(c.id))).slice(0, 3).forEach(add);
  const top = topArtistsForUser(3).filter((a) => a.id);
  if (top.length) add({ type: 'foryou', id: '', name: 'Untuk Kamu', route: '/foryou' });
  top.forEach((a) => add(artistRadioCtx(a.id, a.name, a.artwork)));
  if (top.length) add({ type: 'mix', id: '1', name: 'Daily Mix 1', route: '/mix/1', art: top[0].artwork });
  for (const c of visibleCharts()) add(CTX.chart(c));
  return items;
}

function newIdSection() {
  return asyncSection('Rilis baru Indonesia', () => newIndoReleases().then((l) => l.slice(0, 15)),
    (albums) => releaseCards(albums.filter((a) => a.date)), {
      hideOnEmpty: true, hideOnError: true, tall: true, lazy: true, more: { onclick: () => navigate('/newreleases') },
    });
}
