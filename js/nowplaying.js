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
  dominantColor(t.artwork).then((c) => $('#np').style.setProperty('--np', c));
  $('#np').style.setProperty('--np-img', t.artwork ? `url("${artUrl(t.artwork, 600)}")` : 'none');
  mountLyrics($('#np-lyrics-body'), { compact: true });
  positionYouTube();
}

function playbackLabel() {
  const pb = state.playback;
  if (remoteActive()) return `Di ${connect.remote.name}`;
  if (state.resolving) return 'Mencari…';
  if (pb?.preview) return 'Preview 30 detik';
  if (pb?.kind === 'yt') return 'Diputar via YouTube';
  if (state.current?.live) return 'Siaran langsung';
  if (state.current && state.current.source !== 'catalog') return `Dari ${SOURCE_LABEL[state.current.source]}`;
  return '';
}

/* ---------- Lirik ---------- */

const lyricViews = new Map(); // container -> { key, lines: [{t, node}], active, userScrollAt }

async function mountLyrics(container, { compact = false } = {}) {
  const t = state.current;
  if (!container) return;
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
  const view = { key, lines: [], active: -1, userScrollAt: 0, compact };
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
        onclick: () => { seek(line.t); view.userScrollAt = 0; },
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
    for (const line of text.split('\n')) nodes.push(el('p', { class: 'lyr-line plain' }, line || ' '));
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
    // Ikuti lirik otomatis kecuali pengguna baru saja menggulir sendiri
    if (idx >= 0 && Date.now() - view.userScrollAt > 4000 && container.offsetParent) {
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
