'use strict';
/* Impor playlist: dari link playlist YouTube/YouTube Music, atau dari daftar judul (mis. disalin dari Spotify) */

const IMPORT_MAX = 200;
const importJob = { id: 0, busy: false };

function parsePlaylistId(text) {
  const s = (text || '').trim();
  const m = /[?&]list=([\w-]{10,})/.exec(s);
  if (m) return m[1];
  return /^(PL|OL|UU|FL|LL|RD|VL)[\w-]{10,}$/.test(s) ? s.replace(/^VL/, '') : null;
}

// "TULUS - Hati-Hati di Jalan (Official Lyric Video)" -> { artist: "TULUS", title: "Hati-Hati di Jalan" }
const VIDEO_NOISE = /\s*[([【]([^)\]】]*\b(official|lyrics?|lirik|video|audio|visuali[sz]er|mv|m\/v|hd|4k|hq|karaoke version)\b[^)\]】]*)[)\]】]/gi;
function tidyYouTube(title, channel) {
  let t = decodeHtml(title || '').replace(VIDEO_NOISE, '').replace(/\s*\|.*$/, '').replace(/\s{2,}/g, ' ').trim();
  let a = decodeHtml(channel || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*official$/i, '').trim();
  if (!/ - Topic$/i.test(channel || '')) {
    const parts = t.split(/\s+[-–—]\s+/);
    if (parts.length >= 2 && parts[0].length <= 60) {
      a = parts[0].trim();
      t = parts.slice(1).join(' - ').trim();
    }
  }
  t = t.replace(/^["“](.*)["”]$/, '$1').trim();
  return { title: t || decodeHtml(title || ''), artist: a };
}

async function ytApi(path, params) {
  const key = state.keys.youtube;
  if (!key) throw new NeedKeyError('YouTube');
  const res = await fetchT(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key })}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data.error?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded') throw new Error('Kuota YouTube hari ini habis, coba lagi besok.');
    if (reason === 'playlistNotFound' || res.status === 404) {
      throw new Error('Playlist tidak ditemukan atau privat. Ubah ke "Publik"/"Tidak publik" (mix otomatis YouTube tidak bisa diimpor).');
    }
    throw new Error(data.error?.message || `YouTube error ${res.status}`);
  }
  return data;
}

// playlistItems.list & videos.list = 1 unit kuota per 50 lagu (tidak memakai kuota pencarian)
async function importYouTubePlaylist(listId, onProgress, isCancelled) {
  const info = await ytApi('playlists', { part: 'snippet', id: listId, maxResults: '1' });
  const name = decodeHtml(info.items?.[0]?.snippet?.title || '');
  if (!info.items?.length) throw new Error('Playlist tidak ditemukan atau privat. Ubah ke "Publik"/"Tidak publik".');
  const tracks = [];
  let pageToken = '';
  do {
    const d = await ytApi('playlistItems', { part: 'snippet,contentDetails', playlistId: listId, maxResults: '50', ...(pageToken ? { pageToken } : {}) });
    if (isCancelled()) return null;
    const items = (d.items || []).filter((it) => it.contentDetails?.videoId && it.snippet?.videoOwnerChannelTitle);
    const durs = items.length ? await ytDurations(items.map((it) => it.contentDetails.videoId)) : {};
    for (const it of items) {
      const id = it.contentDetails.videoId;
      const { title, artist } = tidyYouTube(it.snippet.title, it.snippet.videoOwnerChannelTitle);
      const th = it.snippet.thumbnails || {};
      tracks.push({
        source: 'youtube', id, title, artist, duration: durs[id] || 0, link: `https://www.youtube.com/watch?v=${id}`,
        artwork: (th.high || th.medium || th.default || {}).url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      });
    }
    onProgress(tracks.length, Math.min(IMPORT_MAX, d.pageInfo?.totalResults || tracks.length));
    pageToken = d.nextPageToken || '';
  } while (pageToken && tracks.length < IMPORT_MAX);
  return { name, tracks: tracks.slice(0, IMPORT_MAX) };
}

/* ---------- Daftar judul -> katalog ---------- */

// Baris "01. Judul – Artis 3:45" -> "Judul Artis"
function cleanLine(line) {
  return line
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*(\d{1,3}[.)\]:-]?|[-*•·▶►]+)\s+/, '')
    .replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*$/, '')
    .replace(/\s+[-–—|•·]\s+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ');
const words = (s) => new Set(norm(s).split(/\s+/).filter((w) => w.length > 1));

// Pilih hasil yang judul & artisnya paling banyak muncul di baris yang ditulis pengguna
function bestMatch(line, results) {
  const want = words(line);
  let best = null;
  let bestScore = 0;
  for (const t of results) {
    const tw = words(`${t.title} ${t.artist}`);
    let hit = 0;
    for (const w of tw) if (want.has(w)) hit++;
    const titleWords = words(cleanTitle(t.title));
    const titleHit = [...titleWords].filter((w) => want.has(w)).length / Math.max(1, titleWords.size);
    const score = hit / Math.max(1, Math.min(tw.size, want.size)) + titleHit;
    if (score > bestScore) { best = t; bestScore = score; }
  }
  return bestScore >= 0.9 ? best : null;
}

// iTunes membatasi ±20 permintaan/menit: jaga maks. 18 per 60 detik, tunggu lalu ulangi bila ditolak
const itunesCalls = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function throttledSearch(term, isCancelled) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    while (itunesCalls.length && now - itunesCalls[0] > 60e3) itunesCalls.shift();
    if (itunesCalls.length >= 18) {
      await sleep(60e3 - (now - itunesCalls[0]) + 250);
      if (isCancelled()) return [];
      continue;
    }
    itunesCalls.push(Date.now());
    try {
      const d = await itunes('search', { term, entity: 'song', limit: '8' });
      return d.results.filter((r) => r.kind === 'song').map(fromItunes);
    } catch {
      await sleep(15e3 * (attempt + 1));
      if (isCancelled()) return [];
    }
  }
  return [];
}

async function importFromLines(text, onProgress, isCancelled) {
  const lines = [...new Set(text.split(/\r?\n/).map(cleanLine).filter((l) => l.length >= 2))].slice(0, IMPORT_MAX);
  if (!lines.length) throw new Error('Tulis minimal satu judul lagu (satu per baris).');
  const tracks = [];
  const missing = [];
  for (let i = 0; i < lines.length; i++) {
    if (isCancelled()) return null;
    const results = await throttledSearch(lines[i], isCancelled);
    const t = bestMatch(lines[i], results);
    if (t && !tracks.some((x) => keyOf(x) === keyOf(t))) tracks.push(t);
    else if (!t) missing.push(lines[i]);
    onProgress(i + 1, lines.length);
  }
  return { name: '', tracks, missing };
}

/* ---------- Dialog ---------- */

function importMode() {
  return $('input[name=imp-src]:checked')?.value || 'yt';
}

function setImportMode(mode) {
  for (const r of $$('input[name=imp-src]')) r.checked = r.value === mode;
  $('#imp-yt').hidden = mode !== 'yt';
  $('#imp-text').hidden = mode !== 'text';
  $('#imp-name').placeholder = mode === 'yt' ? 'Otomatis dari playlist YouTube' : 'mis. Lagu Favoritku';
}

function openImport(mode = 'yt') {
  const dlg = $('#dlg-import');
  if (importJob.busy) return dlg.showModal();
  setImportMode(mode);
  $('#imp-link').value = '';
  $('#imp-lines').value = '';
  $('#imp-name').value = '';
  $('#imp-progress').hidden = true;
  $('#imp-result').replaceChildren();
  $('#imp-go').disabled = false;
  dlg.returnValue = '';
  dlg.showModal();
  (mode === 'yt' ? $('#imp-link') : $('#imp-lines')).focus();
}

function importProgress(done, total, note) {
  const box = $('#imp-progress');
  box.hidden = false;
  box.querySelector('.quota-fill').style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  box.querySelector('small').textContent = note || `${done} dari ${total} lagu…`;
}

async function runImport() {
  if (importJob.busy) return;
  const mode = importMode();
  const job = ++importJob.id;
  const isCancelled = () => job !== importJob.id;
  let result;
  importJob.busy = true;
  $('#imp-go').disabled = true;
  $('#imp-result').replaceChildren();
  try {
    if (mode === 'yt') {
      const listId = parsePlaylistId($('#imp-link').value);
      if (!listId) throw new Error('Tempel link playlist YouTube yang berisi "list=…".');
      importProgress(0, 1, 'Membaca playlist YouTube…');
      result = await importYouTubePlaylist(listId, (n, total) => importProgress(n, total), isCancelled);
    } else {
      importProgress(0, 1, 'Mencocokkan judul dengan katalog…');
      result = await importFromLines($('#imp-lines').value, (n, total) => {
        const left = Math.max(0, Math.round(((total - n) * 60) / 18));
        importProgress(n, total, `${n} dari ${total} judul dicocokkan${n < total && total > 18 ? ` • sisa ±${fmtTotal(left)}` : ''}`);
      }, isCancelled);
    }
    if (!result || isCancelled()) return;
    if (!result.tracks.length) throw new Error('Tidak ada lagu yang bisa diimpor.');
    const name = $('#imp-name').value.trim() || result.name || `Impor ${new Date().toLocaleDateString('id-ID')}`;
    const p = createPlaylist({ name: name.slice(0, 100), tracks: result.tracks, open: false });
    bumpCounter('import');
    const miss = result.missing || [];
    const open = () => { $('#dlg-import').close('done'); navigate(`/playlist/${p.id}`); };
    if (!miss.length) {
      open();
      toast(`${result.tracks.length} lagu diimpor ke "${p.name}"`);
      return;
    }
    // Tampilkan judul yang tidak ketemu agar bisa ditambahkan manual
    $('#imp-progress').hidden = true;
    $('#imp-result').replaceChildren(
      el('p', {}, el('b', { text: `${result.tracks.length} lagu diimpor.` }), ` ${miss.length} judul tidak ditemukan di katalog:`),
      el('ul', { class: 'imp-missing' }, miss.slice(0, 50).map((m) => el('li', { text: m }))),
      el('button', { type: 'button', class: 'primary', onclick: open }, 'Buka playlist'));
  } catch (err) {
    if (!isCancelled()) {
      $('#imp-progress').hidden = true;
      $('#imp-result').replaceChildren(el('p', { class: 'imp-error', text: err.needKey ? 'Impor dari YouTube membutuhkan API key YouTube (Pengaturan).' : err.message }));
    }
  } finally {
    if (!isCancelled()) {
      importJob.busy = false;
      $('#imp-go').disabled = false;
    }
  }
}

function setupImport() {
  for (const r of $$('input[name=imp-src]')) r.addEventListener('change', () => setImportMode(r.value));
  $('#imp-form').addEventListener('submit', (e) => { e.preventDefault(); runImport(); });
  // Batal/Esc menghentikan impor yang sedang berjalan
  $('#dlg-import').addEventListener('close', () => {
    if ($('#dlg-import').returnValue === 'done' || !importJob.busy) return;
    importJob.id++;
    importJob.busy = false;
    $('#imp-go').disabled = false;
    toast('Impor dibatalkan');
  });
}

function newPlaylistMenu(anchor) {
  openMenu([
    { icon: '＋', label: 'Buat playlist baru', action: () => createPlaylist() },
    { icon: '⬇', label: 'Impor dari link YouTube', action: () => openImport('yt') },
    { icon: '☰', label: 'Impor dari daftar judul', action: () => openImport('text') },
  ], anchor, { label: 'Playlist', title: 'Playlist' });
}
