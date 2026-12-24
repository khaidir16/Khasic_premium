'use strict';
/* Kontrol dari perangkat (ala Spotify Connect): perangkat dengan akun yang sama saling terlihat; satu perangkat
   bisa mengendalikan pemutaran di perangkat lain atau memindahkan lagu ke sana. Data: users/{uid}/devices/{id}. */

const ONLINE_MS = 7 * 60e3;
const HEARTBEAT_MS = 3 * 60e3;
const connect = {
  remote: null, // perangkat yang sedang dikendalikan { id, name, type }
  remoteState: null, remoteRecv: 0, blockedShown: 0, blockedAt: 0,
  devices: [], lastCmd: '', unsubList: null, unsubRemote: null,
};
const remoteActive = () => !!connect.remote;

const devRef = (id) => cloud.db.collection('users').doc(cloud.user.uid).collection('devices').doc(id);
const devCol = () => cloud.db.collection('users').doc(cloud.user.uid).collection('devices');

function deviceInfo() {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const os = /iPhone/.test(ua) ? 'iPhone' : ipad ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Perangkat';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const type = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /iPhone|Android/.test(ua) ? 'phone' : 'computer';
  const app = isStandalone() ? (os === 'Android' ? 'Aplikasi Android' : 'Aplikasi') : browser;
  return { name: `${os} • ${app}`, type };
}

const TRACK_FIELDS = ['source', 'id', 'title', 'artist', 'artistId', 'album', 'albumId', 'artwork', 'duration', 'preview', 'src', 'live', 'link', 'explicit'];
const packTrack = (t) => (t ? Object.fromEntries(TRACK_FIELDS.filter((k) => t[k] !== undefined && t[k] !== null && t[k] !== '')
  .map((k) => [k, k === 'id' ? String(t[k]) : t[k]])) : null);
const packCtx = (c) => (c ? Object.fromEntries(['type', 'id', 'name', 'route', 'art', 'color'].filter((k) => c[k] != null).map((k) => [k, c[k]])) : null);

// Antrian yang dikirim ke perangkat lain: lagu sekarang + maks. 100 berikutnya
function packQueue() {
  if (state.fromUserQueue || state.index < 0 || !state.queue[state.index]) return { queue: [packTrack(state.current)], index: 0 };
  return { queue: state.queue.slice(state.index, state.index + 100).map(packTrack), index: 0 };
}

/* ---------- Kehadiran & status perangkat ini ---------- */

function deviceStatePayload() {
  if (remoteActive() || !state.current || !state.loaded) return { track: null, playing: false };
  return {
    track: packTrack(state.current), playing: !!state.isPlaying, pos: Math.round(getTime() * 10) / 10,
    dur: Math.round(getDuration()), at: Date.now(), vol: state.volume, ctx: state.context?.name || '',
    ...(connect.blockedAt && Date.now() - connect.blockedAt < 15e3 ? { blocked: connect.blockedAt } : {}),
  };
}

const publishDevice = debounce(() => {
  if (!cloud.user || !cloud.db) return;
  const info = deviceInfo();
  devRef(cloud.device).set({ ...info, lastSeen: Date.now(), state: deviceStatePayload() }, { merge: true })
    .catch((err) => console.warn('perangkat', err));
}, 700);

function startConnect() {
  if (!cloud.user || !cloud.db) return;
  publishDevice();
  const beat = setInterval(() => {
    if (document.visibilityState === 'visible' || state.isPlaying) publishDevice();
  }, HEARTBEAT_MS);
  // Perintah dari perangkat lain masuk lewat dokumen perangkat ini
  const unsubSelf = devRef(cloud.device).onSnapshot((snap) => {
    const c = snap.data()?.cmd;
    if (!c?.id || c.id === connect.lastCmd || c.from === cloud.device || Date.now() - (c.at || 0) > 60e3) return;
    connect.lastCmd = c.id;
    runCommand(c).catch((err) => console.warn('perintah', err));
  }, (err) => console.warn('perangkat', err));
  cloud.unsubs.push(unsubSelf, () => clearInterval(beat), () => leaveRemote({ silent: true }));
  // Bersihkan perangkat yang sudah 30 hari tidak aktif
  devCol().where('lastSeen', '<', Date.now() - 30 * 86400e3).get()
    .then((qs) => qs.forEach((d) => d.ref.delete().catch(() => {}))).catch(() => {});
}

function sendCmd(id, action, extra = {}) {
  const cmd = { id: uid(), action, from: cloud.device, at: Date.now(), ...extra };
  return devRef(id).update({ cmd }).catch((err) => {
    toast(err.code === 'not-found' ? 'Perangkat itu sudah tidak aktif.' : `Gagal mengirim perintah: ${err.message}`);
    throw err;
  });
}

// Jalankan setelah lagu siap diputar (untuk melanjutkan di posisi yang sama)
function whenReady(fn, ms = 15000) {
  const until = Date.now() + ms;
  const t = setInterval(() => {
    if ((state.playback && getDuration() > 0) || Date.now() > until) { clearInterval(t); fn(); }
  }, 300);
}

// Browser bisa menolak memutar tanpa sentuhan pengguna (terutama iPhone): laporkan ke pengendali
function watchAutoplay() {
  setTimeout(() => {
    if (!state.isPlaying && state.loaded) {
      connect.blockedAt = Date.now();
      publishDevice();
      toast('Perangkat lain ingin memutar lagu di sini. Ketuk ▶ untuk mulai.');
    }
  }, 7000);
}

async function runCommand(c) {
  const unpackQueue = () => (c.queue || []).filter((t) => t?.source && t?.id);
  switch (c.action) {
    case 'play': if (!state.isPlaying) { togglePlay(); watchAutoplay(); } break;
    case 'pause': if (state.isPlaying) pausePlayback(); break;
    case 'next': next(false); break;
    case 'prev': prev(); break;
    case 'seek': seek(Number(c.pos) || 0); break;
    case 'volume': setVolume(Math.max(0, Math.min(100, Number(c.vol) || 0))); break;
    case 'enqueue': if (c.track?.id) (c.next ? playNext : addToQueue)(c.track); break;
    case 'load': {
      const q = unpackQueue();
      if (q.length) { playContext(q, Math.min(c.index || 0, q.length - 1), c.ctx || null); watchAutoplay(); }
      break;
    }
    case 'transfer': {
      const q = unpackQueue();
      if (!q.length) break;
      if (remoteActive()) leaveRemote({ silent: true });
      setStartAt(Number(c.pos) || 0); // mulai langsung dari posisi yang sama
      playContext(q, Math.min(c.index || 0, q.length - 1), c.ctx || null);
      if (c.playing === false) whenReady(() => pausePlayback());
      if (c.playing !== false) watchAutoplay();
      toast(`Diputar di sini dari ${c.fromName || 'perangkat lain'}`);
      break;
    }
    case 'handoff': // pindahkan lagu yang sedang diputar di sini ke perangkat lain
      if (c.to && state.current && state.loaded) {
        await sendCmd(c.to, 'transfer', { ...packQueue(), ctx: packCtx(state.context), pos: getTime(), playing: true, fromName: deviceInfo().name });
        pausePlayback();
      }
      break;
    default:
  }
  publishDevice();
}

/* ---------- Mengendalikan perangkat lain ---------- */

function remoteCmd(action, extra) {
  if (!connect.remote) return;
  sendCmd(connect.remote.id, action, extra).catch(() => {});
}

function remoteTime() {
  const s = connect.remoteState;
  if (!s?.track) return 0;
  const t = (s.pos || 0) + (s.playing ? (Date.now() - connect.remoteRecv) / 1000 : 0);
  return s.dur ? Math.min(t, s.dur) : t;
}
const remoteDuration = () => connect.remoteState?.dur || connect.remoteState?.track?.duration || 0;

function applyRemoteState(dev) {
  const s = dev?.state || null;
  connect.remoteState = s;
  connect.remoteRecv = Date.now();
  if (dev?.name) connect.remote.name = dev.name;
  if (s?.track && (!state.current || keyOf(state.current) !== keyOf(s.track))) {
    state.current = s.track;
    emit('track', s.track);
  }
  if (!!s?.playing !== state.isPlaying) setPlaying(!!s?.playing);
  if (s?.vol != null && s.vol !== state.volume) {
    state.volume = s.vol;
    const v = $('#volume');
    if (v) { v.value = s.vol; v.style.setProperty('--p', `${s.vol}%`); }
  }
  if (s?.blocked && s.blocked > connect.blockedShown) {
    connect.blockedShown = s.blocked;
    toast(`${connect.remote.name} menunggu ketukan ▶ di layarnya (browser menahan pemutaran otomatis).`);
  }
  updateRemoteUI();
  updateNowPlaying();
}

function enterRemote(dev) {
  leaveRemote({ silent: true });
  stopAll();
  showYouTube(false);
  state.playback = null;
  state.loaded = false;
  connect.remote = { id: dev.id, name: dev.name, type: dev.type };
  connect.remoteState = dev.state || null;
  connect.remoteRecv = Date.now();
  connect.unsubRemote = devRef(dev.id).onSnapshot((snap) => {
    if (!connect.remote || connect.remote.id !== dev.id) return;
    if (!snap.exists) return leaveRemote();
    applyRemoteState(snap.data());
  }, () => leaveRemote());
  publishDevice();
  applyRemoteState(dev);
}

function leaveRemote({ silent = false, takeOver = false } = {}) {
  if (!connect.remote) return;
  const r = connect.remote;
  connect.unsubRemote?.();
  connect.unsubRemote = null;
  connect.remote = null;
  connect.remoteState = null;
  if (takeOver) sendCmd(r.id, 'handoff', { to: cloud.device }).catch(() => {});
  setPlaying(false);
  updateRemoteUI();
  updateNowPlaying();
  publishDevice();
  if (!silent && !takeOver) toast(`Tidak lagi mengendalikan ${r.name}`);
}

/* ---------- Tampilan ---------- */

const DEVICE_ICON = { phone: 'phone', tablet: 'phone', computer: 'monitor' };

function updateRemoteUI() {
  const bar = $('#remote-bar');
  document.body.classList.toggle('remote-on', remoteActive());
  if (!bar) return;
  bar.hidden = !remoteActive();
  if (remoteActive()) bar.replaceChildren(icon(DEVICE_ICON[connect.remote.type] || 'monitor'), ' Memutar di ', el('b', { text: connect.remote.name }));
  for (const b of $$('[data-act=devices]')) b.classList.toggle('on', remoteActive());
}

function deviceRow(dev, { me = false } = {}) {
  const s = dev.state;
  const active = me ? !remoteActive() : connect.remote?.id === dev.id;
  const sub = me ? (remoteActive() ? 'Ketuk untuk memindahkan musik ke sini'
    : state.current && state.loaded ? `${state.isPlaying ? '▶ ' : '❚❚ '}${state.current.title} • ${state.current.artist || ''}` : 'Siap memutar')
    : s?.track ? `${s.playing ? '▶ ' : '❚❚ '}${s.track.title} • ${s.track.artist || ''}` : 'Siap memutar';
  return el('button', {
    type: 'button', class: `dev-row${active ? ' active' : ''}`,
    onclick: () => chooseDevice(dev, me),
  },
  el('span', { class: 'dev-ico' }, icon(DEVICE_ICON[dev.type] || 'monitor')),
  el('span', { class: 'dev-meta' }, el('b', { text: me ? `${dev.name} (ini)` : dev.name }), el('small', { text: sub })),
  active ? el('span', { class: 'dev-eq', 'aria-hidden': 'true' }) : null);
}

function renderDeviceList() {
  const box = $('#dev-list');
  if (!box) return;
  if (!cloud.user) {
    box.replaceChildren(el('p', { class: 'muted', text: 'Masuk dengan Google di semua perangkatmu untuk saling mengendalikan.' }),
      el('button', { class: 'primary', 'data-act': 'signin' }, 'Masuk dengan Google'));
    return;
  }
  const me = { id: cloud.device, ...deviceInfo() };
  const others = connect.devices.filter((d) => d.id !== cloud.device && Date.now() - (d.lastSeen || 0) < ONLINE_MS)
    .sort((a, b) => (b.state?.playing ? 1 : 0) - (a.state?.playing ? 1 : 0) || (b.lastSeen || 0) - (a.lastSeen || 0));
  box.replaceChildren(
    el('small', { class: 'dev-label', text: 'Perangkat ini' }), deviceRow(me, { me: true }),
    el('small', { class: 'dev-label', text: 'Perangkat lain' }),
    ...(others.length ? others.map((d) => deviceRow(d)) : [el('p', { class: 'muted small', text: `Buka ${brandName()} di HP, tablet, atau laptop lain dengan akun yang sama, lalu perangkat itu muncul di sini.` })]));
}

function openDevices() {
  const dlg = $('#dlg-devices');
  renderDeviceList();
  dlg.showModal();
  if (!cloud.user || !cloud.db || connect.unsubList) return;
  publishDevice();
  connect.unsubList = devCol().onSnapshot((qs) => {
    connect.devices = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDeviceList();
  }, (err) => console.warn('perangkat', err));
}

async function chooseDevice(dev, me) {
  $('#dlg-devices').close();
  if (me) {
    if (remoteActive()) {
      const playing = connect.remoteState?.track;
      leaveRemote({ takeOver: !!playing });
      if (playing) toast('Memindahkan lagu ke perangkat ini…');
    }
    return;
  }
  if (connect.remote?.id === dev.id) return;
  try {
    if (remoteActive()) {
      // Dari perangkat jarak jauh A ke perangkat jarak jauh B
      if (connect.remoteState?.track) await sendCmd(connect.remote.id, 'handoff', { to: dev.id });
    } else if (state.current && state.loaded) {
      // Pindahkan lagu yang sedang diputar di sini ke perangkat itu
      await sendCmd(dev.id, 'transfer', { ...packQueue(), ctx: packCtx(state.context), pos: getTime(), playing: state.isPlaying || true, fromName: deviceInfo().name });
      pausePlayback();
    }
  } catch { return; }
  enterRemote(dev);
  toast(`Mengendalikan ${dev.name}`);
}

function setupConnect() {
  $('#dlg-devices').addEventListener('close', () => { connect.unsubList?.(); connect.unsubList = null; });
  on('track', () => { if (!remoteActive()) publishDevice(); });
  on('playstate', () => { if (!remoteActive()) publishDevice(); });
}
