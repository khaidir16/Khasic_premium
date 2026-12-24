'use strict';
/* Dengar Bareng (Jam): beberapa perangkat memutar lagu yang sama secara sinkron lewat dokumen jams/{id}.
   Setiap anggota boleh mengontrol (putar/jeda/geser/ganti lagu/antrian); host menjadi acuan waktu. */

const jam = { id: null, data: null, unsub: null, isHost: false, applying: false, applyTimer: null, pendingSync: false, lastNowAt: 0, heartbeat: null };

const jamActive = () => !!jam.id && !!jam.data && !jam.data.ended;
const jamRef = (id = jam.id) => cloud.db.collection('jams').doc(id);
const tsMs = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : Date.now());
const stripTrack = ({ addedAt, ...t }) => t;

function jamPayload(over = {}) {
  return {
    track: state.current ? stripTrack(state.current) : null,
    pos: getTime(),
    playing: state.isPlaying,
    by: cloud.device,
    at: firebase.firestore.FieldValue.serverTimestamp(),
    ...over,
  };
}

// Posisi yang seharusnya sekarang menurut data sesi
function jamExpectedPos(now = jam.data?.now) {
  if (!now) return 0;
  return now.pos + (now.playing ? Math.max(0, (Date.now() - tsMs(now.at)) / 1000) : 0);
}

function jamPublish(over = {}) {
  if (!jamActive() || jam.applying) return;
  jamRef().update({ now: jamPayload(over), updated: Date.now() }).catch((err) => console.warn('jam', err));
}

function withApplying(fn, ms = 2500) {
  jam.applying = true;
  clearTimeout(jam.applyTimer);
  try { fn(); } finally {
    jam.applyTimer = setTimeout(() => { jam.applying = false; }, ms);
  }
}

/* ---------- Mulai, gabung, keluar ---------- */

async function startJam() {
  if (!cloud.user) { toast('Masuk dengan Google dulu untuk Dengar Bareng.'); return signIn(); }
  if (jamActive()) return navigate(`/jam/${jam.id}`);
  const me = cloud.user;
  const ref = cloud.db.collection('jams').doc();
  await ref.set({
    hostUid: me.uid, hostName: me.name, hostPhoto: me.photo || '',
    members: { [me.uid]: { name: me.name, photo: me.photo || '', at: Date.now() } },
    queue: [], now: state.current ? jamPayload() : null, open: true, ended: false, created: Date.now(), updated: Date.now(),
  });
  subscribeJam(ref.id, true);
  bumpCounter('jam');
  toast('Sesi Dengar Bareng dimulai. Undang teman dengan link!');
  inviteJam();
  navigate(`/jam/${ref.id}`);
}

async function joinJam(id) {
  if (!cloud.user) { toast('Masuk dengan Google dulu untuk bergabung.'); return signIn(); }
  if (jam.id === id) return;
  if (jam.id) await leaveJam({ silent: true });
  const me = cloud.user;
  try {
    await jamRef(id).update({ [`members.${me.uid}`]: { name: me.name, photo: me.photo || '', at: Date.now() } });
  } catch (err) {
    return toast(`Gagal bergabung: ${err.code === 'permission-denied' ? 'sesi sudah ditutup' : err.code || err.message}`);
  }
  subscribeJam(id, false);
  toast('Kamu bergabung ke Dengar Bareng 🎧');
  bumpCounter('jam');
}

async function leaveJam({ silent = false } = {}) {
  if (!jam.id) return;
  const id = jam.id;
  const host = jam.isHost;
  stopJamLocal();
  try {
    if (host) await jamRef(id).update({ ended: true, updated: Date.now() });
    else await jamRef(id).update({ [`members.${cloud.user.uid}`]: firebase.firestore.FieldValue.delete() });
  } catch (err) { console.warn('jam leave', err.code || err); }
  if (!silent) toast(host ? 'Sesi Dengar Bareng diakhiri' : 'Kamu keluar dari Dengar Bareng');
}

function stopJamLocal() {
  jam.unsub?.();
  clearInterval(jam.heartbeat);
  Object.assign(jam, { id: null, data: null, unsub: null, isHost: false, applying: false, pendingSync: false, lastNowAt: 0, heartbeat: null });
  store.set('jamId', null);
  renderJamBar();
  if (routeName() === 'jam') renderRoute({ keepScroll: true });
}

function inviteJam() {
  if (!jam.id) return;
  shareLink(`Ayo dengar musik bareng aku di ${brandName()}! 🎧`, shareUrl(`/jam/${jam.id}`));
}

function subscribeJam(id, isHost) {
  jam.id = id;
  jam.isHost = isHost;
  store.set('jamId', id);
  jam.unsub = jamRef(id).onSnapshot(onJamSnapshot, (err) => {
    console.warn('jam', err);
    toast('Sesi Dengar Bareng tidak bisa diakses.');
    stopJamLocal();
  });
  clearInterval(jam.heartbeat);
  // Host mengirim posisi terbaru berkala agar semua perangkat tetap sinkron (iklan/buffering bisa menggeser waktu)
  jam.heartbeat = setInterval(() => {
    if (jam.isHost && jamActive() && state.isPlaying && !jam.applying && state.current) {
      jamRef().update({ now: jamPayload(), updated: Date.now() }).catch(() => {});
    }
  }, 10000);
}

function onJamSnapshot(snap) {
  if (!snap.exists) { toast('Sesi Dengar Bareng sudah berakhir'); stopJamLocal(); return; }
  // Status sementara dari penulisan lokal yang belum dikonfirmasi (bisa ditolak rules) tidak dipakai untuk keputusan
  if (snap.metadata.hasPendingWrites) return;
  const d = snap.data({ serverTimestamps: 'estimate' });
  jam.data = d;
  jam.isHost = d.hostUid === cloud.user?.uid;
  if (d.ended) { toast('Sesi Dengar Bareng diakhiri oleh host'); stopJamLocal(); return; }
  if (cloud.user && !d.members?.[cloud.user.uid]) { toast('Kamu tidak lagi berada di sesi ini'); stopJamLocal(); return; }
  renderJamBar();
  emit('jam');
  const now = d.now;
  if (!now || now.by === cloud.device) return;
  const at = tsMs(now.at);
  if (at === jam.lastNowAt) return;
  jam.lastNowAt = at;
  applyJamNow(now);
}

// Ikuti perubahan dari perangkat lain
function applyJamNow(now) {
  if (!now.track) return;
  const sameTrack = state.current && keyOf(state.current) === keyOf(now.track);
  withApplying(() => {
    if (!sameTrack) {
      playTrack(now.track, now.playing);
    } else if (now.playing !== state.isPlaying && state.playback) {
      togglePlay();
    }
    jam.pendingSync = true;
  });
}

// Dipanggil tiap tick: setelah media siap, geser ke posisi sesi bila meleset
let jamDriftCheck = 0;
function syncJam() {
  if (!jamActive() || !jam.data.now?.track || !state.current || keyOf(state.current) !== keyOf(jam.data.now.track)) return;
  const ready = state.playback && getDuration() > 0 && !state.resolving;
  if (!ready) return;
  const due = jam.pendingSync || (!jam.isHost && ++jamDriftCheck % 20 === 0);
  if (!due) return;
  const exp = jamExpectedPos();
  const live = !!state.current.live;
  if (!live && Math.abs(getTime() - exp) > 2.5 && exp < getDuration() - 1) {
    withApplying(() => seek(exp), 1500);
  }
  if (jam.data.now.playing !== state.isPlaying && jam.pendingSync) withApplying(() => togglePlay(), 1500);
  jam.pendingSync = false;
}

/* ---------- Antrian bersama ---------- */

function jamQueueAdd(t, first = false) {
  const q = (jam.data.queue || []).slice();
  if (first) q.unshift(stripTrack(t)); else q.push(stripTrack(t));
  jamRef().update({ queue: q.slice(0, 100), updated: Date.now() }).then(() => toast(first ? 'Akan diputar berikutnya untuk semua' : 'Ditambahkan ke antrian bersama'));
}

function jamQueueRemove(i) {
  const q = (jam.data.queue || []).slice();
  q.splice(i, 1);
  jamRef().update({ queue: q, updated: Date.now() });
}

// Host: lanjut ke lagu berikutnya di antrian bersama
function jamAdvance() {
  const q = (jam.data.queue || []).slice();
  if (!q.length) return false;
  const t = q.shift();
  jamRef().update({ queue: q, updated: Date.now() }).catch(() => {});
  playTrack(t);
  return true;
}

/* ---------- Tampilan ---------- */

function jamMembers() {
  return Object.entries(jam.data?.members || {}).map(([uid, m]) => ({ uid, ...m })).sort((a, b) => (a.at || 0) - (b.at || 0));
}

function renderJamBar() {
  const bar = $('#jam-bar');
  if (!bar) return;
  document.body.classList.toggle('jam-on', jamActive());
  if (!jamActive()) { bar.hidden = true; bar.replaceChildren(); return; }
  const members = jamMembers();
  const others = members.filter((m) => m.uid !== cloud.user?.uid);
  bar.hidden = false;
  bar.replaceChildren(
    el('a', { class: 'jam-info', href: `#/jam/${jam.id}` },
      el('span', { class: 'jam-dot' }),
      el('div', { class: 'stack' }, members.slice(0, 4).map((m) => avatar(m))),
      el('span', { class: 'jam-text', text: others.length ? `Dengar Bareng dengan ${others.map((m) => m.name.split(' ')[0]).slice(0, 2).join(', ')}${others.length > 2 ? ` +${others.length - 2}` : ''}` : 'Dengar Bareng • menunggu teman…' })),
    el('button', { class: 'ghost small', onclick: inviteJam }, '↗', ' Undang'),
    el('button', { class: 'icon', title: jam.isHost ? 'Akhiri sesi' : 'Keluar', 'aria-label': 'Keluar dari Dengar Bareng', onclick: () => leaveJam() }, '✕'));
}

function pageJam(page, id) {
  page.classList.add('padded');
  if (jam.id !== id) {
    page.append(el('div', { class: 'empty jam-join' },
      el('div', { class: 'jam-hero', text: '🎧' }),
      el('h1', { text: 'Diundang ke Dengar Bareng' }),
      el('p', { class: 'muted', text: 'Putar lagu yang sama secara bersamaan dengan teman. Semua orang bisa memilih lagu dan mengatur antrian.' }),
      el('button', { class: 'primary', onclick: () => joinJam(id) }, cloud.user ? 'Gabung sekarang' : 'Masuk & gabung')));
    return;
  }
  if (!jam.data) { page.append(loading(true)); return; }
  const d = jam.data;
  const members = jamMembers();
  const now = d.now?.track;
  page.append(
    el('div', { class: 'jam-head' },
      el('h1', { class: 'page-title' }, '👥', ' Dengar Bareng'),
      el('span', { class: 'live-badge', text: 'LIVE' })),
    el('p', { class: 'muted', text: `Host: ${d.hostName}. Semua anggota bisa memutar, menjeda, mengganti lagu, dan menambah antrian.` }),
    el('div', { class: 'action-bar' },
      el('button', { class: 'primary', onclick: inviteJam }, '↗', ' Undang teman'),
      el('button', { class: 'ghost', onclick: () => leaveJam() }, jam.isHost ? 'Akhiri sesi' : 'Keluar')),
    section(`Anggota (${members.length})`, el('div', { class: 'people' }, members.map((m) => el('a', { class: 'person', href: `#/u/${m.uid}` },
      avatar(m, 'lg'), el('div', { class: 'title', text: m.name }), el('div', { class: 'artist', text: m.uid === d.hostUid ? 'Host' : 'Anggota' }))))),
    section('Sedang diputar', now ? trackList([now], { numbered: false, showAlbum: false, onPlay: () => togglePlay() }) : el('p', { class: 'muted', text: 'Belum ada lagu. Putar lagu apa saja, semua anggota akan ikut mendengar.' })),
    section('Antrian bersama', (d.queue || []).length
      ? trackList(d.queue, { numbered: true, showAlbum: false, onPlay: (i) => { const t = d.queue[i]; jamQueueRemove(i); playTrack(t); } })
      : el('p', { class: 'muted', text: 'Tambahkan lagu lewat menu ⋯ → "Tambahkan ke antrian". Lagu akan diputar untuk semua anggota.' })),
  );
  $$('.page .tracks', page).slice(-1)[0]?.querySelectorAll('.track').forEach((li, i) => {
    const more = li.querySelector('.more');
    if (more) more.onclick = (e) => { e.stopPropagation(); openMenu([{ icon: '✕', label: 'Hapus dari antrian bersama', action: () => jamQueueRemove(i) }], e.currentTarget); };
  });
}

// Pulihkan sesi setelah aplikasi dibuka ulang
function resumeJam() {
  const id = store.get('jamId', null);
  if (!id || !cloud.user || jam.id) return;
  jamRef(id).get().then((s) => {
    const d = s.data();
    if (!s.exists || d.ended || !d.members?.[cloud.user.uid]) { store.set('jamId', null); return; }
    subscribeJam(id, d.hostUid === cloud.user.uid);
  }).catch(() => store.set('jamId', null));
}
