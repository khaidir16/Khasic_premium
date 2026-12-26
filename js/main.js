'use strict';
/* Inisialisasi: pencarian + saran, bar pemutar, pengaturan, pintasan keyboard */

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
    if (looksLikeLyric(q) && state.keys.youtube) items.push({ type: 'lyrics', q });
    if (q.length >= 2) {
      const songs = await searchCatalog(q).catch(() => []);
      if (token !== suggestToken) return;
      items.push(...artistsFrom(songs).slice(0, 3).map((a) => ({ type: 'artist', artist: a })));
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
    let parts;
    if (it.type === 'recent') {
      parts = [el('span', { class: 'sug-icon', text: '🕘' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: it.q })),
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
      parts = [el('span', { class: 'sug-icon', text: '🔍' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: it.q }))];
    } else if (it.type === 'ytlink') {
      parts = [el('span', { class: 'sug-icon', text: '▶' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: 'Putar link YouTube ini' }))];
    } else if (it.type === 'lyrics') {
      parts = [el('span', { class: 'sug-icon', text: '🎙' }), el('div', { class: 'meta' }, el('div', { class: 'title', text: `Cari di lirik: "${it.q}"` }), el('div', { class: 'artist', text: 'Temukan lagu dari potongan liriknya' }))];
    } else if (it.type === 'artist') {
      parts = [img(it.artist.artwork, 'art round'), el('div', { class: 'meta' },
        el('div', { class: 'title', text: it.artist.name }), el('div', { class: 'artist', text: 'Artis' }))];
    } else {
      parts = [img(it.track.artwork), el('div', { class: 'meta' },
        el('div', { class: 'title', text: it.track.title }), el('div', { class: 'artist', text: `Lagu · ${it.track.artist}` }))];
    }
    box.append(el('li', {
      class: `sug${i === suggestActive ? ' active' : ''}`, role: 'option', id: `sug-${i}`,
      'aria-selected': String(i === suggestActive), onclick: () => chooseSuggest(i),
    }, parts));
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
  } else if (it.type === 'lyrics') {
    state.filter = 'lyrics';
    commitSearch(it.q);
  } else if (it.type === 'artist') {
    addRecent(q);
    navigate(`/artist/${it.artist.id}`);
  } else if (it.type === 'song') {
    addRecent(q);
    playContext(it.list, it.i, CTX.search(q));
  }
  input().blur();
}

function goSearch(q) {
  const f = state.filter !== 'all' && q ? `&f=${state.filter}` : '';
  const path = q ? `/search?q=${encodeURIComponent(q)}${f}` : '/search';
  if (state.route.path === '/search') {
    if (state.route.full !== path) navigate(path, { replace: true });
  } else {
    navigate(path);
  }
}

const liveSearch = debounce(() => {
  const q = input().value.trim();
  if (parseYouTubeId(q)) return;
  if (q.length >= 2) goSearch(q);
  else if (!q && state.route.path === '/search') goSearch('');
}, 350);

async function commitSearch(raw) {
  liveSearch.cancel();
  const q = raw.trim();
  const ytId = parseYouTubeId(q);
  if (ytId) {
    input().value = '';
    toast('Memuat link YouTube…');
    const track = await youtubeFromId(ytId);
    playContext([track], 0, CTX.section('Link YouTube'));
    toast(`Memutar: ${track.title}`);
    return;
  }
  addRecent(q);
  if (state.filter === 'youtube') state.ytQuery = q;
  goSearch(q);
}

function submitSearch() {
  if (suggestActive >= 0) return chooseSuggest(suggestActive);
  closeSuggest();
  commitSearch(input().value);
  input().blur();
}

// Isi kotak pencarian mengikuti URL (mis. saat tombol Kembali ditekan)
function syncSearchInput() {
  const inp = input();
  if (state.route.path === '/search') {
    const q = state.route.params.get('q') || '';
    if (document.activeElement !== inp && inp.value.trim() !== q) inp.value = q;
  } else if (document.activeElement !== inp) {
    inp.value = '';
  }
}

const updateSuggestDebounced = debounce(updateSuggest, 350);

function setupSearch() {
  const inp = input();
  inp.addEventListener('input', () => { liveSearch(); updateSuggestDebounced(); });
  inp.addEventListener('focus', () => {
    updateSuggest();
    if (isMobile() && state.route.path !== '/search') navigate('/search');
  });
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

/* ---------- Bar pemutar & navigasi ---------- */

function updateNowPlaying() {
  const t = state.current;
  $('#bar-art').src = artUrl(t?.artwork, 160) || PLACEHOLDER_ART;
  $('#bar-title').textContent = t ? t.title : 'Belum ada lagu';
  const sub = $('#bar-artist');
  if (t) {
    const via = playbackLabel();
    sub.replaceChildren(...[artistLink(t), via ? el('span', { class: 'via', text: ` · ${via}` }) : null].filter(Boolean));
  } else {
    sub.textContent = 'Ketik judul lagu untuk mulai';
  }
  for (const b of $$('[data-act=like]')) {
    b.classList.toggle('on', !!t && isLiked(t));
    b.disabled = !t;
  }
  document.body.classList.toggle('has-track', !!t);
  document.title = t ? `${t.title} • ${brandName()}` : brandName();
  if (npOpen) {
    $('#np-source').textContent = playbackLabel();
    $('#np-big-like').classList.toggle('on', !!t && isLiked(t));
  }
}

function updateNavActive() {
  const p = state.route.path;
  const section = p === '/' ? 'home' : p.startsWith('/radio') ? 'radio' : p === '/search' || p.startsWith('/genre') || p.startsWith('/chart') ? 'search'
    : p === '/library' ? 'library' : '';
  for (const a of $$('[data-nav]')) a.classList.toggle('active', a.dataset.nav === section);
  for (const b of $$('[data-act=lyrics]')) b.classList.toggle('on', p === '/lyrics');
  for (const b of $$('[data-act=queue]')) b.classList.toggle('on', p === '/queue');
}

function toggleRoute(path) {
  if (state.route.path === path) history.back();
  else closeNowPlaying(path);
}

const ACTIONS = {
  play: () => togglePlay(),
  next: () => next(false),
  prev: () => prev(),
  shuffle: () => toggleShuffle(),
  repeat: () => cycleRepeat(),
  like: () => state.current && toggleLike(state.current),
  lyrics: () => toggleRoute('/lyrics'),
  'np-lyrics': () => $('#np-lyrics').scrollIntoView({ behavior: 'smooth', block: 'start' }),
  queue: () => toggleRoute('/queue'),
  sleep: (e, b) => openSleepMenu(b),
  share: () => state.current && shareTrack(state.current),
  mute: () => toggleMute(),
  'np-open': () => openNowPlaying(),
  'np-close': () => closeNowPlaying(),
  'np-more': (e, b) => state.current && openTrackMenu(state.current, b, {}),
  settings: () => openSettings(),
  'new-playlist': (e, b) => newPlaylistMenu(b),
  back: () => history.back(),
  forward: () => history.forward(),
  account: () => closeNowPlaying('/me'),
  signin: () => signIn(),
  'qr-login': () => openQrLogin(),
  'lyric-share': () => startLyricPick($('#np-lyrics-body')),
  'switch-account': () => signOut().then(() => signIn()),
  install: () => installApp(),
  'close-dialog': (e, b) => b.closest('dialog')?.close(),
  voice: () => voiceSearch(),
  karaoke: () => openKaraoke(),
  'karaoke-close': () => closeKaraoke(),
  'story-close': () => closeWrapped(),
  wrapped: () => openWrapped(),
  jam: () => (jamActive() ? navigate(`/jam/${jam.id}`) : startJam()),
  devices: () => openDevices(),
  'video-size': () => setVideoSize(state.videoSize === 'large' ? 'small' : 'large'),
};

/* ---------- Install sebagai aplikasi (PWA) ---------- */

let deferredInstall = null;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/i.test(navigator.userAgent);
// Bisa di-install: PWA (Chrome/Edge), iPhone/iPad (Tambahkan ke Layar Utama), atau Android (APK)
const canInstall = () => !isStandalone() && (!!deferredInstall || isIOS() || isAndroid());

function updateInstallUI() {
  const can = canInstall();
  for (const b of $$('[data-act=install]')) b.hidden = !can;
}

function installCard({ force = false } = {}) {
  if (!canInstall()) return null;
  if (!force && Date.now() - store.get('installCardHidden', 0) < 3 * 86400e3) return null;
  const desc = isIOS() ? 'Tambahkan ke Layar Utama: punya ikon sendiri & terbuka layar penuh tanpa bilah browser.'
    : isAndroid() && !deferredInstall ? 'Pasang aplikasi Android MusikKu (gratis, ±4 MB).'
      : 'Buka seperti aplikasi: punya ikon sendiri & terbuka layar penuh.';
  const box = el('div', { class: 'install-card' },
    el('img', { src: 'icons/logo.svg', alt: '' }),
    el('div', { class: 'meta' }, el('b', { text: `Install ${brandName()} di HP kamu` }), el('small', { text: desc })),
    el('button', { class: 'primary small', 'data-act': 'install' }, '⬇', ' Install'),
    force ? null : el('button', {
      class: 'icon', title: 'Nanti saja', 'aria-label': 'Sembunyikan',
      onclick: () => { store.set('installCardHidden', Date.now()); box.remove(); },
    }, '✕'));
  return box;
}

async function installApp() {
  if (deferredInstall) {
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    if (outcome === 'accepted') toast('MusikKu sedang di-install…');
    deferredInstall = null;
    updateInstallUI();
  } else if (isIOS()) {
    $('#dlg-install').showModal();
  } else if (/Android/.test(navigator.userAgent)) {
    location.href = 'https://github.com/khaidir16/Khasic_premium/raw/release-apk/MusikKu.apk';
    toast('Mengunduh MusikKu.apk… buka file setelah selesai untuk memasang.');
  } else {
    toast('Buka menu browser (⋮) lalu pilih "Install aplikasi" / "Tambahkan ke layar utama".');
  }
}

function setupPwa() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    const had = canInstall();
    deferredInstall = e;
    updateInstallUI();
    // Render ulang juga bila kartu install sudah tampil (di Android teksnya berganti dari APK ke install PWA)
    if ((!had || $('.install-card')) && ['home', 'me', 'u'].includes(routeName())) renderRoute({ keepScroll: true });
  });
  addEventListener('appinstalled', () => {
    deferredInstall = null;
    updateInstallUI();
    toast('MusikKu berhasil di-install 🎉');
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    afterLoad(() => navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW', err)));
  }
  updateInstallUI();
}

function updatePushUI() {
  const st = $('#push-status');
  const btn = $('#push-btn');
  if (!st) return;
  const ok = cloud.enabled && pushSupported();
  btn.hidden = !ok;
  if (!cloud.enabled) st.textContent = 'Butuh Firebase';
  else if (!pushSupported()) st.textContent = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'Install ke Layar Utama dulu (iOS 16.4+)' : 'Tidak didukung browser ini';
  else if (Notification.permission === 'denied') { st.textContent = 'Diblokir di pengaturan browser'; btn.hidden = true; }
  else st.textContent = pushEnabled() ? 'Aktif di perangkat ini' : 'Belum aktif';
  btn.textContent = pushEnabled() ? 'Matikan' : 'Aktifkan';
}

/* ---------- Tema & warna aksen ---------- */

const ACCENTS = ['#1ed760', '#19b4c9', '#3d91f4', '#7c5cff', '#ff4f8b', '#ff5a36', '#ff8a00', '#ffd23f'];
const prefersLight = matchMedia('(prefers-color-scheme: light)');
const themePreview = { theme: null, accent: null }; // pilihan sementara saat Pengaturan terbuka

// Warna aksen pengguna menimpa warna aplikasi yang diatur admin
function appAccent() {
  return typeof rc !== 'undefined' && isHex(rc.accent) ? rc.accent : RC_DEFAULT.accent;
}

function applyAccent() {
  const a = themePreview.accent ?? state.accent;
  document.documentElement.style.setProperty('--accent', a || appAccent());
}

function applyTheme() {
  let t = themePreview.theme ?? state.theme;
  if (t === 'auto') t = prefersLight.matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  $('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#ffffff' : '#121212');
  applyAccent();
}

function renderAccentRow() {
  const cur = themePreview.accent ?? state.accent;
  $('#accent-row').replaceChildren(...['', ...ACCENTS].map((c) => el('button', {
    type: 'button', role: 'radio', 'aria-checked': String(cur === c), class: `accent-dot${c ? '' : ' auto'}${cur === c ? ' on' : ''}`,
    style: c ? { '--c': c } : null, title: c ? c : 'Warna aplikasi', 'aria-label': c ? `Warna ${c}` : 'Warna aplikasi',
    onclick: () => { themePreview.accent = c; applyAccent(); renderAccentRow(); },
  })));
}

function openSettings() {
  // Kunci API hanya terlihat & bisa diubah oleh admin/superadmin
  const admin = !!cloud.isAdmin;
  $('#opt-keys').hidden = !admin;
  $('#key-youtube').value = admin ? state.keys.youtube : '';
  $('#key-jamendo').value = admin ? state.keys.jamendo : '';
  $('#opt-background').checked = state.backgroundAudio;
  $('#opt-screen').disabled = !navigator.wakeLock?.request;
  $('#opt-screen').checked = !$('#opt-screen').disabled && state.keepScreenOn;
  updateScreenNote();
  $('#opt-autoplay').checked = state.autoplay;
  $('#opt-activity').checked = state.shareActivity;
  for (const r of $$('input[name=opt-video]')) r.checked = r.value === state.videoSize;
  for (const r of $$('input[name=opt-lang]')) r.checked = r.value === LANG;
  for (const r of $$('input[name=opt-fade]')) r.checked = Number(r.value) === state.fadeSec;
  $('#fade-ios-note').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  for (const r of $$('input[name=opt-theme]')) r.checked = r.value === state.theme;
  themePreview.theme = null;
  themePreview.accent = null;
  renderAccentRow();
  updatePushUI();
  $('#settings').returnValue = ''; // Esc tidak mengubah returnValue: reset agar tidak dianggap "Simpan"
  $('#settings').showModal();
}

/* ---------- Inisialisasi ---------- */

// Jalankan setelah event load halaman (maks. menunggu `maxWait` ms). Pekerjaan berat yang tidak dibutuhkan
// untuk tampilan pertama ditunda agar halaman cepat "selesai dimuat" (Safari iPhone menunggu ini saat
// "Tambahkan ke Layar Utama").
function afterLoad(fn, maxWait = Infinity) {
  let done = false;
  const run = () => { if (!done) { done = true; setTimeout(fn, 0); } };
  if (document.readyState === 'complete') return run();
  addEventListener('load', run, { once: true });
  if (maxWait !== Infinity) setTimeout(run, maxWait);
}

function init() {
  applyTheme();
  watchIcons();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    e.stopPropagation();
    ACTIONS[b.dataset.act]?.(e, b);
  });

  $('#menu-layer').addEventListener('click', (e) => { if (e.target.id === 'menu-layer') closeMenu(); });
  $('#menu-layer').addEventListener('contextmenu', (e) => { e.preventDefault(); closeMenu(); });

  for (const r of $$('input[name=opt-theme]')) r.addEventListener('change', () => { themePreview.theme = r.value; applyTheme(); });
  prefersLight.addEventListener?.('change', applyTheme);
  $('#settings').addEventListener('close', () => {
    const saved = $('#settings').returnValue === 'save';
    if (saved) {
      if (themePreview.theme) state.theme = themePreview.theme;
      if (themePreview.accent !== null) state.accent = themePreview.accent;
      store.set('theme', state.theme);
      store.set('accent', state.accent);
    }
    themePreview.theme = null;
    themePreview.accent = null;
    applyTheme();
    if (!saved) return;
    if (cloud.isAdmin) {
      state.keys.youtube = $('#key-youtube').value.trim();
      state.keys.jamendo = $('#key-jamendo').value.trim();
      store.set('ytKey', state.keys.youtube);
      store.set('jamendoId', state.keys.jamendo);
    }
    state.backgroundAudio = $('#opt-background').checked;
    store.set('backgroundAudio', state.backgroundAudio);
    if (!$('#opt-screen').disabled) {
      state.keepScreenOn = $('#opt-screen').checked;
      store.set('keepScreenOn', state.keepScreenOn);
    }
    syncScreenLock();
    updateBackgroundPlayback();
    if (npOpen) updateSpotifyLink();
    state.autoplay = $('#opt-autoplay').checked;
    setVideoSize($('input[name=opt-video]:checked')?.value || state.videoSize);
    setFade(Number($('input[name=opt-fade]:checked')?.value ?? state.fadeSec));
    if ($('#opt-activity').checked !== state.shareActivity) setShareActivity($('#opt-activity').checked);
    store.set('autoplay', state.autoplay);
    for (const k of [...cache.keys()]) if (k.startsWith('jamendo|') || k.startsWith('yt|')) cache.delete(k);
    toast('Pengaturan disimpan');
    renderRoute({ keepScroll: true });
    setLang($('input[name=opt-lang]:checked')?.value || LANG);
  });

  setupSearch();
  setupImport();
  setupConnect();
  setTimeout(() => checkBadges({ silent: true }), 2500);
  setupShareCard();

  for (const s of $$('.seek-input')) {
    s.addEventListener('input', () => { seeking.add(s); tick(); });
    s.addEventListener('change', () => {
      seek((s.value / 1000) * getDuration());
      seeking.delete(s);
    });
  }
  const volEl = $('#volume');
  volEl.value = state.volume;
  volEl.addEventListener('input', () => setVolume(Number(volEl.value)));
  setVolume(state.volume);

  // Mini-player di HP: ketuk untuk membuka layar Sedang Diputar
  $('.now').addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    if (isMobile() || e.target.closest('#bar-art')) openNowPlaying();
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog')) return;
    if (e.key === 'Escape') {
      if (!$('#menu-layer').hidden) closeMenu();
      else if (karaokeOpen) closeKaraoke();
      else if (npOpen) closeNowPlaying();
    } else if (e.key === '/') {
      e.preventDefault();
      input().focus();
    } else if (e.code === 'Space' && !e.target.closest('button, a, [tabindex]')) {
      e.preventDefault();
      togglePlay();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') {
      e.preventDefault();
      next(false);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') {
      e.preventDefault();
      prev();
    }
  });

  setupMediaSession();
  $('#spotify-open').addEventListener('click', pauseForSpotify);
  $('#spotify-edit').addEventListener('click', () => editSpotifyLink(state.current));
  $('#np-youtube').addEventListener('click', (e) => {
    if (!isYouTube()) return e.preventDefault();
    const url = new URL(e.currentTarget.href);
    url.searchParams.set('t', `${Math.floor(getTime())}s`);
    e.currentTarget.href = url.href;
    pausePlayback();
  });

  addEventListener('resize', positionYouTube);
  $('.main').addEventListener('scroll', (e) => e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollTop > 40), { passive: true });
  $('#np').addEventListener('scroll', positionYouTube, { passive: true });
  addEventListener('hashchange', () => {
    handleAuthReturn();
    renderRoute();
  });
  // Saat aplikasi ditutup/ditinggal: simpan & kirim riwayat (lama didengar lagu terakhir)
  const flushAll = () => { flushPlays(); schedulePushHistory.cancel(); pushHistory().catch(() => {}); };
  addEventListener('pagehide', () => { releaseScreenLock(); flushAll(); });
  addEventListener('pageshow', syncScreenLock);
  document.addEventListener('visibilitychange', () => {
    syncScreenLock();
    updateBackgroundPlayback();
    if (document.hidden) flushAll();
  });

  on('track', () => {
    publishNowPlaying();
    dominantColor(state.current?.artwork).then((c) => document.body.style.setProperty('--mini', c));
    updateNowPlaying();
    refreshHighlights();
    updateMediaSession();
    renderNowPlaying();
    refreshLyricViews();
    if (['queue', 'history'].includes(routeName())) renderRoute({ keepScroll: true });
    if (routeName() === 'lyrics') setPageColor($('#page'), dominantColor(state.current?.artwork));
  });
  on('playstate', () => {
    syncScreenLock();
    publishNowPlaying();
  });
  let jamSig = '';
  on('jam', () => {
    const d = jam.data || {};
    const sig = JSON.stringify([Object.keys(d.members || {}), (d.queue || []).map(keyOf), d.now?.track && keyOf(d.now.track)]);
    if (sig !== jamSig) { jamSig = sig; if (routeName() === 'jam') renderRoute({ keepScroll: true }); }
  });
  on('friends', () => { for (const box of $$('.activity-box')) box.replaceChildren(activityList()); });
  on('shared', () => {
    const p = routeName() === 'playlist' && getPlaylist(state.route.path.split('/')[2]);
    if (p?.sharedId) renderRoute({ keepScroll: true });
  });
  on('playback', () => {
    updateNowPlaying();
    if (npOpen) updateSpotifyLink();
    positionYouTube();
    refreshLyricViews();
  });
  on('queue', () => { if (routeName() === 'queue') renderRoute({ keepScroll: true }); });
  on('history', () => { if (routeName() === 'history') renderRoute({ keepScroll: true }); });
  on('account', () => {
    updateAccountUI();
    updateMaintenance();
    if (['library', 'admin', 'featured', 'me', 'u', 'friends'].includes(routeName())) renderRoute({ keepScroll: true });
  });
  on('config', () => {
    updateNowPlaying();
    if (['home', 'search'].includes(routeName())) renderRoute({ keepScroll: true });
  });
  on('featured', () => {
    if (['home', 'featured'].includes(routeName()) || state.route.path === '/admin/editor') renderRoute({ keepScroll: true });
  });
  on('library', () => {
    scheduleBadgeCheck();
    schedulePush();
    watchFriends();
    watchSharedPlaylists();
    pushShared();
    renderSidebarLibrary();
    updateNowPlaying();
    if (['playlist', 'liked', 'library'].includes(routeName())) renderRoute({ keepScroll: true });
    else refreshHighlights();
  });

  // Pulihkan antrian terakhir (tanpa autoplay)
  if (!state.current && state.queue[state.index]) state.current = state.queue[state.index];
  if (state.current) dominantColor(state.current.artwork).then((c) => document.body.style.setProperty('--mini', c));
  updateNowPlaying();
  updateModeButtons();
  updateSleepUI();
  updateVideoSizeUI();
  renderSidebarLibrary();
  handleAuthReturn();
  renderRoute();

  setupPwa();
  $('#push-btn').addEventListener('click', () => (pushEnabled() ? disablePush() : enablePush()));
  on('push', updatePushUI);
  setTimeout(refreshPushToken, 5000);
  setupStory();
  if (!SpeechRec) $('#mic-btn')?.remove();
  updateAccountUI();
  afterLoad(initCloud, 5000);
  // Siapkan player YouTube saat pengguna mulai berinteraksi (biasanya sebelum memilih lagu)
  const warmYouTube = () => {
    for (const ev of ['pointerdown', 'keydown']) removeEventListener(ev, warmYouTube, true);
    afterLoad(() => { if (state.keys.youtube) loadYouTubeApi(); });
  };
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, warmYouTube, true);
  setInterval(tick, 250);
}

init();
