'use strict';
/* Router & halaman */

const ROUTES = [
  [/^\/$/, pageHome],
  [/^\/search$/, pageSearch],
  [/^\/artist\/(\d+)$/, pageArtist],
  [/^\/album\/(\d+)$/, pageAlbum],
  [/^\/playlist\/([\w-]+)$/, pagePlaylist],
  [/^\/liked$/, pageLiked],
  [/^\/library$/, pageLibrary],
  [/^\/genre\/(\d+)$/, pageGenre],
  [/^\/chart\/([a-z]{2})$/, pageChart],
  [/^\/mix\/(\d)$/, pageMix],
  [/^\/queue$/, pageQueue],
  [/^\/lyrics$/, pageLyrics],
  [/^\/stats$/, pageStats],
  [/^\/badges$/, pageBadges],
  [/^\/foryou$/, pageForYou],
  [/^\/releases$/, pageReleases],
  [/^\/blend$/, pageBlendPicker],
  [/^\/history$/, pageHistory],
  [/^\/artistradio\/(\d+)$/, pageArtistRadio],
  [/^\/newreleases$/, pageNewReleases],
  [/^\/blend\/([\w-]+)$/, pageBlend],
  [/^\/admin(?:\/(\w+))?$/, pageAdmin],
  [/^\/featured\/([\w-]+)$/, pageFeatured],
  [/^\/radio(?:\/([\w-]+))?$/, pageRadio],
  [/^\/u\/([\w-]+)$/, pageProfile],
  [/^\/friends$/, pageFriends],
  [/^\/p\/([\w-]+)$/, pageShared],
  [/^\/jam\/([\w-]+)$/, pageJam],
  [/^\/me$/, pageMe],
  [/^\/qr\/([\w-]{22})(?:\/([\w-]{43}))?$/, pageQr],
  [/^\/qr-ok$/, pageQrOk],
];

function parseRoute() {
  const h = location.hash.slice(1) || '/';
  const [path, qs = ''] = h.split('?');
  return { path: path || '/', params: new URLSearchParams(qs), full: h };
}

const scrollPos = new Map();

function renderRoute({ keepScroll = false } = {}) {
  const main = $('.main');
  const top = main.scrollTop;
  if (!keepScroll) scrollPos.set(state.route.full, top);
  const r = parseRoute();
  state.route = r;
  const fresh = el('div', { id: 'page', class: 'page' });
  $('#page').replaceWith(fresh);
  main.style.removeProperty('--hdr');
  const match = ROUTES.map(([re, fn]) => [re.exec(r.path), fn]).find(([m]) => m);
  if (!match) return navigate('/', { replace: true });
  document.body.dataset.route = r.path.split('/')[1] || 'home';
  match[1](fresh, ...match[0].slice(1));
  updateNavActive();
  syncSearchInput();
  main.scrollTop = keepScroll ? top : scrollPos.get(r.full) || 0;
  refreshHighlights();
  updateAccountUI();
  updateInstallUI();
}

const routeName = () => document.body.dataset.route;

function section(title, content, more) {
  return el('section', { class: 'section' }, sectionHead(title, more), content);
}

const content = (...children) => el('div', { class: 'page-content' }, children);

/* ---------- Konteks pemutaran ---------- */

const CTX = {
  album: (a) => ({ type: 'album', id: a.id, name: a.name, route: `/album/${a.id}`, art: a.artwork }),
  artist: (a) => ({ type: 'artist', id: a.id, name: a.name, route: `/artist/${a.id}`, art: a.artwork }),
  playlist: (p) => ({ type: 'playlist', id: p.id, name: p.name, route: `/playlist/${p.id}`, art: playlistArtworks(p)[0] || '' }),
  liked: () => ({ type: 'liked', id: '', name: 'Lagu yang Disukai', route: '/liked' }),
  chart: (c) => ({ type: 'chart', id: c.id, name: c.name, route: `/chart/${c.id}`, color: c.color }),
  genre: (g) => ({ type: 'genre', id: g.id, name: g.name, route: `/genre/${g.id}`, color: g.color }),
  mix: (m) => ({ type: 'mix', id: String(m.n), name: m.name, route: `/mix/${m.n}`, art: m.artwork }),
  featured: (f) => featuredCtx(f),
  search: (q) => ({ type: 'search', id: q, name: `Pencarian "${q}"`, route: `/search?q=${encodeURIComponent(q)}` }),
  section: (name) => ({ type: 'section', id: name, name }),
  foryou: (t) => ({ type: 'foryou', id: '', name: 'Untuk Kamu', route: '/foryou', art: t?.artwork || '' }),
  releases: (t) => ({ type: 'releases', id: '', name: 'Radar Rilis', route: '/releases', art: t?.artwork || '' }),
};

async function guardPlay(fn) {
  try {
    await fn();
  } catch (err) {
    toast(err.message);
  }
}

const maybeShuffle = (tracks, shuffle) => (shuffle ? shuffled(tracks) : tracks);

const playAlbum = (id, shuffle) => guardPlay(async () => {
  const { album, tracks } = await albumDetail(id);
  playContext(maybeShuffle(tracks, shuffle), 0, CTX.album(album));
});

const playArtist = (id, shuffle) => guardPlay(async () => {
  const info = await artistInfo(id);
  const songs = await artistPopular(id, info.name);
  if (!songs.length) throw new Error('Lagu artis ini tidak ditemukan.');
  playContext(maybeShuffle(songs, shuffle), 0, CTX.artist({ id, name: info.name, artwork: songs[0].artwork }));
});

const playPlaylist = (id, shuffle) => {
  const p = getPlaylist(id);
  if (!p?.tracks.length) return toast('Playlist ini masih kosong.');
  playContext(maybeShuffle(p.tracks, shuffle), 0, CTX.playlist(p));
};

const playLiked = (shuffle) => {
  if (!state.liked.length) return toast('Belum ada Lagu yang Disukai.');
  playContext(maybeShuffle(state.liked, shuffle), 0, CTX.liked());
};

const playChart = (cc, shuffle) => guardPlay(async () => {
  playContext(maybeShuffle(await chart(cc), shuffle), 0, CTX.chart(CHARTS.find((c) => c.id === cc)));
});

const playGenre = (id, shuffle) => guardPlay(async () => {
  playContext(maybeShuffle(await chart('id', id), shuffle), 0, CTX.genre(GENRES.find((g) => g.id === id)));
});

const playMix = (n, shuffle) => guardPlay(async () => {
  const mix = (await dailyMixes()).find((m) => m.n === Number(n));
  if (!mix) throw new Error('Mix tidak tersedia.');
  playContext(maybeShuffle(mix.tracks, shuffle), 0, CTX.mix(mix));
});

function playRecentContext(c) {
  const fn = {
    playlist: () => playPlaylist(c.id), album: () => playAlbum(c.id), artist: () => playArtist(c.id),
    liked: () => playLiked(), chart: () => playChart(c.id), genre: () => playGenre(c.id), mix: () => playMix(c.id),
    featured: () => playFeatured(c.id), foryou: () => playForYou(), releases: () => playRadar(), blend: () => playBlend(c.id), artistradio: () => playArtistRadio(c.id),
  }[c.type];
  fn?.();
}

function contextCover(c) {
  if (c.type === 'liked') return likedCover();
  if (c.type === 'artistradio') return radioArtistCover({ name: c.name.replace(/ Radio$/, ''), artwork: c.art });
  if (c.type === 'foryou') return fyCover();
  if (c.type === 'releases') return radarCover(0);
  if (c.type === 'playlist') { const p = getPlaylist(c.id); return p ? mosaicCover(p) : img(c.art, ''); }
  if (c.type === 'featured') { const f = getFeatured(c.id); return f ? featuredCover(f) : img(c.art, ''); }
  if (c.color) return gradientCover(c.name.replace(/^Top 50 /, ''), c.color);
  return img(c.art, '');
}

/* ---------- Rekomendasi & Daily Mix ---------- */

async function recommendations() {
  const ids = topArtistsForUser(6).map((a) => a.id).filter(Boolean);
  primeArtistSongs(ids);
  const lists = await Promise.all(ids.map((id) => freshArtistSongs(id)));
  return shuffled(lists.flatMap((l) => l.slice(0, 4)), todayKey()).slice(0, 24);
}

const MIX_COLORS = ['#e8115b', '#1e3264', '#148a08'];

async function dailyMixes() {
  const artists = topArtistsForUser(6).filter((a) => a.id);
  if (!artists.length) return [];
  primeArtistSongs(artists.map((a) => a.id));
  const groups = [[artists[0], artists[3]], [artists[1], artists[4]], [artists[2], artists[5]]]
    .map((g) => g.filter(Boolean)).filter((g) => g.length);
  return Promise.all(groups.map(async (g, i) => {
    const n = i + 1;
    const tracks = await cached(`mix|${todayKey()}|${n}|${g.map((a) => a.id).join(',')}`, async () => {
      const lists = await Promise.all(g.map((a) => artistSongs(a.id).catch(() => [])));
      const parts = lists.map((l) => shuffled(l, todayKey() + n).slice(0, 15));
      const out = [];
      for (let k = 0; k < 15; k++) for (const p of parts) if (p[k]) out.push(p[k]);
      return out;
    }, 6 * 3600e3);
    return {
      n, name: `Daily Mix ${n}`, color: MIX_COLORS[i], artwork: g[0].artwork, tracks,
      desc: `${g.map((a) => a.name).join(', ')} dan lainnya`,
    };
  })).then((mixes) => mixes.filter((m) => m.tracks.length));
}

/* ---------- Beranda ---------- */

function pageHome(page) {
  page.classList.add('padded');
  const h = new Date().getHours();
  page.append(el('div', { class: 'home-head' },
    el('button', { class: 'home-avatar account-btn', 'data-act': 'account', 'aria-label': 'Akun', hidden: '' }, el('span', { class: 'acc-icon' }, '👤')),
    el('img', { class: 'home-logo', src: 'icons/logo.svg', alt: '' }),
    el('h1', { class: 'greeting', text: h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam' })),
  homeChips());
  const banner = announcementBanner();
  if (banner) page.append(banner);
  const instCard = installCard();
  if (instCard) page.append(instCard);
  const pushCard = pushPromptCard();
  if (pushCard) page.append(pushCard);
  const top = topArtistsForUser(6);
  const builders = {
    quick: () => quickGrid(),
    featured: () => featuredSection(),
    foryou: () => forYouHomeSection(),
    friends: () => friendActivitySection(),
    mixes: () => (top.length ? asyncSection('Mix harian kamu', dailyMixes, (mixes) => cardRow(mixes.map((m) => card({
      art: mixCover(m), title: m.name, subtitle: m.desc,
      onclick: () => navigate(`/mix/${m.n}`),
      onplay: ctxPlay(`mix:${m.n}`, () => playMix(m.n)),
      ctx: `mix:${m.n}`,
    }))), { hideOnEmpty: true, hideOnError: true, tall: true }) : null),
    artists: () => (top.length ? section('Artis favoritmu', artistCards(top)) : null),
    recent: () => {
      const recent = historyQueue(state.listenLog.slice().reverse()).slice(0, 20);
      const list = recent.length ? recent : state.history.slice(0, 15);
      return list.length ? section('Terakhir diputar', trackCards(list, CTX.section('Terakhir diputar')),
        { label: 'Riwayat', onclick: () => navigate('/history') }) : null;
    },
    ...EXTRA_HOME_BUILDERS,
    picks: () => picksSection(),
    jumpback: () => jumpBackSection(),
    artistradio: () => artistRadioSection(),
    newid: () => newIdSection(),
    recommend: () => (topArtistsForUser(1).some((a) => a.id) ? asyncSection('Mungkin kamu suka', recommendations, (t) => trackCards(t, CTX.section('Mungkin kamu suka')),
      { hideOnEmpty: true, hideOnError: true, tall: true }) : null),
    top: () => asyncSection('Top lagu Indonesia', () => chart('id'), (t) => trackCards(t.slice(0, 20), CTX.chart(CHARTS[0])),
      { tall: true, more: { onclick: () => navigate('/chart/id') } }),
    albums: () => asyncSection('Album populer', () => topAlbums('id'), (a) => albumCards(a), { tall: true, hideOnError: true }),
    charts: () => (visibleCharts().length ? section('Chart', cardRow(visibleCharts().map((c) => card({
      art: gradientCover(c.name.replace('Top 50 ', ''), c.color, 'Top 50'),
      title: c.name, subtitle: 'Lagu terpopuler saat ini',
      onclick: () => navigate(`/chart/${c.id}`),
      onplay: ctxPlay(`chart:${c.id}`, () => playChart(c.id)),
      ctx: `chart:${c.id}`,
    })))) : null),
    releases: () => ((state.followed.length || top.length) ? asyncSection('Rilis baru dari artismu', newReleases, releaseCards, { hideOnEmpty: true, hideOnError: true, tall: true }) : null),
    radio: () => asyncSection('Radio populer', () => radioStations('id').then((l) => l.slice(0, 15)), (l) => radioCards(l, { type: 'radio-cat', id: 'id', name: 'Radio populer', route: '/radio/id' }),
      { hideOnError: true, tall: true, more: { onclick: () => navigate('/radio') } }),
    audius: () => asyncSection('Trending di Audius (lagu penuh gratis)', trendingAudius, (t) => trackCards(t, CTX.section('Trending Audius')), { tall: true }),
    jamendo: () => (state.keys.jamendo ? asyncSection('Populer di Jamendo', () => searchJamendo(''), (t) => trackCards(t, CTX.section('Populer di Jamendo')), { hideOnError: true, tall: true }) : null),
  };
  for (const s of rc.home.sections) {
    const node = s.on && homeSectionVisible(s.id) ? builders[s.id]?.() : null;
    if (node) page.append(node);
  }
  if (!state.keys.youtube) {
    page.append(el('div', { class: 'info-box' },
      'Tanpa API key YouTube, lagu katalog hanya diputar preview 30 detik.',
      el('button', { class: 'ghost', onclick: openSettings }, 'Isi API key')));
  }
}

function quickGrid() {
  const items = quickItems();
  return el('div', { class: 'quick-grid' }, items.slice(0, 8).map((c) => el('div', {
    class: 'quick', tabindex: '0', role: 'button', 'data-ctx': ctxKeyOf(c),
    onclick: () => navigate(c.route),
    onkeydown: (e) => { if (e.key === 'Enter') navigate(c.route); },
  },
  el('div', { class: 'quick-art' }, contextCover(c)),
  el('span', { class: 'quick-name', text: c.name }),
  el('button', { class: 'fab', 'aria-label': `Putar ${c.name}`, 'data-ctx-play': ctxKeyOf(c), onclick: ctxPlay(ctxKeyOf(c), () => playRecentContext(c)) }, '▶'))));
}

/* ---------- Cari & Jelajahi ---------- */

function pageSearch(page) {
  page.classList.add('padded');
  const q = (state.route.params.get('q') || '').trim();
  state.filter = state.route.params.get('f') || 'all';
  if (!q && state.filter === 'lyrics') {
    page.append(el('h1', { class: 'page-title', text: 'Cari lewat lirik' }),
      el('p', { class: 'muted', text: 'Ketik potongan lirik yang kamu ingat di kotak pencarian, misalnya "kukira takkan ada kendala".' }));
    setTimeout(() => input().focus(), 50);
    return;
  }
  if (!q) {
    page.append(el('h1', { class: 'page-title', text: 'Jelajahi semua' }));
    page.append(el('div', { class: 'explore-big' },
      el('a', { class: 'genre-tile big radio-tile', href: '#/radio' }, el('span', { text: 'Radio FM' }), el('small', { text: 'Siaran langsung' })),
      el('a', { class: 'genre-tile big lyric-tile', href: '#/search?f=lyrics' }, el('span', { text: 'Cari lewat lirik' }), el('small', { text: 'Ingat liriknya, lupa judulnya?' }))));
    if (visibleCharts().length) page.append(section('Chart', el('div', { class: 'genre-grid' }, visibleCharts().map((c) => genreTile(c.name, c.color, `/chart/${c.id}`)))));
    if (visibleGenres().length) page.append(section('Genre', el('div', { class: 'genre-grid' }, visibleGenres().map((g) => genreTile(g.name, g.color, `/genre/${g.id}`)))));
    return;
  }
  page.append(filterTabs(q));
  page.append(...searchResults(q));
}

function genreTile(name, color, route) {
  return el('a', { class: 'genre-tile', href: `#${route}`, style: { background: color } }, el('span', { text: name }));
}

const FILTERS = [['all', 'Semua'], ['songs', 'Lagu'], ['artists', 'Artis'], ['albums', 'Album'], ['lyrics', 'Lirik'], ['radio', 'Radio'], ['audius', 'Audius'], ['jamendo', 'Jamendo'], ['youtube', 'YouTube']];

function filterTabs(q) {
  return el('div', { class: 'tabs' }, FILTERS.map(([f, label]) => el('button', {
    class: `tab${state.filter === f ? ' active' : ''}`, 'data-filter': f,
    onclick: () => {
      if (f === 'youtube') state.ytQuery = q; // klik tab = aksi eksplisit
      setFilter(f);
    },
  }, label)));
}

function setFilter(f) {
  const q = state.route.params.get('q') || '';
  navigate(`/search?q=${encodeURIComponent(q)}${f !== 'all' ? `&f=${f}` : ''}`, { replace: true });
  $('.main').scrollTop = 0;
}

function searchResults(q) {
  const f = state.filter;
  const songs = searchCatalog(q);
  const ctx = CTX.search(q);
  const list = (t) => trackList(t, { context: ctx });

  if (f === 'songs') return [asyncSection('Lagu', () => songs, list)];
  if (f === 'artists') return [asyncSection('Artis', async () => artistsFrom(await songs), (a) => artistCards(a, { wrap: true }))];
  if (f === 'albums') return [asyncSection('Album', () => searchAlbums(q), (a) => albumCards(a, { wrap: true }))];
  if (f === 'radio') return [asyncSection('Stasiun radio', () => searchRadio(q), (l) => radioCards(l, { type: 'radio-cat', id: q, name: `Radio "${q}"` }, { wrap: true }))];
  if (f === 'lyrics') {
    if (!state.keys.youtube) return [el('div', { class: 'info-box' }, 'Cari lewat lirik membutuhkan API key YouTube.', el('button', { class: 'ghost', onclick: openSettings }, 'Isi API key'))];
    return [el('p', { class: 'muted small', text: `Lagu yang liriknya mengandung "${q}":` }),
      asyncSection('Cocok dengan lirik', () => lyricsSearch(q), (t) => trackList(t, { context: { ...ctx, name: `Lirik "${q}"` } }))];
  }
  if (f === 'audius') return [asyncSection('Audius', () => searchAudius(q), list)];
  if (f === 'jamendo') return [asyncSection('Jamendo', () => searchJamendo(q), list)];
  if (f === 'youtube') {
    if (state.ytQuery !== q) {
      return [el('div', { class: 'info-box' },
        'Pencarian langsung di YouTube memakai kuota (100 unit).',
        el('button', { class: 'primary', onclick: () => { state.ytQuery = q; renderRoute({ keepScroll: true }); } }, `Cari "${q}" di YouTube`))];
    }
    return [asyncSection('YouTube', () => searchYouTube(q), list)];
  }

  // Semua: hasil teratas + lagu + artis + album + sumber gratis
  const top = el('div', { class: 'top-grid' }, loading(true), loading(true));
  songs.then((all) => {
    if (!all.length) {
      top.replaceChildren(el('p', { class: 'muted', text: `Tidak ada lagu untuk "${q}" di katalog. Coba tab Audius atau YouTube.` }));
      return;
    }
    const artists = artistsFrom(all);
    const topArtist = artists.find((a) => a.name.toLowerCase() === q.toLowerCase());
    const topCard = topArtist
      ? el('div', { class: 'top-card', tabindex: '0', onclick: () => navigate(`/artist/${topArtist.id}`) },
        img(topArtist.artwork, 'round'),
        el('div', { class: 'big', text: topArtist.name }),
        el('div', { class: 'kind' }, el('b', { text: 'Artis' })),
        el('button', {
          class: 'fab', 'aria-label': `Putar ${topArtist.name}`, 'data-ctx-play': `artist:${topArtist.id}`,
          onclick: ctxPlay(`artist:${topArtist.id}`, () => playArtist(topArtist.id)),
        }, '▶'))
      : el('div', { class: 'top-card', tabindex: '0', onclick: () => playContext(all, 0, ctx) },
        img(all[0].artwork, ''),
        el('div', { class: 'big', text: all[0].title }),
        el('div', { class: 'kind' }, 'Lagu · ', artistLink(all[0])),
        el('button', {
          class: 'fab', 'aria-label': `Putar ${all[0].title}`,
          onclick: (e) => { e.stopPropagation(); playContext(all, 0, ctx); },
        }, '▶'));
    top.replaceChildren(
      el('div', {}, el('h2', { text: 'Hasil teratas' }), topCard),
      el('div', {}, sectionHead('Lagu', { label: 'Lihat semua', onclick: () => setFilter('songs') }),
        trackList(all.slice(0, 4), { context: ctx, numbered: false, showAlbum: false, onPlay: (i) => playContext(all, i, ctx) })));
    refreshHighlights(top);
  }).catch((err) => top.replaceChildren(errorBox(err)));

  return [
    top,
    asyncSection('Artis', async () => artistsFrom(await songs).slice(0, 10), (a) => artistCards(a),
      { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('artists') } }),
    asyncSection('Album', async () => (await searchAlbums(q)).slice(0, 10), (a) => albumCards(a),
      { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('albums') } }),
    looksLikeLyric(q) ? el('div', { class: 'info-box lyric-hint' }, '🎙', ` Ingat liriknya? `,
      el('button', { class: 'ghost', onclick: () => setFilter('lyrics') }, `Cari "${q}" di lirik lagu`)) : null,
    asyncSection('Stasiun radio', async () => (await searchRadio(q)).slice(0, 8), (l) => radioCards(l, { type: 'radio-cat', id: q, name: `Radio "${q}"` }),
      { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('radio') } }),
    asyncSection('Dari Audius (lagu penuh gratis)', async () => (await searchAudius(q)).slice(0, 5),
      (t) => trackList(t, { context: ctx, numbered: false, showAlbum: false }),
      { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('audius') } }),
    state.keys.jamendo
      ? asyncSection('Dari Jamendo', async () => (await searchJamendo(q)).slice(0, 5),
        (t) => trackList(t, { context: ctx, numbered: false, showAlbum: false }),
        { hideOnEmpty: true, hideOnError: true, more: { label: 'Lihat semua', onclick: () => setFilter('jamendo') } })
      : null,
    el('div', { class: 'info-box' }, 'Tidak menemukan yang dicari?',
      el('button', { class: 'ghost', onclick: () => { state.ytQuery = q; setFilter('youtube'); } }, 'Cari langsung di YouTube')),
  ].filter(Boolean);
}

/* ---------- Artis ---------- */

function pageArtist(page, id) {
  const head = loading(true);
  page.append(head);
  artistInfo(id).then(async (info) => {
    const songs = await artistPopular(id, info.name).catch(() => []);
    const art = songs[0]?.artwork || '';
    const artist = { id, name: info.name, artwork: art };
    const ctxA = CTX.artist(artist);
    setPageColor(page, dominantColor(art));

    const followBtn = el('button', {
      class: `ghost follow${isFollowing(id) ? ' on' : ''}`,
      onclick: () => {
        toggleFollow(artist);
        followBtn.textContent = isFollowing(id) ? 'Mengikuti' : 'Ikuti';
        followBtn.classList.toggle('on', isFollowing(id));
      },
    }, isFollowing(id) ? 'Mengikuti' : 'Ikuti');
    const moreBtn = el('button', {
      class: 'icon big', title: 'Opsi lainnya', 'aria-label': 'Opsi lainnya',
      onclick: (e) => openMenu([
        songs[0] ? { icon: '📻', label: 'Buka radio artis', action: () => startRadio(songs[0]) } : null,
        { icon: '↗', label: 'Bagikan', action: () => shareLink(info.name, `https://music.apple.com/id/artist/${id}`) },
      ], e.currentTarget),
    }, '⋯');

    let expanded = false;
    const popWrap = el('div');
    const renderPop = () => {
      popWrap.replaceChildren(
        trackList(songs.slice(0, expanded ? 10 : 5), { context: ctxA, onPlay: (i) => playContext(songs, i, ctxA) }),
        songs.length > 5 ? el('button', { class: 'link-btn more-toggle', onclick: () => { expanded = !expanded; renderPop(); } },
          expanded ? 'Tampilkan lebih sedikit' : 'Lihat lainnya') : null);
    };
    renderPop();

    head.replaceWith(pageHeader({ cover: img(art, '', 600), round: true, kind: 'Artis', title: info.name, meta: [info.genre] }));
    page.append(content(
      actionBar({
        ctxKey: `artist:${id}`,
        onPlay: songs.length ? () => playContext(songs, 0, ctxA) : null,
        onShuffle: songs.length ? () => playContext(shuffled(songs), 0, ctxA) : null,
        extra: [followBtn, moreBtn],
      }),
      section('Populer', songs.length ? popWrap : el('p', { class: 'muted', text: 'Belum ada lagu.' })),
      asyncSection('Diskografi', () => artistAlbums(id), discography, { hideOnEmpty: true }),
    ));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

function discography(albums) {
  const wrap = el('div');
  let f = 'all';
  const render = () => {
    const list = albums.filter((a) => f === 'all' || (f === 'album' ? a.type === 'Album' : a.type !== 'Album'));
    wrap.replaceChildren(
      el('div', { class: 'tabs' }, [['all', 'Semua'], ['album', 'Album'], ['single', 'Single & EP']].map(([k, label]) =>
        el('button', { class: `tab${f === k ? ' active' : ''}`, onclick: () => { f = k; render(); } }, label))),
      list.length ? albumCards(list, { showYear: true }) : el('p', { class: 'muted', text: 'Tidak ada.' }));
  };
  render();
  return wrap;
}

/* ---------- Album ---------- */

function pageAlbum(page, id) {
  const head = loading(true);
  page.append(head);
  albumDetail(id).then(({ album, tracks }) => {
    setPageColor(page, dominantColor(album.artwork));
    const dur = tracks.reduce((s, t) => s + t.duration, 0);
    const ctxA = CTX.album(album);
    const saveBtn = el('button', {
      class: `icon big save${isAlbumSaved(id) ? ' on' : ''}`,
      title: isAlbumSaved(id) ? 'Hapus dari Koleksi Kamu' : 'Simpan ke Koleksi Kamu',
      onclick: () => {
        toggleSaveAlbum(album);
        saveBtn.classList.toggle('on', isAlbumSaved(id));
        saveBtn.textContent = isAlbumSaved(id) ? '✓' : '＋';
      },
    }, isAlbumSaved(id) ? '✓' : '＋');
    const moreBtn = el('button', {
      class: 'icon big', title: 'Opsi lainnya', 'aria-label': 'Opsi lainnya',
      onclick: (e) => openMenu([
        { icon: '＋', label: 'Tambahkan ke playlist', submenu: playlistSubmenu(tracks) },
        { icon: '☰', label: 'Tambahkan ke antrian', action: () => { tracks.forEach((t) => state.userQueue.push(t)); saveQueueState(); emit('queue'); toast(`${tracks.length} lagu ditambahkan ke antrian`); } },
        album.artistId ? { icon: '👤', label: 'Buka artis', action: () => navigate(`/artist/${album.artistId}`) } : null,
        { icon: '↗', label: 'Bagikan', action: () => shareLink(`${album.name} — ${album.artist}`, tracks[0]?.link?.split('?')[0] || '') },
      ], e.currentTarget),
    }, '⋯');
    const date = album.date ? new Date(album.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

    head.replaceWith(pageHeader({
      cover: img(album.artwork, '', 600), kind: album.type, title: album.name,
      meta: [album.artistId ? linkEl(album.artist, `/artist/${album.artistId}`, 'link strong') : album.artist,
        ` • ${album.year} • ${tracks.length} lagu, ${fmtTotal(dur)}`],
    }));
    page.append(content(
      actionBar({
        ctxKey: `album:${id}`, onPlay: () => playContext(tracks, 0, ctxA),
        onShuffle: () => playContext(shuffled(tracks), 0, ctxA), extra: [saveBtn, moreBtn],
      }),
      trackList(tracks, { context: ctxA, showAlbum: false, numberOf: (t) => t.trackNumber }),
      el('p', { class: 'muted small', text: date }),
      album.copyright ? el('p', { class: 'muted small', text: album.copyright }) : null,
      album.artistId ? asyncSection(`Lainnya dari ${album.artist}`,
        async () => (await artistAlbums(album.artistId)).filter((a) => a.id !== id).slice(0, 12),
        (a) => albumCards(a, { showYear: true }), { hideOnEmpty: true, hideOnError: true }) : null,
    ));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

/* ---------- Playlist ---------- */

const finderQuery = new Map(); // playlistId -> teks pencarian (dipertahankan saat halaman dirender ulang)

function pagePlaylist(page, id) {
  const p = getPlaylist(id);
  if (!p) {
    page.classList.add('padded');
    page.append(el('h1', { text: 'Playlist tidak ditemukan' }), el('a', { href: '#/library', class: 'link' }, 'Kembali ke Koleksi Kamu'));
    return;
  }
  const ctxP = CTX.playlist(p);
  const ro = isReadonly(p);
  const canEditDetail = !ro && p.role !== 'collab';
  const dur = p.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  setPageColor(page, dominantColor(playlistArtworks(p)[0]));
  const header = pageHeader({
    cover: mosaicCover(p), kind: 'Playlist', title: p.name, desc: p.desc,
    meta: [`${p.sharedId && p.role !== 'owner' ? p.ownerName || 'Teman' : 'Kamu'} • ${p.tracks.length} lagu${dur ? `, ${fmtTotal(dur)}` : ''}`],
  });
  if (canEditDetail) {
    header.querySelector('.ph-title').addEventListener('click', () => editPlaylistDialog(p));
    header.querySelector('.ph-cover').addEventListener('click', () => editPlaylistDialog(p));
    header.querySelector('.ph-title').title = 'Klik untuk mengubah detail';
  }
  page.append(header);

  const moreBtn = el('button', {
    class: 'icon big', title: 'Opsi lainnya', 'aria-label': 'Opsi lainnya',
    onclick: (e) => openMenu([
      canEditDetail ? { icon: '✎', label: 'Edit detail', action: () => editPlaylistDialog(p) } : null,
      ...(cloud.enabled ? sharedMenuItems(p) : []),
      p.tracks.length ? { icon: '☰', label: 'Tambahkan ke antrian', action: () => { p.tracks.forEach((t) => state.userQueue.push(t)); saveQueueState(); emit('queue'); toast(`${p.tracks.length} lagu ditambahkan ke antrian`); } } : null,
      !ro && duplicateIndexes(p).length ? { icon: '⧉', label: `Hapus lagu dobel (${duplicateIndexes(p).length})`, action: () => removeDuplicates(id) } : null,
      !p.sharedId || p.role === 'owner' ? { sep: true } : null,
      !p.sharedId || p.role === 'owner' ? { icon: '🗑', label: 'Hapus playlist', action: () => deletePlaylist(id) } : null,
    ], e.currentTarget),
  }, '⋯');

  page.append(content(
    actionBar({
      ctxKey: `playlist:${id}`,
      onPlay: p.tracks.length ? () => playContext(p.tracks, 0, ctxP) : null,
      onShuffle: p.tracks.length ? () => playContext(shuffled(p.tracks), 0, ctxP) : null,
      extra: [moreBtn],
    }),
    sharedInfoRow(p),
    p.tracks.length
      ? trackList(p.tracks, { context: ctxP, reorder: ro ? null : (from, to) => movePlaylistTrack(id, from, to), menu: ro ? {} : { playlistId: id } })
      : el('p', { class: 'muted', text: ro ? 'Playlist ini masih kosong.' : 'Playlist ini masih kosong. Cari lagu di bawah untuk menambahkannya.' }),
    ro ? null : playlistFinder(p),
    ro ? null : playlistSuggestions(p),
  ));
}

const recRound = new Map(); // playlistId -> berapa kali "Muat ulang" ditekan

function playlistSuggestions(p) {
  const holder = el('div');
  const build = () => holder.replaceChildren(asyncSection('Lagu yang disarankan',
    () => suggestFor(p.tracks, {
      n: 10, seed: `${p.id}|${todayKey()}|${recRound.get(p.id) || 0}`, name: /^Playlist Saya #\d+$/.test(p.name) ? '' : p.name,
    }),
    (list) => el('div', {},
      el('p', { class: 'muted small rec-sub', text: p.tracks.length ? 'Berdasarkan lagu di playlist ini' : 'Berdasarkan nama playlist ini' }),
      addableList(list, p.id)),
    { hideOnError: true, more: { label: '↻ Muat ulang', onclick: () => { recRound.set(p.id, (recRound.get(p.id) || 0) + 1); build(); } } }));
  build();
  return holder;
}

function playlistFinder(p) {
  const results = el('div');
  const input = el('input', {
    type: 'search', class: 'finder-input', placeholder: 'Cari lagu atau artis', 'aria-label': 'Cari lagu untuk ditambahkan',
    value: finderQuery.get(p.id) || '',
  });
  const run = async () => {
    const q = input.value.trim();
    finderQuery.set(p.id, q);
    if (q.length < 2) return results.replaceChildren();
    results.replaceChildren(loading());
    try {
      const list = await searchCatalog(q);
      if (input.value.trim() !== q) return;
      results.replaceChildren(list.length ? addableList(list.slice(0, 10), p.id) : el('p', { class: 'muted', text: 'Tidak ada hasil.' }));
    } catch (err) {
      results.replaceChildren(errorBox(err));
    }
  };
  input.addEventListener('input', debounce(run, 400));
  if (input.value) run();
  return el('section', { class: 'section finder' },
    el('h2', { text: 'Ayo cari sesuatu untuk playlist kamu' }), input, results);
}

function addableList(tracks, pid) {
  const p = getPlaylist(pid);
  const have = new Set(p.tracks.map(keyOf));
  return el('ul', { class: 'tracks addable' }, tracks.map((t, i) => el('li', {
    class: 'track', 'data-key': keyOf(t), tabindex: '0',
    onclick: () => playContext(tracks, i, CTX.section('Rekomendasi')),
  },
  img(t.artwork),
  el('div', { class: 'meta' }, el('div', { class: 'title', text: t.title }), el('div', { class: 'artist' }, artistLink(t))),
  el('div', { class: 'album-col' }, t.albumId ? linkEl(cleanAlbum(t.album), `/album/${t.albumId}`) : ''),
  have.has(keyOf(t))
    ? el('span', { class: 'added', text: '✓ Ditambahkan' })
    : el('button', { class: 'ghost small', onclick: (e) => { e.stopPropagation(); addToPlaylist(pid, t); } }, 'Tambah'))));
}

/* ---------- Lagu yang Disukai ---------- */

function pageLiked(page) {
  const ctxL = CTX.liked();
  setPageColor(page, 'rgb(80, 56, 160)');
  page.append(pageHeader({ cover: likedCover(), kind: 'Playlist', title: 'Lagu yang Disukai', meta: [`${state.liked.length} lagu`] }));
  page.append(content(
    actionBar({
      ctxKey: 'liked:',
      onPlay: state.liked.length ? () => playContext(state.liked, 0, ctxL) : null,
      onShuffle: state.liked.length ? () => playContext(shuffled(state.liked), 0, ctxL) : null,
    }),
    state.liked.length
      ? trackList(state.liked, { context: ctxL })
      : el('div', { class: 'empty' }, el('h2', { text: 'Lagu yang kamu sukai akan muncul di sini' }),
        el('p', { class: 'muted', text: 'Simpan lagu dengan mengetuk ikon ♥.' }),
        el('a', { class: 'primary', href: '#/search' }, 'Cari lagu')),
  ));
}

/* ---------- Koleksi Kamu ---------- */

let libFilter = 'all';

function libraryItems(filter = 'all') {
  const items = [];
  if (filter === 'all' || filter === 'playlist') {
    items.push({ title: 'Lagu yang Disukai', sub: `Playlist • ${state.liked.length} lagu`, route: '/liked', ctx: 'liked:', cover: likedCover(), at: Infinity });
    for (const p of state.playlists) {
      const sub = p.role === 'collab' ? `Kolaborasi • oleh ${p.ownerName || 'teman'}` : p.role === 'viewer' ? `Playlist • oleh ${p.ownerName || 'teman'}`
        : `Playlist${p.sharedId ? ' • Dibagikan' : ''} • ${p.tracks.length} lagu`;
      items.push({ title: p.name, sub, route: `/playlist/${p.id}`, ctx: `playlist:${p.id}`, cover: mosaicCover(p), at: p.updated });
    }
  }
  if (filter === 'all' || filter === 'artist') {
    for (const a of state.followed) items.push({ title: a.name, sub: 'Artis', route: `/artist/${a.id}`, ctx: `artist:${a.id}`, cover: img(a.artwork, ''), round: true, at: a.addedAt });
  }
  if (filter === 'all' || filter === 'album') {
    for (const a of state.savedAlbums) items.push({ title: a.name, sub: `Album • ${a.artist}`, route: `/album/${a.id}`, ctx: `album:${a.id}`, cover: img(a.artwork, ''), at: a.addedAt });
  }
  return items.sort((a, b) => b.at - a.at);
}

function libraryRow(it) {
  return el('a', { class: 'lib-row', href: `#${it.route}`, 'data-ctx': it.ctx },
    el('div', { class: `lib-cover${it.round ? ' round' : ''}` }, it.cover),
    el('div', { class: 'meta' }, el('div', { class: 'title', text: it.title }), el('div', { class: 'artist', text: it.sub })));
}

function renderSidebarLibrary() {
  const box = $('#side-library');
  if (!box) return;
  box.replaceChildren(...libraryItems('all').map(libraryRow));
  refreshHighlights(box);
}

function pageLibrary(page) {
  page.classList.add('padded');
  page.append(el('div', { class: 'lib-head' },
    el('h1', { class: 'page-title', text: 'Koleksi Kamu' }),
    el('div', { class: 'lib-actions' },
      el('a', { class: 'icon big', href: '#/admin', title: 'Panel Admin', 'aria-label': 'Panel Admin', 'data-admin-only': '', hidden: '' }, '🛡'),
      el('button', { class: 'icon big install-btn', 'data-act': 'install', title: 'Install aplikasi', 'aria-label': 'Install aplikasi', hidden: '' }, '⬇'),
      el('button', { class: 'icon big account-btn', 'data-act': 'account', 'aria-label': 'Akun', hidden: '' }, el('span', { class: 'acc-icon' }, '👤')),
      el('a', { class: 'icon big', href: '#/history', title: 'Riwayat putar', 'aria-label': 'Riwayat putar' }, '🕘'),
      el('a', { class: 'icon big', href: '#/stats', title: 'Statistik kamu', 'aria-label': 'Statistik kamu' }, '📊'),
      el('button', { class: 'icon big', title: 'Pengaturan', 'aria-label': 'Pengaturan', onclick: openSettings }, '⚙'),
      el('button', { class: 'icon big', title: 'Buat atau impor playlist', 'aria-label': 'Buat atau impor playlist', onclick: (e) => newPlaylistMenu(e.currentTarget) }, '＋'))));
  page.append(el('div', { class: 'tabs' }, [['all', 'Semua'], ['playlist', 'Playlist'], ['artist', 'Artis'], ['album', 'Album']].map(([k, label]) =>
    el('button', { class: `tab${libFilter === k ? ' active' : ''}`, onclick: () => { libFilter = k; renderRoute({ keepScroll: true }); } }, label))));
  const items = libraryItems(libFilter);
  page.append(el('div', { class: 'lib-list' }, items.map(libraryRow)));
  if (libFilter === 'artist' && !items.length) page.append(el('p', { class: 'muted', text: 'Ikuti artis dari halaman artis untuk menyimpannya di sini.' }));
  if (libFilter === 'album' && !items.length) page.append(el('p', { class: 'muted', text: 'Simpan album dengan tombol ＋ di halaman album.' }));
}

/* ---------- Genre, Chart, Mix ---------- */

function pageGenre(page, id) {
  const g = GENRES.find((x) => x.id === id);
  if (!g) return navigate('/search', { replace: true });
  const ctxG = CTX.genre(g);
  setPageColor(page, g.color);
  page.append(pageHeader({ cover: gradientCover(g.name, g.color), kind: 'Genre', title: g.name, meta: ['Lagu & album terpopuler di Indonesia'] }));
  const songs = chart('id', id);
  page.append(content(
    actionBar({ ctxKey: `genre:${id}`, onPlay: () => playGenre(id), onShuffle: () => playGenre(id, true) }),
    asyncSection('Lagu populer', () => songs, (t) => trackList(t, { context: ctxG })),
    asyncSection('Album populer', () => topAlbums('id', id), (a) => albumCards(a), { hideOnEmpty: true, hideOnError: true }),
  ));
}

function pageChart(page, cc) {
  const c = CHARTS.find((x) => x.id === cc);
  if (!c) return navigate('/search', { replace: true });
  const ctxC = CTX.chart(c);
  setPageColor(page, c.color);
  page.append(pageHeader({ cover: gradientCover(c.name.replace('Top 50 ', ''), c.color, 'Top 50'), kind: 'Playlist', title: c.name, meta: ['Lagu terpopuler saat ini • diperbarui setiap hari'] }));
  page.append(content(
    actionBar({ ctxKey: `chart:${cc}`, onPlay: () => playChart(cc), onShuffle: () => playChart(cc, true) }),
    asyncSection('', () => chart(cc), (t) => trackList(t, { context: ctxC })),
  ));
}

function pageMix(page, n) {
  const head = loading(true);
  page.append(head);
  dailyMixes().then((mixes) => {
    const m = mixes.find((x) => x.n === Number(n));
    if (!m) { head.replaceWith(content(el('p', { class: 'muted', text: 'Mix belum tersedia. Putar beberapa lagu dulu.' }))); return; }
    const ctxM = CTX.mix(m);
    setPageColor(page, m.color);
    head.replaceWith(pageHeader({ cover: mixCover(m), kind: 'Playlist', title: m.name, desc: m.desc, meta: [`Dibuat untuk kamu • ${m.tracks.length} lagu`] }));
    page.append(content(
      actionBar({ ctxKey: `mix:${n}`, onPlay: () => playContext(m.tracks, 0, ctxM), onShuffle: () => playContext(shuffled(m.tracks), 0, ctxM) }),
      trackList(m.tracks, { context: ctxM }),
    ));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}

/* ---------- Antrian ---------- */

function pageQueue(page) {
  page.classList.add('padded');
  page.append(el('h1', { class: 'page-title', text: 'Antrian' }));
  if (jamActive()) {
    page.append(el('div', { class: 'info-box' }, '👥', ' Kamu sedang Dengar Bareng. Lagu yang ditambahkan masuk ke antrian bersama. ',
      el('a', { class: 'ghost', href: `#/jam/${jam.id}` }, 'Buka sesi')));
  } else if (cloud.enabled) {
    page.append(el('button', { class: 'ghost jam-start', 'data-act': 'jam' }, '👥', ' Mulai Dengar Bareng'));
  }
  if (!state.current) {
    page.append(el('p', { class: 'muted', text: 'Belum ada yang diputar.' }));
    return;
  }
  page.append(section('Sedang diputar', trackList([state.current], { numbered: false, onPlay: () => togglePlay() })));
  if (state.userQueue.length) {
    page.append(section('Berikutnya di antrian',
      trackList(state.userQueue, {
        numbered: false, onPlay: (i) => playFromUserQueue(i),
        reorder: (from, to) => moveQueueItem('user', from, to), menu: { queue: 'user' },
      }),
      { label: 'Kosongkan antrian', onclick: clearUserQueue }));
  }
  const start = state.index + 1;
  const upcoming = state.queue.slice(start, start + 100);
  const name = state.context?.name || 'antrian';
  if (upcoming.length) {
    const list = trackList(upcoming, {
      numbered: false, onPlay: (i) => playIndex(start + i),
      reorder: (from, to) => moveQueueItem('context', start + from, start + to), menu: { queue: 'context', offset: start },
    });
    for (const li of $$('.track', list)) li.classList.toggle('smart', state.smartKeys.has(li.dataset.key));
    page.append(section(`Berikutnya dari: ${name}`, list));
    if (state.smartKeys.size && state.shuffle && state.smartShuffle) {
      page.append(el('p', { class: 'muted small', text: '✨ Acak Pintar aktif: lagu bertanda ✨ adalah saran yang mirip dengan isi antrian ini.' }));
    }
  } else if (state.autoplay) {
    page.append(el('p', { class: 'muted', text: 'Putar otomatis aktif: lagu serupa akan diputar setelah antrian habis.' }));
  }
}

/* ---------- Lirik ---------- */

function pageLyrics(page) {
  page.classList.add('lyrics-page');
  const t = state.current;
  setPageColor(page, dominantColor(t?.artwork));
  const box = el('div', { class: 'lyrics-wrap' });
  page.append(el('div', { class: 'lyrics-head' },
    t ? img(t.artwork) : null,
    el('div', { class: 'meta' }, el('div', { class: 'title', text: t ? t.title : 'Lirik' }), t ? el('div', { class: 'artist' }, artistLink(t)) : null),
    t && t.source !== 'radio' ? el('button', { class: 'ghost lyr-share-btn', onclick: () => startLyricPick(box) }, '↗', ' Bagikan lirik') : null,
    t && t.source !== 'radio' ? el('button', { class: 'ghost karaoke-btn', 'data-act': 'karaoke' }, '🎙', ' Mode Karaoke') : null), box);
  mountLyrics(box);
}

/* ---------- Statistik (ala Wrapped) ---------- */

let statsDays = 28;

function pageStats(page) {
  page.classList.add('padded');
  page.append(el('h1', { class: 'page-title', text: 'Statistik kamu' }));
  page.append(el('div', { class: 'tabs' }, [[28, '4 minggu terakhir'], [182, '6 bulan terakhir'], [0, 'Sepanjang waktu']].map(([d, label]) =>
    el('button', { class: `tab${statsDays === d ? ' active' : ''}`, onclick: () => { statsDays = d; renderRoute({ keepScroll: true }); } }, label))));
  flushPlays();
  const bs = badgeSummary();
  page.append(el('a', { class: 'badge-cta', href: '#/badges' },
    el('span', { class: 'no-ic', text: '🏅' }),
    el('div', {}, el('b', { text: `Pencapaian ${bs.have}/${bs.total}` }),
      el('small', { text: bs.streak ? `🔥 ${bs.streak} hari beruntun • lihat semua lencana` : 'Kumpulkan lencana dari kebiasaan mendengarkanmu' })),
    el('span', { class: 'chev', text: '›' })));
  const s = statsFor(statsDays);
  if (!s.plays) {
    page.append(el('div', { class: 'empty' }, el('h2', { text: 'Belum ada data' }),
      el('p', { class: 'muted', text: 'Lagu dihitung setelah didengarkan minimal 30 detik. Putar beberapa lagu dulu ya!' })));
    return;
  }
  const topA = s.topArtists[0];
  const topT = s.topTracks[0];
  page.append(el('button', { class: 'wrapped-cta', 'data-act': 'wrapped' },
    el('span', { class: 'wc-icon', text: '▶' }), el('div', {}, el('b', { text: 'Putar Wrapped kamu' }), el('small', { text: 'Cerita perjalanan musikmu, bisa dibagikan ke IG Story/WA' }))));
  const shareText = `${Math.round(s.sec / 60)} menit mendengarkan musik di ${brandName()}. Artis teratas: ${topA?.name}. Lagu teratas: ${topT?.track.title} — ${topT?.track.artist}.`;
  const wrapped = el('div', { class: 'wrapped' },
    el('div', { class: 'w-big' }, el('b', { text: Math.round(s.sec / 60).toLocaleString('id-ID') }), ' menit mendengarkan'),
    el('div', { class: 'w-grid' },
      el('div', {}, el('small', { text: 'Lagu diputar' }), el('b', { text: s.plays.toLocaleString('id-ID') })),
      el('div', {}, el('small', { text: 'Artis berbeda' }), el('b', { text: String(s.topArtists.length) })),
      el('div', {}, el('small', { text: 'Artis teratas' }), el('b', { text: topA?.name || '-' })),
      el('div', {}, el('small', { text: 'Lagu teratas' }), el('b', { text: topT?.track.title || '-' }))),
    el('button', { class: 'ghost', onclick: () => shareLink(shareText, '') }, 'Bagikan'));
  page.append(wrapped);
  page.append(section('Artis teratas', cardRow(s.topArtists.slice(0, 10).map((a) => card({
    art: img(a.artwork, ''), title: a.name, subtitle: `${a.count}× diputar • ${fmtTotal(a.sec)}`, round: true,
    onclick: () => (a.id ? navigate(`/artist/${a.id}`) : null),
  })))));
  const tracks = s.topTracks.slice(0, 20).map((x) => x.track);
  page.append(section('Lagu teratas', trackList(tracks, { context: CTX.section('Lagu teratas kamu'), showAlbum: false })));
  $$('.tracks .track', page).forEach((li, i) => {
    const d = li.querySelector('.dur');
    if (d && s.topTracks[i]) d.textContent = `${s.topTracks[i].count}×`;
  });
}
