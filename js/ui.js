'use strict';
/* Komponen tampilan: baris lagu, kartu, header halaman, menu ⋯, geser-urutkan, dialog, bagikan */

/* ---------- Navigasi ---------- */

function navigate(path, { replace = false } = {}) {
  closeMenu();
  if (replace) {
    history.replaceState(history.state, '', `#${path}`);
    renderRoute();
  } else if (location.hash.slice(1) === path) {
    renderRoute();
  } else {
    location.hash = path;
  }
}

function linkEl(text, path, cls = 'link') {
  return el('a', {
    class: cls, href: `#${path}`,
    onclick: (e) => { e.stopPropagation(); e.preventDefault(); closeNowPlaying(path); },
  }, text);
}

function artistLink(t) {
  return t.artistId ? linkEl(t.artist, `/artist/${t.artistId}`) : el('span', { text: t.artist });
}

const ctxKeyOf = (ctx) => (ctx ? `${ctx.type}:${ctx.id || ''}` : '');
const isCtxPlaying = (ctxKey) => !!state.current && ctxKeyOf(state.context) === ctxKey && !state.fromUserQueue;

// Tombol putar konteks: jika konteks ini sedang diputar -> jeda/lanjut, jika tidak -> mulai
function ctxPlay(ctxKey, start) {
  return (e) => {
    e?.stopPropagation?.();
    if (isCtxPlaying(ctxKey)) togglePlay();
    else start();
  };
}

/* ---------- Daftar lagu ---------- */

function trackList(tracks, opts = {}) {
  const {
    context = null, numbered = true, showArt = true, showAlbum = true,
    numberOf = null, onPlay = null, reorder = null, menu = {}, compact = false, detail = null,
  } = opts;
  const ul = el('ul', { class: `tracks${showAlbum ? ' with-album' : ''}${compact ? ' compact' : ''}` });
  tracks.forEach((t, i) => {
    const play = () => (onPlay ? onPlay(i) : playContext(tracks, i, context));
    const menuOpts = { ...menu, index: i + (menu.offset || 0) };
    const li = el('li', {
      class: 'track', tabindex: '0', onclick: play,
      onkeydown: (e) => { if (e.key === 'Enter') play(); },
      oncontextmenu: (e) => { e.preventDefault(); openTrackMenu(t, e, menuOpts); },
    },
    reorder ? el('span', { class: 'grip', title: 'Geser untuk mengubah urutan', 'aria-hidden': 'true' }, '⠿') : null,
    numbered ? el('span', { class: 'num', text: String(numberOf ? numberOf(t, i) : i + 1) }) : null,
    showArt ? img(t.artwork) : null,
    el('div', { class: 'meta' },
      el('div', { class: 'title', text: t.title }),
      el('div', { class: 'artist' },
        t.explicit ? el('span', { class: 'explicit', title: 'Eksplisit', text: 'E' }) : null,
        t.source !== 'catalog' ? el('span', { class: `badge ${t.source}`, text: SOURCE_LABEL[t.source] }) : null,
        artistLink(t),
        // Di HP kolom album disembunyikan, jadi nama album ikut di baris artis
        showAlbum && t.album && cleanAlbum(t.album).toLowerCase() !== (t.title || '').toLowerCase()
          ? el('span', { class: 'album-inline', text: ` • ${cleanAlbum(t.album)}` }) : null)),
    showAlbum
      ? el('div', { class: 'album-col' }, t.albumId ? linkEl(cleanAlbum(t.album), `/album/${t.albumId}`) : el('span', { text: t.album || '' }))
      : null,
    el('button', {
      class: 'icon fav', title: 'Simpan ke Lagu yang Disukai', 'aria-label': 'Suka',
      onclick: (e) => { e.stopPropagation(); toggleLike(t); },
    }, '♥'),
    el('span', { class: 'dur', text: detail ? detail(t, i) : t.duration ? fmt(t.duration) : '' }),
    el('button', {
      class: 'icon more', title: 'Opsi lainnya', 'aria-label': `Opsi untuk ${t.title}`,
      onclick: (e) => { e.stopPropagation(); openTrackMenu(t, e.currentTarget, menuOpts); },
    }, '⋯'));
    li.dataset.key = keyOf(t);
    li.dataset.i = String(i);
    ul.append(li);
  });
  if (reorder) enableReorder(ul, reorder);
  refreshHighlights(ul);
  return ul;
}

/* ---------- Kartu ---------- */

function card({ art, title, subtitle, onclick, onplay, round = false, key, ctx, cls = '' }) {
  const c = el('div', {
    class: `card${round ? ' round' : ''} ${cls}`, tabindex: '0', role: 'button', onclick,
    onkeydown: (e) => { if (e.key === 'Enter') onclick(); },
  },
  el('div', { class: 'card-art' }, art,
    onplay ? el('button', { class: 'fab', 'aria-label': `Putar ${title}`, 'data-ctx-play': ctx || null, onclick: onplay }, '▶') : null),
  el('div', { class: 'title', text: title }),
  subtitle ? el('div', { class: 'artist', text: subtitle }) : null);
  if (key) c.dataset.key = key;
  if (ctx) c.dataset.ctx = ctx;
  return c;
}

const cardRow = (cards, wrap = false) => el('div', { class: wrap ? 'cards wrap' : 'cards' }, cards);

function trackCards(tracks, context, { wrap = false } = {}) {
  return cardRow(tracks.map((t, i) => card({
    art: img(t.artwork, ''),
    title: t.title,
    subtitle: t.source === 'catalog' ? t.artist : `${t.artist} · ${SOURCE_LABEL[t.source]}`,
    onclick: () => playContext(tracks, i, context),
    onplay: (e) => { e.stopPropagation(); playContext(tracks, i, context); },
    key: keyOf(t),
  })), wrap);
}

function albumCards(albums, { wrap = false, showYear = false } = {}) {
  return cardRow(albums.map((a) => card({
    art: img(a.artwork, ''),
    title: a.name,
    subtitle: showYear ? [a.year, a.type].filter(Boolean).join(' · ') : a.artist,
    onclick: () => navigate(`/album/${a.id}`),
    onplay: ctxPlay(`album:${a.id}`, () => playAlbum(a.id)),
    ctx: `album:${a.id}`,
  })), wrap);
}

function artistCards(artists, { wrap = false } = {}) {
  return cardRow(artists.map((a) => card({
    art: img(a.artwork, ''),
    title: a.name,
    subtitle: 'Artis',
    round: true,
    onclick: () => navigate(`/artist/${a.id}`),
    onplay: ctxPlay(`artist:${a.id}`, () => playArtist(a.id)),
    ctx: `artist:${a.id}`,
  })), wrap);
}

/* ---------- Sampul buatan ---------- */

function gradientCover(label, color, small = '') {
  return el('div', { class: 'gcover', style: { background: `linear-gradient(135deg, ${color}, #121212 130%)` } },
    small ? el('small', { text: small }) : null, el('span', { text: label }));
}

const likedCover = () => el('div', { class: 'gcover liked' }, el('span', { class: 'heart', text: '♥' }));

function mosaicCover(p) {
  const arts = playlistArtworks(p);
  if (arts.length >= 4) return el('div', { class: 'mosaic' }, arts.map((a) => img(a, '')));
  if (arts.length) return img(arts[0], '');
  return el('div', { class: 'gcover empty' }, el('span', { text: '♪' }));
}

function mixCover(mix) {
  return el('div', { class: 'mixcover', style: { '--mix': mix.color } },
    img(mix.artwork, ''), el('span', { class: 'mix-band', text: mix.name }));
}

/* ---------- Header halaman (warna dinamis) ---------- */

function pageHeader({ cover, kind, title, meta = [], desc, round = false }) {
  return el('header', { class: 'page-header' },
    el('div', { class: `ph-cover${round ? ' round' : ''}` }, cover),
    el('div', { class: 'ph-text' },
      kind ? el('div', { class: 'ph-kind', text: kind }) : null,
      el('h1', { class: 'ph-title', text: title }),
      desc ? el('div', { class: 'ph-desc', text: desc }) : null,
      el('div', { class: 'ph-meta' }, meta)));
}

function setPageColor(page, color) {
  Promise.resolve(color).then((c) => {
    if (!page.isConnected) return;
    page.style.setProperty('--hdr', c || DEFAULT_COLOR);
    $('.main').style.setProperty('--hdr', c || DEFAULT_COLOR);
  });
}

function actionBar({ ctxKey, onPlay, onShuffle, extra = [] }) {
  return el('div', { class: 'action-bar' },
    onPlay ? el('button', { class: 'fab big', 'aria-label': 'Putar', 'data-ctx-play': ctxKey, onclick: ctxPlay(ctxKey, onPlay) }, '▶') : null,
    onShuffle ? el('button', { class: 'icon big', title: 'Putar acak', 'aria-label': 'Putar acak', onclick: onShuffle }, '🔀') : null,
    extra);
}

function sectionHead(title, more) {
  return el('div', { class: 'section-head' },
    el('h2', { text: title }),
    more ? el('button', { class: 'link-btn', onclick: more.onclick }, more.label || 'Tampilkan semua') : null);
}

function errorBox(err) {
  const box = el('div', { class: 'error-box', text: err.message || String(err) });
  if (err.needKey) box.append(el('button', { class: 'ghost', onclick: openSettings }, 'Buka Pengaturan'));
  return box;
}

const loading = (tall) => el('div', { class: tall ? 'skeleton tall' : 'skeleton' });

// Section yang diisi secara asinkron agar halaman langsung tampil.
// lazy: data baru dimuat saat seksi hampir terlihat (Beranda panjang tetap cepat & hemat permintaan)
function whenNearView(node, fn) {
  const root = $('.main');
  if (!('IntersectionObserver' in window) || !root) return Promise.resolve().then(fn);
  return new Promise((resolve, reject) => {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      Promise.resolve().then(fn).then(resolve, reject);
    }, { root, rootMargin: '0px 0px 900px 0px' });
    io.observe(node);
  });
}

function asyncSection(title, loader, render, { hideOnEmpty = false, hideOnError = false, more, tall = false, lazy = false } = {}) {
  const body = el('div', {}, loading(tall));
  const sec = el('section', { class: 'section' }, title ? sectionHead(title, more) : null, body);
  (lazy ? whenNearView(sec, loader) : Promise.resolve().then(loader)).then((data) => {
    if (hideOnEmpty && (!data || !data.length)) return sec.remove();
    body.replaceChildren(data && (!Array.isArray(data) || data.length) ? render(data) : el('p', { class: 'muted', text: 'Tidak ada hasil.' }));
    refreshHighlights(body);
  }).catch((err) => {
    if (hideOnError) return sec.remove();
    body.replaceChildren(errorBox(err));
  });
  return sec;
}

function refreshHighlights(root = document) {
  const likedKeys = new Set(state.liked.map(keyOf));
  const curKey = state.current ? keyOf(state.current) : null;
  const ctxKey = state.fromUserQueue ? '' : ctxKeyOf(state.context);
  for (const node of $$('[data-key]', root)) {
    node.querySelector('.fav')?.classList.toggle('on', likedKeys.has(node.dataset.key));
    node.classList.toggle('current', node.dataset.key === curKey);
  }
  for (const node of $$('[data-ctx]', root)) node.classList.toggle('playing', !!ctxKey && node.dataset.ctx === ctxKey);
  for (const b of $$('[data-ctx-play]', root)) {
    const playing = isCtxPlaying(b.dataset.ctxPlay) && state.isPlaying;
    b.textContent = playing ? '⏸' : '▶';
    b.setAttribute('aria-label', playing ? 'Jeda' : 'Putar');
  }
}

/* ---------- Menu ⋯ (popover di desktop, bottom sheet di HP) ---------- */

const isMobile = () => matchMedia('(max-width: 760px)').matches;
let menuAnchor = null;

function openMenu(items, anchor, header) {
  const layer = $('#menu-layer');
  const mobile = isMobile();
  const box = el('div', { class: mobile ? 'menu sheet' : 'menu', role: 'menu' });
  if (header && mobile) {
    box.append(el('div', { class: 'menu-head' }, header.art ? img(header.art) : null,
      el('div', { class: 'meta' }, el('div', { class: 'title', text: header.title }),
        header.subtitle ? el('div', { class: 'artist', text: header.subtitle }) : null)));
  } else if (header?.label) {
    box.append(el('div', { class: 'menu-label', text: header.label }));
  }
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { box.append(el('hr')); continue; }
    box.append(el(it.href ? 'a' : 'button', {
      class: 'menu-item', role: 'menuitem',
      ...(it.href ? { href: it.href, target: '_blank', rel: 'noopener noreferrer' } : { type: 'button' }),
      onclick: () => {
        if (it.submenu) return openMenu(it.submenu(), menuAnchor, { label: it.label, ...(mobile ? header : {}) });
        closeMenu();
        it.action();
      },
    }, el('span', { class: 'mi-icon', text: it.icon || '' }), el('span', { class: 'mi-label', text: it.label }),
    it.submenu ? el('span', { class: 'mi-arrow', text: '›' }) : null));
  }
  layer.replaceChildren(box);
  layer.hidden = false;
  menuAnchor = anchor;
  if (!mobile) {
    let x; let y;
    if (anchor instanceof Event) { x = anchor.clientX; y = anchor.clientY; }
    else { const r = anchor.getBoundingClientRect(); x = r.right; y = r.bottom + 4; }
    const bw = box.offsetWidth; const bh = box.offsetHeight;
    box.style.left = `${Math.max(8, Math.min(x - (anchor instanceof Event ? 0 : bw), innerWidth - bw - 8))}px`;
    box.style.top = `${Math.max(8, y + bh > innerHeight - 8 ? y - bh - (anchor instanceof Event ? 0 : 36) : y)}px`;
  }
  box.querySelector('.menu-item')?.focus({ preventScroll: true });
}

function closeMenu() {
  const layer = $('#menu-layer');
  if (!layer || layer.hidden) return;
  layer.hidden = true;
  layer.replaceChildren();
}

function playlistSubmenu(tracks) {
  return () => [
    { icon: '＋', label: 'Playlist baru', action: () => createPlaylist({ tracks: [].concat(tracks), open: false }) },
    state.playlists.length ? { sep: true } : null,
    ...state.playlists.filter((p) => p.role !== 'viewer').map((p) => ({ icon: '♫', label: p.name, action: () => addToPlaylist(p.id, tracks) })),
  ];
}

function openTrackMenu(t, anchor, opts = {}) {
  const { playlistId, index, queue, onRemove, removeLabel = 'Hapus dari playlist ini' } = opts;
  const spotify = spotifyTarget(t);
  openMenu([
    { icon: '＋', label: 'Tambahkan ke playlist', submenu: playlistSubmenu(t) },
    playlistId ? { icon: '−', label: 'Hapus dari playlist ini', action: () => removeFromPlaylist(playlistId, index) } : null,
    onRemove ? { icon: '−', label: removeLabel, action: () => onRemove(index) } : null,
    { icon: '♥', label: isLiked(t) ? 'Hapus dari Lagu yang Disukai' : 'Simpan ke Lagu yang Disukai', action: () => toggleLike(t) },
    spotify ? { icon: '↗', label: spotify.label, href: spotify.href, action: pauseForSpotify } : null,
    { sep: true },
    { icon: '⤵', label: 'Putar berikutnya', action: () => playNext(t) },
    { icon: '☰', label: 'Tambahkan ke antrian', action: () => addToQueue(t) },
    queue ? { icon: '✕', label: 'Hapus dari antrian', action: () => removeQueueItem(queue, index) } : null,
    { sep: true },
    t.source !== 'radio' ? { icon: '📻', label: 'Buka radio lagu', action: () => startRadio(t) } : null,
    t.source !== 'radio' ? { icon: '🎙', label: 'Karaoke', action: () => (state.current && keyOf(state.current) === keyOf(t) ? openKaraoke() : (playContext([t], 0, CTX.section('Karaoke')), setTimeout(openKaraoke, 600))) } : null,
    t.artistId ? { icon: '👤', label: 'Buka artis', action: () => closeNowPlaying(`/artist/${t.artistId}`) } : null,
    t.albumId ? { icon: '💿', label: 'Buka album', action: () => closeNowPlaying(`/album/${t.albumId}`) } : null,
    { icon: '↗', label: 'Bagikan', action: () => shareTrack(t) },
    t.source !== 'radio' ? { icon: '🖼', label: 'Bagikan sebagai gambar (Story)', action: () => openShareCard(t) } : null,
    cloud.isAdmin && t.source === 'catalog' ? { sep: true } : null,
    cloud.isAdmin && t.source === 'catalog' ? { icon: '🔧', label: 'Perbaiki video YouTube (admin)', action: () => openFixDialog(t) } : null,
  ], anchor, { art: t.artwork, title: t.title, subtitle: t.artist });
}

/* ---------- Geser untuk mengubah urutan (mouse & sentuh) ---------- */

function enableReorder(list, onMove) {
  list.addEventListener('click', (e) => { if (e.target.closest('.grip')) e.stopPropagation(); }, true);
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip) return;
    e.preventDefault();
    const item = grip.closest('li');
    const items = [...list.children];
    const from = items.indexOf(item);
    const rects = items.map((n) => n.getBoundingClientRect());
    const startY = e.clientY;
    let to = from;
    item.classList.add('dragging');
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dy = ev.clientY - startY;
      item.style.transform = `translateY(${dy}px)`;
      const y = rects[from].top + rects[from].height / 2 + dy;
      to = rects.findIndex((r) => y < r.bottom);
      if (to === -1) to = items.length - 1;
      items.forEach((n, j) => {
        if (n === item) return;
        let shift = 0;
        if (from < to && j > from && j <= to) shift = -rects[from].height;
        if (from > to && j >= to && j < from) shift = rects[from].height;
        n.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      items.forEach((n) => { n.style.transform = ''; });
      item.classList.remove('dragging');
      if (to !== from) onMove(from, to);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}

/* ---------- Dialog & bagikan ---------- */

// Dialog pilihan sederhana; hasilnya nilai tombol yang dipilih ('' bila ditutup/Esc)
function askChoice({ title, text = '', choices }) {
  return new Promise((resolve) => {
    const d = el('dialog', { class: 'ask-dialog' }, el('form', { method: 'dialog' },
      el('h2', { text: title }),
      text ? el('p', { class: 'muted', text }) : null,
      el('div', { class: 'dialog-actions' }, choices.map((c) => el('button', { value: c.value, class: c.primary ? 'primary' : 'ghost' }, c.label)))));
    d.addEventListener('close', () => { resolve(d.returnValue || ''); d.remove(); }, { once: true });
    document.body.append(d);
    d.showModal();
  });
}

function editPlaylistDialog(p) {
  const d = $('#dlg-playlist');
  $('#pl-name').value = p.name;
  $('#pl-desc').value = p.desc || '';
  d.returnValue = '';
  d.addEventListener('close', () => {
    if (d.returnValue === 'save') updatePlaylist(p.id, { name: $('#pl-name').value, desc: $('#pl-desc').value });
  }, { once: true });
  d.showModal();
}

function spotifyTrackId(value) {
  if (typeof value !== 'string') return '';
  const match = /^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/|spotify:track:)([a-zA-Z0-9]{22})\/?(?:[?#]\S*)?$/.exec(value.trim());
  return match?.[1] || '';
}

function spotifyTarget(t) {
  if (!t || t.live || t.source === 'radio') return null;
  const id = store.get(`spotify:${keyOf(t)}`, spotifyTrackId(t.link));
  if (typeof id === 'string' && /^[a-zA-Z0-9]{22}$/.test(id)) {
    return { label: 'Buka di Spotify', href: `https://open.spotify.com/track/${id}`, id };
  }

  const { title, artist } = t.source === 'youtube' ? tidyYouTube(t.title, t.artist) : t;
  const query = [title, artist].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (!query || query === '.' || query === '..') return null;
  return { label: 'Cari di Spotify', href: `https://open.spotify.com/search/${encodeURIComponent(query)}` };
}

function editSpotifyLink(t) {
  const target = spotifyTarget(t);
  if (!target) return;
  const input = el('input', {
    type: 'text', inputmode: 'url', autocomplete: 'off', placeholder: 'https://open.spotify.com/track/…',
    value: target.id ? target.href : '', oninput: () => input.setCustomValidity(''),
  });
  const form = el('form', { method: 'dialog' },
    el('h2', { text: 'Tautan lagu Spotify' }),
    el('p', { 'data-no-tr': true, text: [t.title, t.artist].filter(Boolean).join(' • ') }),
    el('label', {}, 'Tempel tautan dari Bagikan di Spotify', input),
    el('small', { text: 'Tautan ini hanya disimpan di perangkat ini.' }),
    el('div', { class: 'dialog-actions' },
      target.id ? el('button', { type: 'button', class: 'ghost', onclick: () => save('') }, 'Hapus') : null,
      el('button', { type: 'button', class: 'ghost', onclick: () => dialog.close() }, 'Batal'),
      el('button', { type: 'submit', class: 'primary' }, 'Simpan')));
  const dialog = el('dialog', { class: 'ask-dialog' }, form);
  function save(id) {
    const key = `spotify:${keyOf(t)}`;
    store.set(key, id);
    if (store.get(key, null) !== id) {
      input.setCustomValidity(tr('Tautan Spotify tidak bisa disimpan di perangkat ini.'));
      return input.reportValidity();
    }
    dialog.close();
    if (npOpen) updateSpotifyLink();
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = spotifyTrackId(input.value);
    if (id) return save(id);
    input.setCustomValidity(tr('Gunakan tautan lagu Spotify, bukan tautan album atau playlist.'));
    input.reportValidity();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  input.select();
}

function trackShareUrl(t) {
  const yt = ytMap[keyOf(t)]?.[0];
  if (t.source === 'youtube') return `https://www.youtube.com/watch?v=${t.id}`;
  if (t.source === 'catalog' && yt) return `https://www.youtube.com/watch?v=${yt}`;
  return t.link || '';
}

async function shareLink(title, url) {
  title = tr(title);
  const text = tr(`Dengarkan "${title}" di ${brandName()}`);
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url: url || undefined });
      return;
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    toast('Link disalin ke clipboard');
  } catch {
    toast(url || text);
  }
}

const shareTrack = (t) => shareLink(`${t.title} — ${t.artist}`, trackShareUrl(t));
