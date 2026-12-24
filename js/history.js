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
  if (!confirm(cloud.user ? 'Hapus semua riwayat putar di semua perangkat akunmu? Statistik & Wrapped tidak ikut terhapus.' : 'Hapus semua riwayat putar di perangkat ini? Statistik & Wrapped tidak ikut terhapus.')) return;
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
    el('p', { class: 'muted small hist-note', text: `${total} lagu & video terakhir yang kamu putar (maks. ${HISTORY_MAX}). ${cloud.user ? 'Tersinkron di semua perangkat akunmu.' : 'Masuk dengan Google agar tersinkron di semua perangkatmu.'}` }),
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

/* ---------- Sinkronisasi riwayat antar perangkat (akun yang sama) ---------- */
// Satu dokumen users/{uid}/lib/history berisi entri ringkas. Entri yang dihapus dicatat ("removed") dan
// "Hapus semua" dicatat sebagai waktu ("cleared") agar tidak muncul lagi dari perangkat lain saat digabung.

const historyEntryId = (e) => `${e.k}|${e.at}`;
const historySync = { lastJson: '' };

function compactEntry(e) {
  const c = { s: e.source, i: String(e.id), t: String(e.title || '').slice(0, 200), a: String(e.artist || '').slice(0, 200), at: e.at, sec: e.s || 0 };
  if (e.artistId) c.ar = String(e.artistId);
  if (e.album) c.al = String(e.album).slice(0, 200);
  if (e.albumId) c.ai = String(e.albumId);
  if (e.artwork) c.art = String(e.artwork).slice(0, 400);
  if (e.duration) c.d = Math.round(e.duration);
  if (e.src && e.source !== 'catalog' && e.source !== 'youtube') c.u = String(e.src).slice(0, 500);
  if (e.live) c.l = true;
  return c;
}

function expandEntry(c) {
  const t = {
    source: c.s, id: c.i, title: c.t, artist: c.a, artistId: c.ar || '', album: c.al || '', albumId: c.ai || '',
    artwork: c.art || '', duration: c.d || 0,
  };
  if (c.u) t.src = c.u;
  if (c.l) t.live = true;
  if (c.s === 'youtube') t.link = `https://www.youtube.com/watch?v=${c.i}`;
  return { ...t, k: keyOf(t), at: c.at, s: c.sec || 0 };
}

const historyRemoved = () => new Set(store.get('historyRemoved', []));
const historyCleared = () => store.get('historyCleared', 0);

function markHistoryRemoved(entry) {
  const ids = [...historyRemoved(), historyEntryId(entry)].slice(-300);
  store.set('historyRemoved', ids);
  schedulePushHistory();
}

function markHistoryCleared() {
  store.set('historyCleared', Date.now());
  store.set('historyRemoved', []);
  schedulePushHistory();
}

// Gabungkan riwayat lokal & dari awan tanpa mengganti objek lokal (entri yang sedang diputar tetap tercatat)
function mergeHistory(remote) {
  const cleared = Math.max(historyCleared(), remote?.cleared || 0);
  const removed = new Set([...historyRemoved(), ...(remote?.removed || [])]);
  store.set('historyCleared', cleared);
  store.set('historyRemoved', [...removed].slice(-300));
  const byId = new Map();
  for (const e of state.listenLog) byId.set(historyEntryId(e), e);
  for (const c of remote?.items || []) {
    if (!c || !c.s || !c.i || !c.at) continue;
    const r = expandEntry(c);
    const id = historyEntryId(r);
    const local = byId.get(id);
    if (local) local.s = Math.max(local.s || 0, r.s);
    else byId.set(id, r);
  }
  const merged = [...byId.entries()]
    .filter(([id, e]) => e.at > cleared && !removed.has(id))
    .map(([, e]) => e)
    .sort((a, b) => a.at - b.at)
    .slice(-HISTORY_MAX);
  const changed = merged.length !== state.listenLog.length || merged.some((e, i) => e !== state.listenLog[i]);
  state.listenLog = merged;
  if (listen.log && !merged.includes(listen.log)) listen.log = null;
  store.set('listenLog', merged);
  return changed;
}

function historyPayload() {
  return {
    items: state.listenLog.map(compactEntry), removed: [...historyRemoved()].slice(-300), cleared: historyCleared(),
  };
}

// Tanda tangan isi (urutan kunci objek dari Firestore bisa berbeda, jadi tidak memakai JSON penuh)
const historySig = (d) => `${(d.items || []).map((c) => `${c.s}:${c.i}|${c.at}|${c.sec || 0}`).join(',')}#${(d.removed || []).join(',')}#${d.cleared || 0}`;

async function pushHistory() {
  if (!cloud.user || !cloud.db) return;
  const data = historyPayload();
  const json = historySig(data);
  if (json === historySync.lastJson) return;
  historySync.lastJson = json;
  await userDoc('history').set({ ...data, updated: Date.now(), device: cloud.device });
}

const schedulePushHistory = debounce(() => pushHistory().catch((err) => { historySync.lastJson = ''; console.warn('history sync', err); }), 4000);

async function startHistorySync() {
  if (!cloud.user || !cloud.db) return;
  historySync.lastJson = '';
  const ref = userDoc('history');
  try {
    const snap = await ref.get();
    historySync.lastJson = snap.exists ? historySig(snap.data()) : '';
    if (mergeHistory(snap.exists ? snap.data() : null)) emit('history');
    await pushHistory();
  } catch (err) {
    console.warn('history sync', err);
  }
  cloud.unsubs.push(ref.onSnapshot((snap) => {
    if (!snap.exists || snap.metadata.hasPendingWrites) return;
    const d = snap.data();
    if (d.device === cloud.device) return;
    if (mergeHistory(d)) emit('history');
    // Kirim balik hanya bila hasil gabungan berbeda dari isi di awan (mis. ada entri yang hanya ada di sini)
    if (historySig(historyPayload()) === historySig(d)) historySync.lastJson = historySig(d);
    else schedulePushHistory();
  }, (err) => console.warn('history sync', err)));
}
