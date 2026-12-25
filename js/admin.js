'use strict';
/* Panel Admin: pengaturan global (config/app), pengumuman, mode maintenance, susunan Beranda,
   Playlist Pilihan Editor (featured/*), perbaikan video lagu (yt/* terkunci), statistik, kelola admin.
   Semua perubahan disimpan di Firestore dan langsung berlaku untuk semua pengguna; izin dijaga firestore.rules. */

const HOME_SECTIONS = [
  { id: 'quick', label: 'Akses cepat' },
  { id: 'featured', label: 'Pilihan Editor' },
  { id: 'picks', label: 'Pilihan minggu ini (sampul editorial)' },
  { id: 'jumpback', label: 'Lanjutkan mendengarkan' },
  { id: 'foryou', label: 'Dibuat untuk kamu (Untuk Kamu & Radar Rilis)' },
  { id: 'friends', label: 'Aktivitas teman' },
  { id: 'mixes', label: 'Mix harian kamu' },
  { id: 'artistradio', label: 'Radio artis untukmu' },
  { id: 'artists', label: 'Artis favoritmu' },
  { id: 'recent', label: 'Terakhir diputar' },
  { id: 'heavy', label: 'Sering kamu putar' },
  { id: 'releases', label: 'Rilis baru dari artismu' },
  { id: 'newid', label: 'Rilis baru Indonesia' },
  { id: 'recommend', label: 'Mungkin kamu suka' },
  { id: 'morefrom', label: 'Lagi dari artis favoritmu (3 baris)' },
  { id: 'fynew', label: 'Lagu baru untukmu' },
  { id: 'fycollab', label: 'Kolaborasi artis favoritmu' },
  { id: 'rediscover', label: 'Kenangan: sudah lama tidak diputar' },
  { id: 'favgenre', label: 'Populer di genre favoritmu' },
  { id: 'top', label: 'Top lagu Indonesia' },
  { id: 'indopop', label: 'Indo Pop terpopuler' },
  { id: 'albums', label: 'Album populer' },
  { id: 'kpop', label: 'K-Pop terpopuler' },
  { id: 'charts', label: 'Chart' },
  { id: 'global', label: 'Hits dunia' },
  { id: 'radio', label: 'Radio populer' },
  { id: 'audius', label: 'Trending di Audius' },
  { id: 'jamendo', label: 'Populer di Jamendo' },
];

const RC_DEFAULT = {
  appName: 'MusikKu',
  accent: '#1ed760',
  youtubeKey: '',
  searchServer: '', // alamat server pencarian cadangan (diisi otomatis oleh server/start.sh)
  jamendoId: '',
  maintenance: { on: false, message: '' },
  announcement: { on: false, type: 'info', text: '', link: '', linkText: '', image: '', start: 0, end: 0 },
  home: { sections: HOME_SECTIONS.map((s) => ({ id: s.id, on: true })) },
  charts: CHARTS.map((c) => c.id),
  genres: GENRES.map((g) => g.id),
};

let rc = structuredClone(RC_DEFAULT);
let rcLoaded = false;

const brandName = () => rc.appName || APP_NAME;
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');

function applyRemoteConfig(data) {
  const d = data || {};
  rc = {
    ...structuredClone(RC_DEFAULT),
    ...Object.fromEntries(Object.entries(d).filter(([k]) => k in RC_DEFAULT)),
    maintenance: { ...RC_DEFAULT.maintenance, ...(d.maintenance || {}) },
    announcement: { ...RC_DEFAULT.announcement, ...(d.announcement || {}) },
    home: { sections: homeSections(d.home?.sections) },
  };
  rcLoaded = true;
  applyAccent();
  const logo = $('.logo span');
  if (logo) {
    if (brandName() === 'MusikKu') logo.replaceChildren('Musik', el('b', { text: 'Ku' }));
    else logo.textContent = brandName();
  }
  if (!store.get('ytKey', '')) state.keys.youtube = rc.youtubeKey || window.MUSIKKU_CONFIG?.youtubeKey || '';
  if (!store.get('jamendoId', '')) state.keys.jamendo = rc.jamendoId || window.MUSIKKU_CONFIG?.jamendoId || '';
  updateMaintenance();
  emit('config');
}

// Urutan section Beranda; section baru yang belum ada di konfigurasi ditambahkan di akhir
function homeSections(list) {
  const known = new Set(HOME_SECTIONS.map((s) => s.id));
  const out = (Array.isArray(list) ? list : []).filter((s) => known.has(s.id)).map((s) => ({ id: s.id, on: s.on !== false }));
  HOME_SECTIONS.forEach((s, i) => {
    if (out.some((x) => x.id === s.id)) return;
    const prev = HOME_SECTIONS.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
    out.splice(prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0, 0, { id: s.id, on: true });
  });
  return out;
}

const visibleCharts = () => CHARTS.filter((c) => (rc.charts || []).includes(c.id));
const visibleGenres = () => GENRES.filter((g) => (rc.genres || []).includes(g.id));

/* ---------- Pengumuman & maintenance ---------- */

const ANN_TYPES = { info: { label: 'Info', icon: '📣' }, promo: { label: 'Promo', icon: '♥' }, warn: { label: 'Peringatan', icon: '🛡' } };
// Link pengumuman hanya boleh ke https:// atau halaman di aplikasi (#/…), bukan javascript:, data:, dll.
const SAFE_LINK = /^(https:\/\/|#\/)/i;

function announcementBanner(a = rc.announcement, { preview = false } = {}) {
  if (!a?.on || !a.text?.trim()) return null;
  if (!preview && ((a.start && Date.now() < a.start) || (a.end && Date.now() > a.end))) return null; // di luar jadwal
  const hash = `${a.type}|${a.text}|${a.link}|${a.image}`;
  if (!preview && store.get('annDismissed', '') === hash) return null;
  const link = SAFE_LINK.test(a.link || '') ? a.link : '';
  const box = el('div', { class: `banner ${a.type in ANN_TYPES ? a.type : 'info'}${a.image ? ' has-image' : ''}`, role: 'status' },
    a.image ? el('img', { class: 'banner-img', src: a.image, alt: '', onerror: (e) => e.currentTarget.remove() }) : el('span', { class: 'banner-icon', text: ANN_TYPES[a.type]?.icon || '📣' }),
    el('div', { class: 'banner-text', text: a.text }),
    link ? el('a', { class: 'banner-link', href: link, target: link.startsWith('#') ? null : '_blank', rel: 'noopener' }, a.linkText || 'Lihat') : null,
    preview ? null : el('button', {
      class: 'icon', 'aria-label': 'Tutup pengumuman',
      onclick: () => { store.set('annDismissed', hash); box.remove(); },
    }, '✕'));
  return box;
}

function updateMaintenance() {
  let ov = $('#maint');
  const on = rc.maintenance?.on && !cloud.isAdmin;
  if (!on) {
    ov?.remove();
    document.body.classList.toggle('maint-admin', !!(rc.maintenance?.on && cloud.isAdmin));
    return;
  }
  if (!ov) {
    ov = el('div', { id: 'maint', class: 'maint' });
    document.body.append(ov);
    pausePlayback();
  }
  ov.replaceChildren(el('div', { class: 'maint-box' },
    el('img', { src: 'icons/logo.svg', alt: '' }),
    el('h1', { text: 'Sedang dalam perbaikan' }),
    el('p', { text: rc.maintenance.message || `${brandName()} sedang diperbarui. Silakan kembali sebentar lagi ya!` }),
    cloud.enabled ? el('button', { class: 'ghost', 'data-act': cloud.user ? 'switch-account' : 'signin' }, cloud.user ? `Ganti akun (${cloud.user.email} bukan admin)` : 'Masuk sebagai admin') : null));
}

/* ---------- Playlist Pilihan Editor ---------- */

const getFeatured = (id) => state.featured.find((f) => f.id === id);
const featuredCtx = (f) => ({ type: 'featured', id: f.id, name: f.name, route: `/featured/${f.id}`, art: f.tracks?.[0]?.artwork || '' });

function featuredCover(f) {
  const arts = [...new Set((f.tracks || []).map((t) => t.artwork).filter(Boolean))].slice(0, 4);
  const wrap = el('div', { class: 'fcover', style: { '--fc': isHex(f.color) ? f.color : '#1e3264' } });
  if (arts.length >= 4) wrap.append(el('div', { class: 'mosaic' }, arts.map((a) => img(a, ''))));
  else if (arts.length) wrap.append(img(arts[0], ''));
  wrap.append(el('span', { class: 'fcover-band', text: f.name }));
  return wrap;
}

function playFeatured(id, shuffle) {
  const f = getFeatured(id);
  if (!f?.tracks?.length) return toast('Playlist ini masih kosong.');
  playContext(shuffle ? shuffled(f.tracks) : f.tracks, 0, featuredCtx(f));
}

function featuredSection() {
  const list = state.featured.filter((f) => f.visible && f.tracks?.length);
  if (!list.length) return null;
  return section('Pilihan Editor', cardRow(list.map((f) => card({
    art: featuredCover(f), title: f.name, subtitle: f.desc || `${f.tracks.length} lagu`,
    onclick: () => navigate(`/featured/${f.id}`),
    onplay: ctxPlay(`featured:${f.id}`, () => playFeatured(f.id)),
    ctx: `featured:${f.id}`,
  }))));
}

function saveFeatured(id, patch) {
  return cloud.db.collection('featured').doc(id).set({ ...patch, updated: Date.now() }, { merge: true })
    .catch((err) => { toast(`Gagal menyimpan: ${err.code || err.message}`); throw err; });
}

async function createFeatured() {
  const n = state.featured.length + 1;
  const ref = cloud.db.collection('featured').doc();
  await ref.set({ name: `Pilihan Editor #${n}`, desc: '', color: '#1e3264', tracks: [], visible: false, order: n, updated: Date.now() });
  toast('Playlist editor dibuat. Tambahkan lagu lalu tampilkan di Beranda.');
  navigate(`/featured/${ref.id}`);
}

async function deleteFeatured(f) {
  if (!confirm(`Hapus playlist editor "${f.name}" untuk semua pengguna?`)) return;
  await cloud.db.collection('featured').doc(f.id).delete();
  toast('Playlist editor dihapus');
  navigate('/admin/editor', { replace: true });
}

function editFeaturedDialog(f) {
  const d = $('#dlg-featured');
  $('#ft-name').value = f.name || '';
  $('#ft-desc').value = f.desc || '';
  $('#ft-color').value = isHex(f.color) ? f.color : '#1e3264';
  $('#ft-visible').checked = !!f.visible;
  d.returnValue = '';
  d.addEventListener('close', () => {
    if (d.returnValue !== 'save') return;
    saveFeatured(f.id, {
      name: $('#ft-name').value.trim() || f.name, desc: $('#ft-desc').value.trim(),
      color: $('#ft-color').value, visible: $('#ft-visible').checked,
    }).then(() => toast('Tersimpan untuk semua pengguna'));
  }, { once: true });
  d.showModal();
}

function pageFeatured(page, id) {
  const f = getFeatured(id);
  if (!f) {
    page.classList.add('padded');
    page.append(cloud.enabled && !state.featuredLoaded ? loading(true) : el('h1', { text: 'Playlist tidak ditemukan' }));
    return;
  }
  const admin = cloud.isAdmin;
  const tracks = f.tracks || [];
  const ctxF = featuredCtx(f);
  const dur = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  setPageColor(page, isHex(f.color) ? f.color : DEFAULT_COLOR);
  page.append(pageHeader({
    cover: featuredCover(f), kind: `Pilihan Editor${admin && !f.visible ? ' • disembunyikan' : ''}`, title: f.name, desc: f.desc,
    meta: [`${brandName()} • ${tracks.length} lagu${dur ? `, ${fmtTotal(dur)}` : ''}`],
  }));
  const extra = admin ? [
    el('button', { class: 'ghost', onclick: () => editFeaturedDialog(f) }, '✎', ' Edit detail'),
    el('button', {
      class: 'ghost', onclick: () => saveFeatured(f.id, { visible: !f.visible }).then(() => toast(f.visible ? 'Disembunyikan dari Beranda' : 'Ditampilkan di Beranda')),
    }, f.visible ? 'Sembunyikan' : 'Tampilkan di Beranda'),
    el('button', { class: 'icon big', title: 'Hapus playlist', 'aria-label': 'Hapus playlist', onclick: () => deleteFeatured(f) }, '🗑'),
  ] : [];
  const removeAt = (i) => saveFeatured(f.id, { tracks: tracks.filter((_, j) => j !== i) }).then(() => toast('Lagu dihapus dari playlist'));
  page.append(content(
    actionBar({
      ctxKey: `featured:${id}`,
      onPlay: tracks.length ? () => playContext(tracks, 0, ctxF) : null,
      onShuffle: tracks.length ? () => playContext(shuffled(tracks), 0, ctxF) : null,
      extra,
    }),
    tracks.length
      ? trackList(tracks, {
        context: ctxF,
        reorder: admin ? (from, to) => {
          const next = tracks.slice();
          const [t] = next.splice(from, 1);
          next.splice(to, 0, t);
          saveFeatured(f.id, { tracks: next });
        } : null,
        menu: admin ? { onRemove: removeAt } : {},
      })
      : el('p', { class: 'muted', text: admin ? 'Belum ada lagu. Cari lagu di bawah untuk menambahkannya.' : 'Playlist ini masih kosong.' }),
    admin ? trackFinder({
      title: 'Tambahkan lagu ke playlist editor',
      have: new Set(tracks.map(keyOf)),
      onAdd: (t) => saveFeatured(f.id, { tracks: [...tracks, { ...t, addedAt: Date.now() }] }).then(() => toast(`"${t.title}" ditambahkan`)),
    }) : null,
  ));
}

// Kotak pencarian lagu katalog dengan tombol aksi per lagu
const finderMemo = new Map();
function trackFinder({ title, have = new Set(), onAdd, actionLabel = 'Tambah', key = title }) {
  const results = el('div');
  const input = el('input', { type: 'search', class: 'finder-input', placeholder: 'Cari lagu atau artis', value: finderMemo.get(key) || '' });
  const run = async () => {
    const q = input.value.trim();
    finderMemo.set(key, q);
    if (q.length < 2) return results.replaceChildren();
    results.replaceChildren(loading());
    try {
      const list = (await searchCatalog(q)).slice(0, 12);
      if (input.value.trim() !== q) return;
      results.replaceChildren(el('ul', { class: 'tracks addable' }, list.map((t) => el('li', { class: 'track', 'data-key': keyOf(t) },
        img(t.artwork),
        el('div', { class: 'meta' }, el('div', { class: 'title', text: t.title }), el('div', { class: 'artist', text: t.artist })),
        el('div', { class: 'album-col', text: cleanAlbum(t.album) }),
        have.has(keyOf(t)) && actionLabel === 'Tambah'
          ? el('span', { class: 'added', text: '✓ Sudah ada' })
          : el('button', { class: 'ghost small', onclick: (e) => { e.stopPropagation(); onAdd(t); } }, actionLabel)))));
    } catch (err) {
      results.replaceChildren(errorBox(err));
    }
  };
  input.addEventListener('input', debounce(run, 400));
  if (input.value) run();
  return el('section', { class: 'section finder' }, el('h2', { text: title }), input, results);
}

/* ---------- Perbaiki video YouTube sebuah lagu (berlaku untuk semua pengguna) ---------- */

const ytThumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

async function openFixDialog(t) {
  if (t.source !== 'catalog') return toast('Hanya lagu katalog yang dicocokkan ke YouTube.');
  const d = $('#dlg-fix');
  const body = $('#fix-body');
  const k = keyOf(t);
  const current = ytMap[k] || (await cloudGetYt(k)) || [];
  const songDur = await catalogDuration(t);

  const choose = async (id) => {
    const ids = [id, ...current.filter((x) => x !== id)].slice(0, 6);
    try {
      await cloud.db.collection('yt').doc(k).set({ ids, at: Date.now(), locked: true, by: cloud.user.email });
    } catch (err) {
      return toast(`Gagal menyimpan: ${err.code || err.message}`);
    }
    ytMap[k] = ids;
    store.set('ytMap', ytMap);
    d.close();
    toast('Video diperbaiki untuk semua pengguna');
    if (state.current && keyOf(state.current) === k) playTrack(state.current);
  };

  const row = (id, titleText, sub) => el('li', { class: 'fix-row' },
    el('img', { src: ytThumb(id), alt: '', loading: 'lazy' }),
    el('div', { class: 'meta' }, el('div', { class: 'title', text: titleText || id }), el('div', { class: 'artist', text: sub || id })),
    el('a', { class: 'ghost small', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener' }, 'Lihat'),
    el('button', { class: 'primary small', onclick: () => choose(id) }, 'Pakai ini'));

  const candidates = el('ul', { class: 'fix-list' });
  const linkInput = el('input', { type: 'text', placeholder: 'Tempel link atau ID video YouTube', class: 'finder-input' });
  body.replaceChildren(
    el('div', { class: 'fix-head' }, img(t.artwork), el('div', { class: 'meta' },
      el('div', { class: 'title', text: t.title }), el('div', { class: 'artist', text: `${t.artist}${songDur ? ` • ${fmt(songDur)}` : ''}` }))),
    el('h3', { text: 'Video yang dipakai sekarang' }),
    current.length
      ? el('ul', { class: 'fix-list' }, current.map((id, i) => row(id, i === 0 ? 'Diputar sekarang' : `Cadangan ${i}`, id)))
      : el('p', { class: 'muted', text: 'Belum pernah dicocokkan.' }),
    el('h3', { text: 'Ganti dengan video lain' }),
    el('div', { class: 'fix-link' }, linkInput, el('button', {
      class: 'primary small',
      onclick: () => {
        const id = parseYouTubeId(linkInput.value) || (/^[\w-]{11}$/.test(linkInput.value.trim()) ? linkInput.value.trim() : null);
        if (!id) return toast('Link/ID YouTube tidak valid');
        choose(id);
      },
    }, 'Pakai')),
    el('button', {
      class: 'ghost', onclick: async (e) => {
        e.currentTarget.disabled = true;
        candidates.replaceChildren(loading());
        try {
          const items = await ytSearch(`${t.artist} ${t.title}`, 8);
          const durs = await ytDurations(items.map((it) => it.id.videoId));
          candidates.replaceChildren(...items.map((it) => {
            const vd = durs[it.id.videoId];
            const diff = songDur && vd ? ` • selisih ${Math.round(Math.abs(vd - songDur))} dtk` : '';
            return row(it.id.videoId, decodeHtml(it.snippet.title), `${decodeHtml(it.snippet.channelTitle)}${vd ? ` • ${fmt(vd)}` : ''}${diff}`);
          }));
        } catch (err) {
          candidates.replaceChildren(errorBox(err));
        }
      },
    }, '🔍', ' Cari kandidat di YouTube (±101 unit kuota)'),
    candidates);
  d.showModal();
}

/* ---------- Panel Admin ---------- */

const ADMIN_TABS = [
  ['umum', 'Umum'], ['pengumuman', 'Pengumuman'], ['beranda', 'Beranda'], ['editor', 'Pilihan Editor'],
  ['lagu', 'Perbaiki Lagu'], ['notifikasi', 'Notifikasi'], ['statistik', 'Statistik'], ['admin', 'Admin'],
];

const saveConfig = (patch) => cloud.db.collection('config').doc('app').set(patch, { merge: true })
  .then(() => toast('Tersimpan & langsung berlaku untuk semua pengguna'))
  .catch((err) => toast(`Gagal menyimpan: ${err.code || err.message}`));

function field(label, input, hint) {
  return el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), input, hint ? el('small', { class: 'muted', text: hint }) : null);
}

function pageAdmin(page, tab = 'umum') {
  page.classList.add('padded', 'admin-page');
  if (!cloud.enabled) {
    page.append(el('h1', { class: 'page-title', text: 'Panel Admin' }), el('p', { class: 'muted', text: 'Firebase belum diatur.' }));
    return;
  }
  if (!cloud.user || !cloud.isAdmin) {
    page.append(el('div', { class: 'empty' },
      el('h2', { text: cloud.user ? 'Kamu tidak punya akses admin' : 'Masuk untuk membuka Panel Admin' }),
      el('p', { class: 'muted', text: cloud.user ? `Akun ${cloud.user.email} bukan admin.` : 'Gunakan akun Google admin.' }),
      cloud.user ? null : el('button', { class: 'primary', 'data-act': 'signin' }, 'Masuk dengan Google')));
    return;
  }
  page.append(el('div', { class: 'admin-head' },
    el('h1', { class: 'page-title' }, '🛡', ' Panel Admin'),
    el('span', { class: `role-badge${cloud.isSuper ? ' super' : ''}`, text: cloud.isSuper ? 'Superadmin' : 'Admin' }),
    el('span', { class: 'muted small', text: cloud.user.email })));
  if (rc.maintenance?.on) page.append(el('div', { class: 'banner warn' }, el('span', { class: 'banner-icon', text: '🛡' }), el('div', { class: 'banner-text', text: 'Mode maintenance AKTIF: pengguna biasa hanya melihat layar perbaikan.' })));
  page.append(el('nav', { class: 'tabs admin-tabs' }, ADMIN_TABS.map(([k, label]) => el('a', { class: `tab${tab === k ? ' active' : ''}`, href: `#/admin/${k}` }, label))));
  const body = el('div', { class: 'admin-body' });
  page.append(body);
  ({ umum: adminUmum, pengumuman: adminPengumuman, beranda: adminBeranda, editor: adminEditor, lagu: adminLagu, notifikasi: adminNotifikasi, statistik: adminStatistik, admin: adminAdmins }[tab] || adminUmum)(body);
}

function adminUmum(body) {
  const name = el('input', { type: 'text', value: rc.appName, maxlength: '40' });
  const accent = el('input', { type: 'color', value: isHex(rc.accent) ? rc.accent : RC_DEFAULT.accent });
  const swatches = el('div', { class: 'swatches' }, ['#1ed760', '#3cf58a', '#19b4c9', '#7c5cff', '#ff4f8b', '#ff8a00', '#ffd23f'].map((c) => el('button', {
    type: 'button', class: 'swatch', style: { background: c }, title: c,
    onclick: () => { accent.value = c; document.documentElement.style.setProperty('--accent', c); },
  })));
  accent.addEventListener('input', () => document.documentElement.style.setProperty('--accent', accent.value));
  const yt = el('input', { type: 'text', value: rc.youtubeKey || '', placeholder: 'Kosongkan untuk memakai key bawaan', autocomplete: 'off' });
  const jm = el('input', { type: 'text', value: rc.jamendoId || '', autocomplete: 'off' });
  const mOn = el('input', { type: 'checkbox' });
  mOn.checked = !!rc.maintenance.on;
  const mMsg = el('textarea', { rows: '2', maxlength: '300', placeholder: 'Pesan untuk pengguna (opsional)' }, rc.maintenance.message || '');
  body.append(
    el('div', { class: 'admin-card' }, el('h2', { text: 'Tampilan' }),
      field('Nama aplikasi', name, 'Muncul di judul tab, logo, dan teks bagikan.'),
      field('Warna aksen', el('div', { class: 'color-row' }, accent, swatches), 'Warna tombol utama, ikon aktif, dan sorotan.')),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Sumber musik' }),
      field('YouTube Data API key', yt, 'Dipakai semua pengguna untuk memutar lagu penuh. Pastikan key dibatasi ke domain aplikasi.'),
      field('Jamendo Client ID', jm)),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Mode maintenance' }),
      el('label', { class: 'check' }, mOn, ' Aktifkan (pengguna biasa melihat layar perbaikan; admin tetap bisa masuk)'),
      field('Pesan', mMsg)),
    el('div', { class: 'admin-actions' },
      el('button', {
        class: 'primary', onclick: () => saveConfig({
          appName: name.value.trim() || RC_DEFAULT.appName, accent: accent.value,
          youtubeKey: yt.value.trim(), jamendoId: jm.value.trim(),
          maintenance: { on: mOn.checked, message: mMsg.value.trim() },
        }),
      }, 'Simpan'),
      el('button', { class: 'ghost', onclick: () => { applyAccent(); renderRoute({ keepScroll: true }); } }, 'Batalkan perubahan')));
}

function adminPengumuman(body) {
  const a = rc.announcement;
  const on = el('input', { type: 'checkbox' });
  on.checked = !!a.on;
  const type = el('select', {}, Object.entries(ANN_TYPES).map(([k, v]) => {
    const o = el('option', { value: k, text: v.label });
    if (k === a.type) o.selected = true;
    return o;
  }));
  const text = el('textarea', { rows: '3', maxlength: '280', placeholder: 'Contoh: Playlist Natal sudah tersedia! 🎄' }, a.text || '');
  const link = el('input', { type: 'text', value: a.link || '', placeholder: 'https://… atau #/featured/… (opsional)' });
  const linkText = el('input', { type: 'text', value: a.linkText || '', placeholder: 'Teks tombol, mis. Dengarkan' });
  const imageIn = el('input', { type: 'text', value: a.image || '', placeholder: 'https://… gambar/banner (opsional)' });
  const toLocal = (ms) => (ms ? new Date(ms - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');
  const start = el('input', { type: 'datetime-local', value: toLocal(a.start) });
  const end = el('input', { type: 'datetime-local', value: toLocal(a.end) });
  const preview = el('div', { class: 'ann-preview' });
  const sched = el('p', { class: 'muted small' });
  const cur = () => ({
    on: true, type: type.value, text: text.value.trim(), link: link.value.trim(), linkText: linkText.value.trim(), image: imageIn.value.trim(),
    start: start.value ? new Date(start.value).getTime() : 0, end: end.value ? new Date(end.value).getTime() : 0,
  });
  const update = () => {
    const c = cur();
    preview.replaceChildren(announcementBanner(c, { preview: true }) || el('p', { class: 'muted', text: 'Tulis pengumuman untuk melihat pratinjau.' }));
    const f = (ms) => new Date(ms).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
    sched.textContent = c.start || c.end
      ? `Tampil ${c.start ? `mulai ${f(c.start)}` : 'mulai sekarang'}${c.end ? ` sampai ${f(c.end)}` : ' tanpa batas'}.${c.end && c.end < Date.now() ? ' ⚠ Waktu selesai sudah lewat.' : ''}`
      : 'Tanpa jadwal: tampil selama diaktifkan.';
  };
  for (const i of [type, text, link, linkText, imageIn, start, end]) i.addEventListener('input', update);
  update();
  body.append(el('div', { class: 'admin-card' }, el('h2', { text: 'Pengumuman di Beranda' }),
    el('label', { class: 'check' }, on, ' Tampilkan ke semua pengguna'),
    field('Jenis', type), field('Isi pengumuman', text), field('Link (opsional)', link), field('Teks tombol link', linkText),
    field('Gambar (opsional)', imageIn),
    el('div', { class: 'two-col' }, field('Tampil mulai', start), field('Tampil sampai', end)), sched,
    el('h3', { text: 'Pratinjau' }), preview),
  el('div', { class: 'admin-actions' }, el('button', {
    class: 'primary',
    onclick: () => {
      const c = cur();
      if (c.link && !SAFE_LINK.test(c.link)) return toast('Link harus diawali https:// atau #/');
      saveConfig({ announcement: { ...c, on: on.checked } });
    },
  }, 'Simpan')));
}

function adminBeranda(body) {
  const sections = rc.home.sections.map((s) => ({ ...s }));
  const charts = new Set(rc.charts);
  const genres = new Set(rc.genres);
  const list = el('ul', { class: 'order-list' });
  const render = () => list.replaceChildren(...sections.map((s, i) => {
    const cb = el('input', { type: 'checkbox', onchange: (e) => { s.on = e.target.checked; } });
    cb.checked = s.on;
    return el('li', { class: `order-row${s.on ? '' : ' off'}` },
      el('label', { class: 'check' }, cb, ' ', HOME_SECTIONS.find((x) => x.id === s.id)?.label || s.id),
      el('button', { class: 'icon', title: 'Naikkan', disabled: i === 0 ? '' : null, onclick: () => { [sections[i - 1], sections[i]] = [sections[i], sections[i - 1]]; render(); } }, icon('arrow-up')),
      el('button', { class: 'icon', title: 'Turunkan', disabled: i === sections.length - 1 ? '' : null, onclick: () => { [sections[i + 1], sections[i]] = [sections[i], sections[i + 1]]; render(); } }, icon('arrow-down')));
  }));
  render();
  const checks = (items, set) => el('div', { class: 'check-grid' }, items.map((x) => {
    const cb = el('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? set.add(x.id) : set.delete(x.id)) });
    cb.checked = set.has(x.id);
    return el('label', { class: 'check' }, cb, ' ', x.name);
  }));
  body.append(
    el('div', { class: 'admin-card' }, el('h2', { text: 'Bagian Beranda' }),
      el('p', { class: 'muted small', text: 'Centang untuk menampilkan, atur urutan dengan panah. Bagian pribadi (mix, artis favorit, riwayat) hanya muncul bila pengguna punya datanya.' }), list),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Chart yang ditampilkan' }), checks(CHARTS, charts)),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Genre di halaman Cari' }), checks(GENRES, genres)),
    el('div', { class: 'admin-actions' },
      el('button', { class: 'primary', onclick: () => saveConfig({ home: { sections }, charts: CHARTS.map((c) => c.id).filter((id) => charts.has(id)), genres: GENRES.map((g) => g.id).filter((id) => genres.has(id)) }) }, 'Simpan'),
      el('button', { class: 'ghost', onclick: () => saveConfig({ home: { sections: RC_DEFAULT.home.sections }, charts: RC_DEFAULT.charts, genres: RC_DEFAULT.genres }) }, 'Kembalikan ke bawaan')));
}

function adminEditor(body) {
  const list = state.featured;
  const move = (i, dir) => {
    const arr = list.slice();
    const j = i + dir;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    const batch = cloud.db.batch();
    arr.forEach((f, n) => batch.set(cloud.db.collection('featured').doc(f.id), { order: n + 1 }, { merge: true }));
    batch.commit().catch((err) => toast(err.code || err.message));
  };
  body.append(el('div', { class: 'admin-card' },
    el('div', { class: 'card-head' }, el('h2', { text: 'Playlist Pilihan Editor' }),
      el('button', { class: 'primary', onclick: () => createFeatured().catch((err) => toast(err.code || err.message)) }, '＋', ' Buat baru')),
    el('p', { class: 'muted small', text: 'Playlist buatan admin yang tampil di Beranda semua pengguna (bagian "Pilihan Editor").' }),
    list.length ? el('ul', { class: 'order-list' }, list.map((f, i) => el('li', { class: `order-row${f.visible ? '' : ' off'}` },
      el('a', { class: 'feat-row', href: `#/featured/${f.id}` },
        el('div', { class: 'feat-thumb' }, featuredCover(f)),
        el('div', { class: 'meta' }, el('div', { class: 'title', text: f.name }),
          el('div', { class: 'artist', text: `${(f.tracks || []).length} lagu • ${f.visible ? 'Tampil di Beranda' : 'Disembunyikan'}` }))),
      el('button', { class: 'icon', title: 'Naikkan', disabled: i === 0 ? '' : null, onclick: () => move(i, -1) }, icon('arrow-up')),
      el('button', { class: 'icon', title: 'Turunkan', disabled: i === list.length - 1 ? '' : null, onclick: () => move(i, 1) }, icon('arrow-down')))))
      : el('p', { class: 'muted', text: 'Belum ada playlist editor.' })));
}

async function adminLagu(body) {
  const fixes = el('div', {}, loading());
  body.append(
    el('div', { class: 'admin-card' }, el('h2', { text: 'Perbaiki video lagu' }),
      el('p', { class: 'muted small', text: 'Kalau sebuah lagu memutar video yang salah (cover, live, lirik yang tidak pas), pilih video yang benar. Perbaikan dikunci dan berlaku untuk semua pengguna.' }),
      state.current?.source === 'catalog' ? el('button', { class: 'ghost', onclick: () => openFixDialog(state.current) }, '🔧', ` Perbaiki lagu yang sedang diputar: ${state.current.title}`) : null),
    trackFinder({ title: 'Cari lagu yang ingin diperbaiki', onAdd: openFixDialog, actionLabel: 'Perbaiki', key: 'fix' }),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Perbaikan terakhir' }), fixes));
  try {
    const qs = await cloud.db.collection('yt').where('locked', '==', true).limit(30).get();
    const docs = qs.docs.map((d) => ({ key: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
    if (!docs.length) return fixes.replaceChildren(el('p', { class: 'muted', text: 'Belum ada perbaikan.' }));
    const ids = docs.map((d) => d.key.split(':')[1]);
    const info = await itunes('lookup', { id: ids.join(',') }).then((r) => Object.fromEntries(r.results.map((x) => [String(x.trackId), fromItunes(x)]))).catch(() => ({}));
    fixes.replaceChildren(el('ul', { class: 'fix-list' }, docs.map((d) => {
      const t = info[d.key.split(':')[1]];
      return el('li', { class: 'fix-row' },
        el('img', { src: ytThumb(d.ids[0]), alt: '' }),
        el('div', { class: 'meta' }, el('div', { class: 'title', text: t ? `${t.title} — ${t.artist}` : d.key }),
          el('div', { class: 'artist', text: `oleh ${d.by || '-'} • ${new Date(d.at).toLocaleString(LOCALE)}` })),
        t ? el('button', { class: 'ghost small', onclick: () => openFixDialog(t) }, 'Ubah') : null);
    })));
  } catch (err) {
    fixes.replaceChildren(errorBox(err));
  }
}

const TRUSTED_ART = /^https:\/\/([\w-]+\.)*(mzstatic\.com|ytimg\.com|jamendo\.com|audius\.co)\//;

async function adminStatistik(body) {
  const box = el('div', {}, loading(true));
  body.append(box);
  try {
    const days = [...Array(7)].map((_, i) => new Date(Date.now() + 7 * 3600e3 - i * 86400e3).toISOString().slice(0, 10)).reverse();
    const [users, daily, top] = await Promise.all([
      cloud.db.collection('users').get(),
      Promise.all(days.map((d) => cloud.db.collection('statDaily').doc(d).get())),
      cloud.db.collection('statTracks').orderBy('count', 'desc').limit(20).get(),
    ]);
    const startToday = Date.parse(`${todayId()}T00:00:00+07:00`);
    const profiles = users.docs.map((d) => d.data()).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    const per = daily.map((s, i) => ({ day: days[i], plays: s.data()?.plays || 0, yt: s.data()?.yt || 0 }));
    const today = per.at(-1);
    const units = today.yt * 101;
    const maxPlays = Math.max(1, ...per.map((p) => p.plays));
    const topTracks = top.docs.map((d) => {
      const x = d.data();
      const [source, ...rest] = d.id.split(':');
      // statTracks bisa ditulis siapa pun: gambar dari host lain tidak dimuat agar IP admin tidak bocor
      const artwork = TRUSTED_ART.test(x.artwork || '') ? x.artwork : '';
      return { source, id: rest.join(':'), title: x.title, artist: x.artist, artwork, count: x.count };
    });
    box.replaceChildren(
      el('div', { class: 'stat-cards' },
        statCard('Pengguna terdaftar', profiles.length),
        statCard('Aktif hari ini', profiles.filter((p) => (p.lastSeen || 0) >= startToday).length),
        statCard('Lagu diputar hari ini', today.plays),
        statCard('Diputar 7 hari', per.reduce((s, p) => s + p.plays, 0))),
      el('div', { class: 'admin-card' }, el('h2', { text: 'Kuota YouTube hari ini' }),
        el('div', { class: 'quota' }, el('div', { class: `quota-fill${units > 8000 ? ' high' : ''}`, style: { width: `${Math.min(100, units / 100)}%` } })),
        el('p', { class: 'muted small', text: `±${units.toLocaleString(LOCALE)} dari 10.000 unit (${today.yt} lagu baru dicocokkan). Lagu yang sudah ada di cache tidak memakai kuota. Reset tiap hari ±15.00 WIB.` })),
      el('div', { class: 'admin-card' }, el('h2', { text: 'Lagu diputar per hari' }),
        el('div', { class: 'bars' }, per.map((p) => el('div', { class: 'bar-col', title: `${p.day}: ${p.plays} putar` },
          el('span', { class: 'bar-val', text: String(p.plays) }),
          el('div', { class: 'bar', style: { height: `${(p.plays / maxPlays) * 100}%` } }),
          el('span', { class: 'bar-day', text: new Date(`${p.day}T12:00:00+07:00`).toLocaleDateString(LOCALE, { weekday: 'short' }) }))))),
      el('div', { class: 'admin-card' }, el('h2', { text: 'Lagu terpopuler (semua pengguna)' }),
        topTracks.length ? trackList(topTracks, { context: CTX.section('Terpopuler di aplikasi'), showAlbum: false }) : el('p', { class: 'muted', text: 'Belum ada data. Lagu dihitung setelah diputar 30 detik.' })),
      el('div', { class: 'admin-card' }, el('h2', { text: 'Pengguna terakhir aktif' }),
        el('ul', { class: 'user-list' }, profiles.slice(0, 20).map((p) => el('li', {},
          p.photo ? el('img', { src: p.photo, alt: '', referrerpolicy: 'no-referrer' }) : el('span', { class: 'acc-icon' }, '👤'),
          el('div', { class: 'meta' }, el('div', { class: 'title', text: p.name || p.email }), el('div', { class: 'artist', text: p.email })),
          el('span', { class: 'muted small', text: p.lastSeen ? new Date(p.lastSeen).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }) : '' }))))));
    $$('.tracks .track', box).forEach((li, i) => {
      const d = li.querySelector('.dur');
      if (d && topTracks[i]) d.textContent = `${topTracks[i].count}×`;
    });
  } catch (err) {
    box.replaceChildren(errorBox(err));
  }
}

function statCard(label, value) {
  return el('div', { class: 'stat-card' }, el('b', { text: Number(value).toLocaleString(LOCALE) }), el('span', { text: label }));
}

function adminAdmins(body) {
  const emails = [...cloud.adminEmails];
  const list = el('ul', { class: 'order-list' });
  const save = () => cloud.db.collection('config').doc('admins').set({ emails })
    .then(() => { cloud.adminEmails = [...emails]; toast('Daftar admin disimpan'); })
    .catch((err) => toast(`Gagal: ${err.code || err.message}`));
  const render = () => list.replaceChildren(
    el('li', { class: 'order-row' }, el('div', { class: 'meta' }, el('div', { class: 'title', text: SUPERADMIN_EMAIL }), el('div', { class: 'artist', text: 'Superadmin • tidak bisa dihapus' })), el('span', { class: 'role-badge super', text: 'Superadmin' })),
    ...emails.map((e, i) => el('li', { class: 'order-row' },
      el('div', { class: 'meta' }, el('div', { class: 'title', text: e }), el('div', { class: 'artist', text: 'Admin' })),
      cloud.isSuper ? el('button', { class: 'icon', title: 'Hapus admin', onclick: () => { emails.splice(i, 1); render(); save(); } }, '🗑') : null)));
  render();
  const input = el('input', { type: 'email', placeholder: 'email@gmail.com', class: 'finder-input' });
  body.append(el('div', { class: 'admin-card' }, el('h2', { text: 'Admin' }),
    el('p', { class: 'muted small', text: 'Admin bisa mengubah semua pengaturan, pengumuman, Beranda, playlist editor, dan memperbaiki lagu. Hanya superadmin yang bisa menambah/menghapus admin.' }),
    list,
    cloud.isSuper ? el('div', { class: 'fix-link' }, input, el('button', {
      class: 'primary small', onclick: () => {
        const e = input.value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return toast('Email tidak valid');
        if (e === SUPERADMIN_EMAIL || emails.includes(e)) return toast('Email sudah admin');
        emails.push(e);
        input.value = '';
        render();
        save();
      },
    }, 'Tambah admin')) : null));
}
