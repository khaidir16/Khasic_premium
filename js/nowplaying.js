'use strict';
/* Layar "Sedang Diputar" layar penuh + lirik tersinkron */

let npOpen = false;
let pendingNav = null;

function openNowPlaying() {
  if (!state.current || npOpen) return;
  closeMenu();
  npOpen = true;
  $('#np').hidden = false;
  document.body.classList.add('np-open');
  history.pushState({ overlay: 'np' }, '', location.href);
  renderNowPlaying();
  requestAnimationFrame(positionYouTube);
}

// Tutup layar Sedang Diputar, lalu (opsional) buka halaman lain
function closeNowPlaying(path) {
  if (!npOpen) {
    if (path) navigate(path);
    return;
  }
  pendingNav = path || null;
  if (history.state?.overlay === 'np') history.back();
  else hideNowPlaying();
}

function hideNowPlaying() {
  npOpen = false;
  $('#np').hidden = true;
  document.body.classList.remove('np-open');
  positionYouTube();
  if (pendingNav) {
    const p = pendingNav;
    pendingNav = null;
    navigate(p);
  }
}

window.addEventListener('popstate', () => {
  closeMenu();
  if (npOpen && history.state?.overlay !== 'np') hideNowPlaying();
});

function contextLabel() {
  if (state.fromUserQueue) return { name: 'Antrian', route: '/queue' };
  const c = state.context;
  return c ? { name: c.name, route: c.route } : { name: brandName(), route: null };
}

function renderNowPlaying() {
  if (!npOpen) return;
  const t = state.current;
  if (!t) return closeNowPlaying();
  const ctx = contextLabel();
  $('#np-ctx-name').replaceChildren(ctx.route ? linkEl(ctx.name, ctx.route) : el('span', { text: ctx.name }));
  $('#np-big-art').src = artUrl(t.artwork, 600) || PLACEHOLDER_ART;
  $('#np-big-title').textContent = t.title;
  $('#np-big-artist').replaceChildren(artistLink(t));
  $('#np-big-like').classList.toggle('on', isLiked(t));
  $('#np-source').textContent = playbackLabel();
  updateSpotifyLink();
  dominantColor(t.artwork).then((c) => $('#np').style.setProperty('--np', c));
  $('#np').style.setProperty('--np-img', t.artwork ? `url("${artUrl(t.artwork, 600)}")` : 'none');
  mountLyrics($('#np-lyrics-body'), { compact: true });
  positionYouTube();
}

function updateSpotifyLink() {
  const target = spotifyTarget(state.current);
  $('#np-spotify').hidden = !target;
  if (!target) return;
  const automatic = state.backgroundAudio && state.playback?.kind === 'audio' && !remoteActive();
  $('#spotify-open b').textContent = automatic ? 'Dengarkan di Spotify' : 'Putar di latar belakang';
  $('#spotify-note').textContent = automatic
    ? 'Audio ini bisa tetap diputar saat layar terkunci tanpa membuka Spotify.'
    : 'Tekan Putar di Spotify sebelum mengunci layar. Posisi dan antrean tidak ikut pindah.';
  $('#spotify-open').href = target.href;
  $('#spotify-target').textContent = target.label;
  $('#spotify-edit').textContent = target.id ? 'Ubah tautan' : 'Tautkan lagu';
}

function playbackLabel() {
  const pb = state.playback;
  const smart = state.current && state.smartKeys.has(keyOf(state.current)) ? '✨ Acak Pintar • ' : '';
  if (remoteActive()) return `Di ${connect.remote.name}`;
  if (state.resolving) return `${smart}Mencari…`;
  if (pb?.preview) return `${smart}Preview 30 detik`;
  if (pb?.kind === 'yt') return `${smart}Diputar via YouTube`;
  if (state.current?.live) return 'Siaran langsung';
  if (state.current && state.current.source !== 'catalog') return `${smart}Dari ${SOURCE_LABEL[state.current.source]}`;
  return smart ? '✨ Acak Pintar' : '';
}

/* ---------- Lirik ---------- */

const lyricViews = new Map(); // container -> { key, lines: [{t, node}], active, userScrollAt }

async function mountLyrics(container, { compact = false } = {}) {
  const t = state.current;
  if (!container) return;
  // Sedang memilih baris untuk dibagikan pada lagu yang sama: jangan muat ulang (pilihan akan hilang)
  const prev = lyricViews.get(container);
  if (prev?.select && t && prev.key === keyOf(t) && container.isConnected) return;
  stopLyricPick(container);
  if (!t) {
    container.replaceChildren(el('p', { class: 'muted', text: 'Putar lagu untuk melihat liriknya.' }));
    return;
  }
  const key = keyOf(t);
  if (t.source === 'radio') {
    lyricViews.delete(container);
    container.replaceChildren(el('p', { class: 'lyr-empty', text: '📻 Siaran radio langsung' }), el('p', { class: 'muted', text: 'Lirik tidak tersedia untuk radio.' }));
    return;
  }
  const view = { key, lines: [], active: -1, userScrollAt: 0, compact, select: null };
  lyricViews.set(container, view);
  container.replaceChildren(el('p', { class: 'muted', text: 'Memuat lirik…' }));
  let data;
  try {
    data = await fetchLyrics(t);
  } catch (err) {
    data = { error: err.message };
  }
  if (lyricViews.get(container) !== view || !state.current || keyOf(state.current) !== key) return;

  const nodes = [];
  if (data?.error) {
    nodes.push(el('p', { class: 'muted', text: `Gagal memuat lirik: ${data.error}` }));
  } else if (!data) {
    nodes.push(el('p', { class: 'lyr-empty', text: 'Lirik tidak tersedia untuk lagu ini.' }));
  } else if (data.instrumental) {
    nodes.push(el('p', { class: 'lyr-empty', text: '♪ Instrumental ♪' }));
  } else if (data.synced && !state.playback?.preview) {
    for (const line of data.synced) {
      const node = el('p', {
        class: 'lyr-line', title: `Lompat ke ${fmt(line.t)}`,
        onclick: () => {
          if (view.select) return toggleLyricPick(view, node);
          seek(line.t);
          view.userScrollAt = 0;
        },
      }, line.text || '♪');
      view.lines.push({ t: line.t, node });
      nodes.push(node);
    }
    if (isYouTube()) nodes.push(el('p', { class: 'lyr-note', text: 'Lirik disinkronkan dengan versi audio; video klip bisa sedikit berbeda waktunya.' }));
  } else {
    const text = data.plain || (data.synced || []).map((l) => l.text).join('\n');
    nodes.push(el('p', {
      class: 'lyr-note',
      text: state.playback?.preview ? 'Preview 30 detik: lirik tidak mengikuti lagu. Isi API key YouTube untuk lagu penuh.' : 'Lirik ini belum tersinkron dengan lagu.',
    }));
    for (const line of text.split('\n')) {
      const node = el('p', { class: 'lyr-line plain', onclick: () => view.select && toggleLyricPick(view, node) }, line || ' ');
      nodes.push(node);
    }
  }
  nodes.push(el('p', { class: 'lyr-credit' }, 'Lirik dari ', el('a', { href: 'https://lrclib.net', target: '_blank', rel: 'noopener' }, 'LRCLIB')));
  container.replaceChildren(...nodes);
  const markScroll = () => { view.userScrollAt = Date.now(); };
  container.addEventListener('wheel', markScroll, { passive: true });
  container.addEventListener('touchmove', markScroll, { passive: true });
  syncLyrics(getTime(), true);
}

function syncLyrics(time, force = false) {
  for (const [container, view] of lyricViews) {
    if (!container.isConnected) { lyricViews.delete(container); continue; }
    if (!view.lines.length) continue;
    let idx = -1;
    for (let i = 0; i < view.lines.length; i++) {
      if (view.lines[i].t <= time + 0.25) idx = i;
      else break;
    }
    if (idx === view.active && !force) continue;
    view.active = idx;
    view.lines.forEach((l, i) => {
      l.node.classList.toggle('active', i === idx);
      l.node.classList.toggle('past', i < idx);
    });
    // Ikuti lirik otomatis kecuali pengguna baru saja menggulir sendiri atau sedang memilih baris
    if (idx >= 0 && !view.select && Date.now() - view.userScrollAt > 4000 && container.offsetParent) {
      const node = view.lines[idx].node;
      const scroller = view.compact ? container : $('.main');
      const target = node.offsetTop - scroller.clientHeight * 0.35;
      scroller.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    }
  }
}

function refreshLyricViews() {
  for (const [container, view] of lyricViews) {
    if (container.isConnected) mountLyrics(container, { compact: view.compact });
    else lyricViews.delete(container);
  }
}

/* ---------- Bagikan lirik: pilih baris langsung di tampilan lirik ---------- */

const LYRIC_PICK_MAX = 4;

function startLyricPick(container) {
  const view = container && lyricViews.get(container);
  if (!view || !state.current) return;
  if (view.select) return stopLyricPick(container);
  if (!$$('.lyr-line', container).some((n) => n.textContent.trim() && n.textContent.trim() !== '♪')) {
    return toast('Lirik lagu ini tidak tersedia.');
  }
  view.select = [];
  container.classList.add('picking');
  view.info = el('span', { class: 'lyr-pick-info', text: `Ketuk baris lirik (maks. ${LYRIC_PICK_MAX})` });
  view.bar = el('div', { class: 'lyr-pickbar' }, view.info,
    el('button', { type: 'button', class: 'ghost small', onclick: () => stopLyricPick(container) }, 'Batal'),
    el('button', {
      type: 'button', class: 'primary small',
      onclick: () => {
        const t = state.current;
        const order = $$('.lyr-line', container);
        const pick = [...view.select].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((n) => n.textContent.trim());
        stopLyricPick(container);
        openShareCard(t, { pick });
      },
    }, 'Bagikan'));
  container.before(view.bar);
}

function toggleLyricPick(view, node) {
  const text = node.textContent.trim();
  if (!text || text === '♪') return;
  if (view.select.includes(node)) view.select = view.select.filter((n) => n !== node);
  else if (view.select.length >= LYRIC_PICK_MAX) return toast(`Maksimal ${LYRIC_PICK_MAX} baris lirik`);
  else view.select.push(node);
  node.classList.toggle('picked', view.select.includes(node));
  view.info.textContent = view.select.length ? `${view.select.length} dari ${LYRIC_PICK_MAX} baris dipilih` : `Ketuk baris lirik (maks. ${LYRIC_PICK_MAX})`;
}

function stopLyricPick(container) {
  const view = lyricViews.get(container);
  container.classList.remove('picking');
  for (const n of $$('.lyr-line.picked', container)) n.classList.remove('picked');
  if (container.previousElementSibling?.classList.contains('lyr-pickbar')) container.previousElementSibling.remove();
  if (view) Object.assign(view, { select: null, bar: null, info: null });
}
