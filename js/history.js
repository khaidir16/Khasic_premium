'use strict';
/* Riwayat putar (/history): semua lagu, video YouTube, dan radio yang pernah diputar di perangkat ini */

const HISTORY_FILTERS = [['all', 'Semua'], ['song', 'Lagu'], ['video', 'Video YouTube'], ['radio', 'Radio']];
const historyView = { filter: 'all', q: '', limit: 150 };

function historyMatches(e) {
  const f = historyView.filter;
  if (f === 'video' && e.source !== 'youtube') return false;
  if (f === 'radio' && e.source !== 'radio') return false;
  if (f === 'song' && (e.source === 'youtube' || e.source === 'radio')) return false;
  const q = lc(historyView.q);
  return !q || lc(`${e.title} ${e.artist} ${e.album || ''}`).includes(q);
}

function historyDayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400e3);
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Kemarin';
  if (diff < 7) return d.toLocaleDateString('id-ID', { weekday: 'long' });
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: today.getFullYear() === d.getFullYear() ? undefined : 'numeric' });
}

const fmtClock = (ts) => new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
function fmtListened(s) {
  if (!s) return '';
  if (s < 60) return `${s} dtk`;
  return `${Math.round(s / 60)} mnt`;
}

// Antrian putar dari riwayat: tiap lagu sekali, urut dari yang terbaru
function historyQueue(entries) {
  const seen = new Set();
  return entries.filter((e) => { if (seen.has(e.k)) return false; seen.add(e.k); return true; }).map(slimEntry);
}

const historyCtx = () => ({ type: 'section', id: 'Riwayat putar', name: 'Riwayat putar', route: '/history' });

function playHistory(entries, from) {
  const queue = historyQueue(entries);
  if (!queue.length) return toast('Riwayat masih kosong.');
  const i = from ? Math.max(0, queue.findIndex((t) => keyOf(t) === from.k)) : 0;
  playContext(queue, i, historyCtx());
}

function confirmClearHistory() {
  if (!state.listenLog.length) return;
  if (!confirm('Hapus semua riwayat putar di perangkat ini? Statistik & Wrapped tidak ikut terhapus.')) return;
  clearListenHistory();
  toast('Riwayat putar dihapus');
}

function renderHistoryList(box) {
  const all = state.listenLog.slice().reverse();
  const entries = all.filter(historyMatches);
  const shown = entries.slice(0, historyView.limit);
  const nodes = [];
  let group = null;
  let groupLabel = '';
  const flush = () => {
    if (!group?.length) return;
    const list = group;
    nodes.push(el('h3', { class: 'hist-day', text: groupLabel }),
      trackList(list.map(slimEntry), {
        numbered: false, showAlbum: false,
        detail: (t, i) => [fmtClock(list[i].at), fmtListened(list[i].s)].filter(Boolean).join(' • '),
        onPlay: (i) => playHistory(entries, list[i]),
        menu: { onRemove: (i) => removeHistoryEntry(list[i]), removeLabel: 'Hapus dari riwayat' },
      }));
  };
  for (const e of shown) {
    const label = historyDayLabel(e.at);
    if (label !== groupLabel) { flush(); group = []; groupLabel = label; }
    group.push(e);
  }
  flush();
  if (!all.length) {
    nodes.push(el('div', { class: 'empty' }, el('h2', { text: 'Belum ada riwayat' }),
      el('p', { class: 'muted', text: 'Lagu, video YouTube, dan radio yang kamu putar akan muncul di sini.' })));
  } else if (!entries.length) {
    nodes.push(el('p', { class: 'muted', text: 'Tidak ada yang cocok dengan pencarian atau filter ini.' }));
  }
  if (entries.length > shown.length) {
    nodes.push(el('button', {
      class: 'ghost hist-more', onclick: () => { historyView.limit += 150; renderHistoryList(box); },
    }, `Tampilkan lebih banyak (${entries.length - shown.length} lagi)`));
  }
  box.replaceChildren(...nodes);
}

function pageHistory(page) {
  page.classList.add('padded');
  historyView.limit = 150;
  flushPlays();
  const total = state.listenLog.length;
  const box = el('div', { class: 'hist-list' });
  const search = el('input', {
    class: 'finder-input hist-search', type: 'search', placeholder: 'Cari di riwayat…', value: historyView.q, 'aria-label': 'Cari di riwayat',
    oninput: debounce((e) => { historyView.q = e.target.value; historyView.limit = 150; renderHistoryList(box); }, 200),
  });
  page.append(
    el('div', { class: 'lib-head' },
      el('h1', { class: 'page-title', text: 'Riwayat putar' }),
      el('div', { class: 'lib-actions' },
        el('button', { class: 'icon big', title: 'Hapus semua riwayat', 'aria-label': 'Hapus semua riwayat', onclick: confirmClearHistory, disabled: !total }, '🗑'))),
    el('p', { class: 'muted small hist-note', text: `${total} lagu & video terakhir yang kamu putar di perangkat ini (maks. ${HISTORY_MAX}).` }),
    el('div', { class: 'hist-tools' },
      el('button', {
        class: 'fab', 'aria-label': 'Putar riwayat', disabled: !total,
        onclick: () => playHistory(state.listenLog.slice().reverse().filter(historyMatches)),
      }, '▶'),
      search),
    el('div', { class: 'tabs' }, HISTORY_FILTERS.map(([k, label]) => el('button', {
      class: `tab${historyView.filter === k ? ' active' : ''}`,
      onclick: () => { historyView.filter = k; renderRoute({ keepScroll: true }); },
    }, label))),
    box);
  renderHistoryList(box);
}
