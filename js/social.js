'use strict';
/* Sosial: profil publik, ikuti teman, aktivitas teman, bagikan playlist lewat link, playlist kolaborasi.
   Data: profiles/{uid} (+ /followers/{uid}), shared/{id}. Izin dijaga firestore.rules. */

const friends = new Map(); // uid -> profil (live)
let friendUnsubs = [];
let friendKey = '';
const sharedSubs = new Map(); // sharedId -> unsubscribe
const sharedDocs = new Map(); // sharedId -> data terakhir

const profileRef = (uid) => cloud.db.collection('profiles').doc(uid);
const isFollowingUser = (uid) => state.following.some((f) => f.uid === uid);
const shareUrl = (path) => `${location.origin}${location.pathname}#${path}`;

/* ---------- Profil & aktivitas ---------- */

function ensurePublicProfile(user) {
  profileRef(user.uid).set({
    name: user.displayName || (user.email || '').split('@')[0], photo: user.photoURL || '',
    shareActivity: state.shareActivity, updated: Date.now(),
  }, { merge: true }).catch(() => {});
}

const publishNowPlaying = debounce(() => {
  if (!cloud.user || !cloud.db) return;
  const t = state.current;
  const np = state.shareActivity && t ? {
    title: t.title, artist: t.artist || '', artwork: t.artwork || '', key: keyOf(t), source: t.source, id: String(t.id),
    artistId: t.artistId || '', albumId: t.albumId || '', at: Date.now(), playing: state.isPlaying,
  } : null;
  profileRef(cloud.user.uid).set({ nowPlaying: np, shareActivity: state.shareActivity, updated: Date.now() }, { merge: true }).catch(() => {});
}, 2500);

function setShareActivity(on) {
  state.shareActivity = on;
  store.set('shareActivity', on);
  publishNowPlaying();
  publishTaste(true);
}

/* ---------- Ikuti teman ---------- */

async function toggleFollowUser(p) {
  if (!cloud.user) return signIn();
  if (p.uid === cloud.user.uid) return;
  const me = cloud.user;
  const ref = profileRef(p.uid).collection('followers').doc(me.uid);
  if (isFollowingUser(p.uid)) {
    state.following = state.following.filter((f) => f.uid !== p.uid);
    ref.delete().catch(() => {});
    toast(`Berhenti mengikuti ${p.name}`);
  } else {
    state.following.unshift({ uid: p.uid, name: p.name, photo: p.photo || '', addedAt: Date.now() });
    ref.set({ name: me.name, photo: me.photo || '', at: Date.now() }).catch(() => {});
    toast(`Mengikuti ${p.name}`);
  }
  store.set('following', state.following);
  libraryChanged();
}

function watchFriends() {
  const key = cloud.user ? state.following.map((f) => f.uid).slice(0, 30).join(',') : '';
  if (key === friendKey) return;
  friendKey = key;
  friendUnsubs.forEach((u) => u());
  friendUnsubs = [];
  friends.clear();
  if (!key) { emit('friends'); return; }
  for (const uid of key.split(',')) {
    friendUnsubs.push(profileRef(uid).onSnapshot((snap) => {
      if (snap.exists) friends.set(uid, { uid, ...snap.data() });
      else friends.delete(uid);
      emit('friends');
    }, () => {}));
  }
}

function timeAgo(ts) {
  const m = Math.floor((Date.now() - ts) / 60e3);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} j`;
  return `${Math.floor(h / 24)} hr`;
}

const npTrack = (np) => ({
  source: np.source, id: np.id, title: np.title, artist: np.artist, artwork: np.artwork, artistId: np.artistId, albumId: np.albumId,
});

function activityList() {
  const list = [...friends.values()].filter((f) => f.nowPlaying).sort((a, b) => b.nowPlaying.at - a.nowPlaying.at);
  if (!list.length) return el('p', { class: 'muted', text: 'Belum ada aktivitas dari teman yang kamu ikuti.' });
  return el('ul', { class: 'activity' }, list.map((f) => {
    const np = f.nowPlaying;
    const live = np.playing && Date.now() - np.at < 15 * 60e3;
    const playable = np.source === 'catalog' || np.source === 'youtube';
    return el('li', {},
      el('a', { class: 'act-avatar', href: `#/u/${f.uid}` }, avatar(f), live ? el('span', { class: 'act-live', title: 'Sedang mendengarkan' }) : null),
      el('div', { class: 'meta' },
        el('a', { class: 'title link', href: `#/u/${f.uid}`, text: f.name }),
        el('div', { class: 'artist' }, el('b', { text: np.title }), ` • ${np.artist}`),
        el('div', { class: 'act-time', text: live ? 'Sedang mendengarkan' : timeAgo(np.at) })),
      playable ? el('button', { class: 'icon', title: 'Putar', 'aria-label': `Putar ${np.title}`, onclick: () => playContext([npTrack(np)], 0, CTX.section(`Dari ${f.name}`)) }, '▶') : null);
  }));
}

function friendActivitySection() {
  if (!cloud.user || !state.following.length) return null;
  return section('Aktivitas teman', el('div', { class: 'activity-box' }, activityList()), { label: 'Lihat semua', onclick: () => navigate('/friends') });
}

function avatar(p, cls = '') {
  return p.photo
    ? el('img', { class: `avatar ${cls}`, src: p.photo, alt: '', referrerpolicy: 'no-referrer', onerror: (e) => e.currentTarget.replaceWith(avatarLetter(p, cls)) })
    : avatarLetter(p, cls);
}
const avatarLetter = (p, cls) => el('span', { class: `avatar letter ${cls}`, text: (p.name || '?').trim().charAt(0).toUpperCase() });

function pageFriends(page) {
  page.classList.add('padded');
  page.append(el('h1', { class: 'page-title', text: 'Aktivitas teman' }));
  if (!cloud.user) {
    page.append(el('div', { class: 'empty' }, el('h2', { text: 'Masuk untuk melihat aktivitas teman' }), el('button', { class: 'primary', 'data-act': 'signin' }, 'Masuk dengan Google')));
    return;
  }
  page.append(
    el('div', { class: 'info-box' }, 'Bagikan link profilmu agar teman bisa mengikutimu. ',
      el('button', { class: 'ghost', onclick: () => shareLink(`Profil ${cloud.user.name} di ${brandName()}`, shareUrl(`/u/${cloud.user.uid}`)) }, '↗', ' Bagikan profil')),
    section('Sedang & baru saja didengarkan', el('div', { class: 'activity-box' }, activityList())),
    state.following.length
      ? section('Yang kamu ikuti', el('div', { class: 'people' }, state.following.map((f) => personCard(f))))
      : el('p', { class: 'muted', text: 'Kamu belum mengikuti siapa pun.' }),
    el('label', { class: 'check activity-toggle' }, (() => {
      const cb = el('input', { type: 'checkbox', onchange: (e) => { setShareActivity(e.target.checked); toast(e.target.checked ? 'Aktivitasmu terlihat oleh pengikut' : 'Aktivitasmu disembunyikan'); } });
      cb.checked = state.shareActivity;
      return cb;
    })(), ' Tampilkan lagu yang sedang kuputar ke pengikutku'));
}

function personCard(p) {
  return el('a', { class: 'person', href: `#/u/${p.uid}` }, avatar(p, 'lg'), el('div', { class: 'title', text: p.name }), el('div', { class: 'artist', text: 'Profil' }));
}

async function pageProfile(page, uid) {
  const head = loading(true);
  page.append(head);
  if (!cloud.enabled || !(await initCloud())) { head.replaceWith(content(el('p', { class: 'muted', text: 'Fitur akun belum aktif.' }))); return; }
  let p;
  let followers = 0;
  let playlists = [];
  try {
    const [snap, fol, sh] = await Promise.all([
      profileRef(uid).get(),
      profileRef(uid).collection('followers').get(),
      cloud.db.collection('shared').where('ownerUid', '==', uid).limit(30).get(),
    ]);
    if (!snap.exists) { head.replaceWith(content(el('h2', { text: 'Profil tidak ditemukan' }))); return; }
    p = { uid, ...snap.data() };
    followers = fol.size;
    playlists = sh.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  } catch (err) {
    head.replaceWith(content(errorBox(err)));
    return;
  }
  const mine = cloud.user?.uid === uid;
  setPageColor(page, p.photo ? dominantColor(p.photo) : 'rgb(80, 56, 160)');
  head.replaceWith(pageHeader({
    cover: avatar(p, 'xl'), round: true, kind: 'Profil', title: p.name,
    meta: [`${playlists.length} playlist publik • ${followers} pengikut${mine ? ` • mengikuti ${state.following.length}` : ''}`],
  }));
  const followBtn = mine ? null : el('button', {
    class: `ghost follow${isFollowingUser(uid) ? ' on' : ''}`,
    onclick: async () => { await toggleFollowUser(p); renderRoute({ keepScroll: true }); },
  }, isFollowingUser(uid) ? 'Mengikuti' : 'Ikuti');
  const np = p.nowPlaying;
  page.append(content(
    el('div', { class: 'action-bar' }, followBtn,
      mine ? null : el('a', { class: 'ghost', href: `#/blend/${uid}` }, '♫', ' Blend'),
      el('button', { class: 'ghost', onclick: () => shareLink(`Profil ${p.name} di ${brandName()}`, shareUrl(`/u/${uid}`)) }, '↗', ' Bagikan profil'),
      mine ? el('a', { class: 'ghost', href: '#/friends' }, '👥', ' Aktivitas teman') : null),
    mine ? accountSection() : null,
    p.badges?.length || mine ? section('Pencapaian', badgeRow(mine ? topBadgeIds() : p.badges)
      || el('p', { class: 'muted', text: 'Belum ada lencana. Dengarkan lagu untuk mendapatkannya!' }),
    mine ? { label: 'Lihat semua', onclick: () => navigate('/badges') } : null) : null,
    np && (mine || p.shareActivity) ? section(np.playing && Date.now() - np.at < 15 * 60e3 ? 'Sedang mendengarkan' : 'Terakhir didengarkan',
      trackList([npTrack(np)], { numbered: false, showAlbum: false, context: CTX.section(`Dari ${p.name}`) })) : null,
    section('Playlist publik', playlists.length
      ? cardRow(playlists.map((x) => card({
        art: sharedCover(x), title: x.name, subtitle: `${(x.tracks || []).length} lagu${x.collab ? ' • Kolaboratif' : ''}`,
        onclick: () => navigate(`/p/${x.id}`),
      })))
      : el('p', { class: 'muted', text: mine ? 'Bagikan playlist dari menu ⋯ di halaman playlist.' : 'Belum ada playlist publik.' })),
  ));
}

/* ---------- Playlist yang dibagikan & kolaborasi ---------- */

function sharedCover(x) {
  const arts = [...new Set((x.tracks || []).map((t) => t.artwork).filter(Boolean))].slice(0, 4);
  if (arts.length >= 4) return el('div', { class: 'mosaic' }, arts.map((a) => img(a, '')));
  if (arts.length) return img(arts[0], '');
  return el('div', { class: 'gcover empty' }, el('span', { text: '♪' }));
}

const isReadonly = (p) => p?.role === 'viewer';

async function sharePlaylist(pid, { collab } = {}) {
  if (!cloud.user) { toast('Masuk dengan Google dulu untuk membagikan playlist.'); return signIn(); }
  const p = getPlaylist(pid);
  if (!p) return;
  if (!p.sharedId) {
    const now = Date.now();
    const ref = cloud.db.collection('shared').doc();
    await ref.set({
      ownerUid: cloud.user.uid, ownerName: cloud.user.name, ownerPhoto: cloud.user.photo || '',
      name: p.name, desc: p.desc || '', tracks: p.tracks, collab: !!collab, collaborators: [], members: {},
      updated: now, lastBy: cloud.device,
    });
    p.sharedId = ref.id;
    p.role = 'owner';
    p.updated = now;
    p.syncedAt = now;
    savePlaylists();
  } else if (collab !== undefined && p.role === 'owner') {
    await cloud.db.collection('shared').doc(p.sharedId).update({ collab: !!collab });
  }
  const link = shareUrl(`/p/${p.sharedId}`);
  shareLink(collab ? `Ayo isi playlist "${p.name}" bareng aku di ${brandName()}!` : `Playlist "${p.name}" di ${brandName()}`, link);
  watchSharedPlaylists();
}

async function setCollab(pid, on) {
  const p = getPlaylist(pid);
  if (!p?.sharedId || p.role !== 'owner') return sharePlaylist(pid, { collab: on });
  await cloud.db.collection('shared').doc(p.sharedId).update({ collab: on });
  toast(on ? 'Playlist sekarang kolaboratif. Bagikan link untuk mengundang teman.' : 'Kolaborasi dimatikan');
  if (on) shareLink(`Ayo isi playlist "${p.name}" bareng aku di ${brandName()}!`, shareUrl(`/p/${p.sharedId}`));
}

async function unsharePlaylist(pid) {
  const p = getPlaylist(pid);
  if (!p?.sharedId || p.role !== 'owner') return;
  if (!confirm('Berhenti membagikan? Link tidak bisa dibuka lagi dan kolaborator kehilangan akses.')) return;
  const id = p.sharedId;
  delete p.sharedId;
  delete p.role;
  delete p.syncedAt;
  savePlaylists();
  sharedSubs.get(id)?.();
  sharedSubs.delete(id);
  await cloud.db.collection('shared').doc(id).delete().catch(() => {});
  toast('Playlist tidak dibagikan lagi');
}

async function leaveShared(pid) {
  const p = getPlaylist(pid);
  if (!p?.sharedId) return;
  if (p.role === 'collab' && cloud.user) {
    const uid = cloud.user.uid;
    await cloud.db.collection('shared').doc(p.sharedId).update({
      collaborators: firebase.firestore.FieldValue.arrayRemove(uid),
      [`members.${uid}`]: firebase.firestore.FieldValue.delete(),
    }).catch(() => {});
  }
  sharedSubs.get(p.sharedId)?.();
  sharedSubs.delete(p.sharedId);
  state.playlists = state.playlists.filter((x) => x.id !== pid);
  savePlaylists();
  toast(p.role === 'collab' ? 'Kamu keluar dari playlist kolaborasi' : 'Dihapus dari Koleksi Kamu');
  navigate('/library', { replace: true });
}

const localForShared = (id) => state.playlists.find((p) => p.sharedId === id);

function adoptShared(id, d, role) {
  const existing = localForShared(id);
  if (existing) { existing.role = role; savePlaylists(); return existing; }
  const p = {
    id: uid(), sharedId: id, role, name: d.name, desc: d.desc || '', tracks: d.tracks || [],
    ownerUid: d.ownerUid, ownerName: d.ownerName, created: Date.now(), updated: d.updated || Date.now(), syncedAt: d.updated || Date.now(),
  };
  state.playlists.unshift(p);
  savePlaylists();
  watchSharedPlaylists();
  return p;
}

async function joinShared(id) {
  if (!cloud.user) { toast('Masuk dengan Google dulu untuk bergabung.'); return signIn(); }
  const ref = cloud.db.collection('shared').doc(id);
  const me = cloud.user;
  try {
    await ref.update({
      collaborators: firebase.firestore.FieldValue.arrayUnion(me.uid),
      [`members.${me.uid}`]: { name: me.name, photo: me.photo || '' },
    });
  } catch (err) {
    return toast(`Gagal bergabung: ${err.code || err.message}`);
  }
  const snap = await ref.get();
  const p = adoptShared(id, snap.data(), 'collab');
  toast('Kamu sekarang kolaborator playlist ini 🎉');
  navigate(`/playlist/${p.id}`, { replace: true });
}

function saveSharedCopy(id, d) {
  const p = adoptShared(id, d, 'viewer');
  toast('Disimpan ke Koleksi Kamu (diperbarui otomatis)');
  navigate(`/playlist/${p.id}`, { replace: true });
}

// Sambungkan setiap playlist lokal yang dibagikan dengan dokumen shared/{id} (dua arah)
function watchSharedPlaylists() {
  if (!cloud.db) return;
  const want = new Set(state.playlists.filter((p) => p.sharedId).map((p) => p.sharedId));
  for (const [id, unsub] of sharedSubs) if (!want.has(id)) { unsub(); sharedSubs.delete(id); }
  for (const id of want) {
    if (sharedSubs.has(id)) continue;
    sharedSubs.set(id, cloud.db.collection('shared').doc(id).onSnapshot((snap) => applySharedRemote(id, snap), () => {}));
  }
}

function applySharedRemote(id, snap) {
  const p = localForShared(id);
  if (!p) return;
  if (!snap.exists) {
    if (p.role === 'owner') return;
    // Pastikan ke server: penulisan lokal yang ditolak rules bisa sesaat terlihat seperti terhapus
    cloud.db.waitForPendingWrites()
      .then(() => cloud.db.collection('shared').doc(id).get({ source: 'server' }))
      .then((s) => { if (!s.exists && localForShared(id) === p) convertSharedToCopy(p); })
      .catch(() => {});
    return;
  }
  applySharedData(id, p, snap);
}

function convertSharedToCopy(p) {
  delete p.sharedId;
  delete p.role;
  p.name = `${p.name} (salinan)`;
  savePlaylists();
  toast(`"${p.name}" tidak dibagikan lagi oleh pemiliknya. Disimpan sebagai salinan.`);
}

function applySharedData(id, p, snap) {
  const d = snap.data();
  sharedDocs.set(id, d);
  if (snap.metadata.hasPendingWrites || d.lastBy === cloud.device) {
    emit('shared');
    return;
  }
  if ((d.updated || 0) <= (p.syncedAt || 0)) { emit('shared'); return; }
  p.name = d.name;
  p.desc = d.desc || '';
  p.tracks = d.tracks || [];
  p.updated = d.updated;
  p.syncedAt = d.updated;
  p.ownerName = d.ownerName;
  savePlaylists();
  emit('shared');
}

const pushShared = debounce(async () => {
  if (!cloud.user || !cloud.db) return;
  for (const p of state.playlists) {
    if (!p.sharedId || !['owner', 'collab'].includes(p.role) || (p.updated || 0) <= (p.syncedAt || 0)) continue;
    const ref = cloud.db.collection('shared').doc(p.sharedId);
    const data = p.role === 'owner'
      ? { name: p.name, desc: p.desc || '', tracks: p.tracks, updated: p.updated, lastBy: cloud.device, ownerName: cloud.user.name, ownerPhoto: cloud.user.photo || '' }
      : { tracks: p.tracks, updated: p.updated, lastBy: cloud.device };
    try {
      await ref.update(data);
      p.syncedAt = p.updated;
    } catch (err) {
      console.warn('shared push', err);
    }
  }
}, 1200);

// Bagian tambahan di halaman playlist lokal yang dibagikan
function sharedInfoRow(p) {
  if (!p.sharedId) return null;
  const d = sharedDocs.get(p.sharedId);
  const members = Object.entries(d?.members || {}).map(([u, m]) => ({ uid: u, ...m }));
  const owner = d ? { uid: d.ownerUid, name: d.ownerName, photo: d.ownerPhoto } : null;
  return el('div', { class: 'shared-row' },
    el('span', { class: 'chip' }, '↗', p.role === 'viewer' ? ' Disimpan dari teman' : ' Dibagikan'),
    d?.collab ? el('span', { class: 'chip collab' }, '👥', ' Kolaboratif') : null,
    owner ? el('a', { class: 'people-inline', href: `#/u/${owner.uid}`, title: `Dibuat oleh ${owner.name}` }, avatar(owner), el('span', { text: owner.name })) : null,
    members.length ? el('div', { class: 'stack' }, members.slice(0, 6).map((m) => el('a', { href: `#/u/${m.uid}`, title: m.name }, avatar(m)))) : null,
    members.length ? el('span', { class: 'muted small', text: `${members.length} kolaborator` }) : null);
}

function sharedMenuItems(p) {
  const items = [];
  if (!p.sharedId || p.role === 'owner') {
    items.push({ icon: '↗', label: p.sharedId ? 'Salin/bagikan link playlist' : 'Bagikan playlist (link)', action: () => sharePlaylist(p.id) });
    const collab = sharedDocs.get(p.sharedId)?.collab;
    items.push({ icon: '👥', label: collab ? 'Matikan kolaborasi' : 'Jadikan playlist kolaborasi', action: () => setCollab(p.id, !collab) });
    if (p.sharedId) items.push({ icon: '✕', label: 'Berhenti membagikan', action: () => unsharePlaylist(p.id) });
  } else {
    items.push({ icon: '↗', label: 'Bagikan link playlist', action: () => shareLink(`Playlist "${p.name}"`, shareUrl(`/p/${p.sharedId}`)) });
    items.push({ icon: '⎋', label: p.role === 'collab' ? 'Keluar dari kolaborasi' : 'Hapus dari Koleksi Kamu', action: () => leaveShared(p.id) });
  }
  return items;
}

// Halaman publik playlist yang dibagikan: #/p/{id}
async function pageShared(page, id) {
  const local = localForShared(id);
  if (local) return navigate(`/playlist/${local.id}`, { replace: true });
  const head = loading(true);
  page.append(head);
  if (!(await initCloud())) { head.replaceWith(content(el('p', { class: 'muted', text: 'Fitur ini belum aktif.' }))); return; }
  let d;
  try {
    const snap = await cloud.db.collection('shared').doc(id).get();
    if (!snap.exists) { head.replaceWith(content(el('div', { class: 'empty' }, el('h2', { text: 'Playlist tidak ditemukan' }), el('p', { class: 'muted', text: 'Mungkin pemiliknya sudah berhenti membagikan.' })))); return; }
    d = snap.data();
  } catch (err) {
    head.replaceWith(content(errorBox(err)));
    return;
  }
  const tracks = d.tracks || [];
  const ctxS = { type: 'shared', id, name: d.name, route: `/p/${id}` };
  const dur = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  setPageColor(page, dominantColor(tracks[0]?.artwork));
  head.replaceWith(pageHeader({
    cover: sharedCover(d), kind: d.collab ? 'Playlist kolaborasi' : 'Playlist', title: d.name, desc: d.desc,
    meta: [el('a', { class: 'link strong', href: `#/u/${d.ownerUid}` }, d.ownerName), ` • ${tracks.length} lagu${dur ? `, ${fmtTotal(dur)}` : ''}`],
  }));
  const isMember = cloud.user && (d.ownerUid === cloud.user.uid || (d.collaborators || []).includes(cloud.user.uid));
  page.append(content(
    actionBar({
      ctxKey: `shared:${id}`,
      onPlay: tracks.length ? () => playContext(tracks, 0, ctxS) : null,
      onShuffle: tracks.length ? () => playContext(shuffled(tracks), 0, ctxS) : null,
      extra: [
        d.collab && !isMember ? el('button', { class: 'primary', onclick: () => joinShared(id) }, '👥', ' Gabung sebagai kolaborator') : null,
        isMember ? el('button', { class: 'ghost', onclick: () => adoptShared(id, d, d.ownerUid === cloud.user.uid ? 'owner' : 'collab') && navigate(`/playlist/${localForShared(id).id}`) }, 'Buka di Koleksi') : null,
        !isMember ? el('button', { class: 'ghost', onclick: () => saveSharedCopy(id, d) }, '＋', ' Simpan ke Koleksi') : null,
        el('button', { class: 'icon big', title: 'Bagikan', 'aria-label': 'Bagikan', onclick: () => shareLink(`Playlist "${d.name}"`, shareUrl(`/p/${id}`)) }, '↗'),
      ],
    }),
    tracks.length ? trackList(tracks, { context: ctxS }) : el('p', { class: 'muted', text: 'Playlist ini masih kosong.' }),
  ));
}

/* ---------- Halaman Akun (/me) ---------- */

function accountTile(icon, label, { href, onclick, cls = '' } = {}) {
  return el(href ? 'a' : 'button', { class: `acct-tile ${cls}`, href: href ? `#${href}` : null, type: href ? null : 'button', onclick }, el('span', { class: 'acct-icon', text: icon }), el('span', { text: label }));
}

function accountSection() {
  return el('div', {}, section('Akun', el('div', { class: 'acct-grid' },
    cloud.isAdmin ? accountTile('🛡', cloud.isSuper ? 'Panel Admin (superadmin)' : 'Panel Admin', { href: '/admin', cls: 'accent' }) : null,
    accountTile('👥', 'Aktivitas teman', { href: '/friends' }),
    accountTile('♫', 'Blend dengan teman', { href: '/blend' }),
    accountTile('🎧', jamActive() ? 'Buka Dengar Bareng' : 'Dengar Bareng', { onclick: () => (jamActive() ? navigate(`/jam/${jam.id}`) : startJam()) }),
    accountTile('🕘', 'Riwayat putar', { href: '/history' }),
    accountTile('📊', 'Statistik & Wrapped', { href: '/stats' }),
    accountTile('🏅', 'Pencapaian', { href: '/badges' }),
    accountTile('⚙', 'Pengaturan', { onclick: openSettings }),
    accountTile('🔄', 'Sinkronkan sekarang', { onclick: () => pushLibrary(true).then(() => toast('Koleksi tersinkron')).catch((e) => toast(e.message)) }),
    accountTile('⎋', 'Keluar', { onclick: signOut, cls: 'danger' }))),
  installCard({ force: true }));
}

function pageMe(page) {
  if (cloud.user) return navigate(`/u/${cloud.user.uid}`, { replace: true });
  page.classList.add('padded');
  if (cloud.enabled && !cloud.authResolved) {
    page.append(loading(true));
    return;
  }
  page.append(
    el('div', { class: 'me-hero' },
      el('img', { src: 'icons/logo.svg', alt: '' }),
      el('h1', { text: cloud.enabled ? `Masuk ke ${brandName()}` : 'Akun' }),
      el('p', { class: 'muted', text: cloud.enabled
        ? 'Simpan playlist & lagu yang disukai di semua perangkatmu, ikuti teman, dan Dengar Bareng.'
        : 'Fitur akun belum aktif.' }),
      cloud.enabled ? el('button', { class: 'primary google-btn', 'data-act': 'signin' }, 'Masuk dengan Google') : null,
      cloud.enabled && !isMobileDevice()
        ? el('button', { class: 'ghost qr-btn', 'data-act': 'qr-login' }, '📱 Masuk dengan kode QR dari HP') : null,
      cloud.enabled && (isMobileDevice() || isStandalone())
        ? el('p', { class: 'muted small', text: 'Halaman login Google dibuka di tab ini, lalu kamu otomatis kembali ke sini.' }) : null),
    installCard({ force: true }) || '',
    el('div', { class: 'acct-grid' },
      accountTile('🕘', 'Riwayat putar', { href: '/history' }),
      accountTile('📊', 'Statistik & Wrapped', { href: '/stats' }),
      accountTile('🏅', 'Pencapaian', { href: '/badges' }),
      accountTile('⚙', 'Pengaturan', { onclick: openSettings })));
}
