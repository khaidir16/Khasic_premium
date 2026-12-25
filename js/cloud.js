'use strict';
/* Firebase: login Google, sinkronisasi koleksi antar perangkat, cache bersama pencocokan lagu -> YouTube.
   Aktif otomatis bila js/firebase-config.js berisi konfigurasi; tanpa itu aplikasi tetap jalan lokal. */

const FIREBASE_SDK = '13.5.1';
const SYNC_DOCS = {
  liked: { field: 'liked', storeKey: 'favorites', id: (x) => keyOf(x) },
  playlists: { field: 'playlists', storeKey: 'playlists', id: (x) => x.id },
  followed: { field: 'followed', storeKey: 'followed', id: (x) => x.id },
  albums: { field: 'savedAlbums', storeKey: 'savedAlbums', id: (x) => x.id },
  friends: { field: 'following', storeKey: 'following', id: (x) => x.uid },
};

const SUPERADMIN_EMAIL = 'ammuparocca@gmail.com';

const cloud = {
  enabled: !!window.FIREBASE_CONFIG?.projectId,
  isAdmin: false,
  isSuper: false,
  authResolved: false,
  adminEmails: [],
  db: null,
  auth: null,
  user: null,
  device: store.get('device', '') || (() => { const d = uid(); store.set('device', d); return d; })(),
  lastPushed: {},
  unsubs: [],
};

let cloudReady = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    document.head.append(el('script', { src, onload: resolve, onerror: () => reject(new Error(`Gagal memuat ${src}`)) }));
  });
}

function initCloud() {
  if (!cloud.enabled) return Promise.resolve(false);
  if (cloudReady) return cloudReady;
  cloudReady = (async () => {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}`;
    await loadScript(`${base}/firebase-app-compat.js`);
    await Promise.all([loadScript(`${base}/firebase-auth-compat.js`), loadScript(`${base}/firebase-firestore-compat.js`)]);
    const cfg = { ...window.FIREBASE_CONFIG };
    const emulatorHost = cfg.emulator;
    delete cfg.emulator;
    delete cfg.authBridge;
    firebase.initializeApp(cfg);
    cloud.auth = firebase.auth();
    cloud.db = firebase.firestore();
    // Kolom bernilai undefined dibuang (bukan menggagalkan seluruh penulisan)
    cloud.db.settings({ ignoreUndefinedProperties: true, merge: true });
    if (emulatorHost) { // hanya untuk pengujian lokal (Firebase Emulator Suite)
      cloud.auth.useEmulator(`http://${emulatorHost}:9099`);
      cloud.db.useEmulator(emulatorHost, 8080);
    }
    cloud.auth.getRedirectResult().catch((err) => toast(authErrorMessage(err)));
    cloud.auth.onAuthStateChanged(onUserChanged);
    watchPublicData();
    watchSharedPlaylists();
    return true;
  })().catch((err) => {
    console.warn(err);
    cloud.enabled = false;
    emit('account');
    return false;
  });
  return cloudReady;
}

/* ---------- Login ---------- */

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function authErrorMessage(err) {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'Login dibatalkan';
  if (code === 'auth/unauthorized-domain') return 'Domain ini belum diizinkan di Firebase (Authentication → Settings → Authorized domains).';
  if (code === 'auth/network-request-failed') return 'Tidak ada koneksi internet.';
  if (code === 'auth/operation-not-allowed') return 'Login Google belum diaktifkan di Firebase (Authentication → Sign-in method).';
  return `Gagal masuk: ${err?.message || err}`;
}

const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Domain perantara login = authDomain bawaan Firebase (<project>.firebaseapp.com)
function authBridgeOrigin() {
  const c = window.FIREBASE_CONFIG || {};
  return c.authBridge || (c.authDomain ? `https://${c.authDomain}` : '');
}

function randomState() {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return [...crypto.getRandomValues(new Uint8Array(32))].map((n) => abc[n % abc.length]).join('');
}

// Di HP, popup login terbuka sebagai tab/jendela baru dan sering gagal kembali (Safari memblokir penyimpanan
// pihak ketiga). Karena itu login di HP dijalankan di tab yang sama lewat auth.html di domain Firebase.
function startBridgeLogin(ret) {
  const s = randomState();
  store.set('authState', { s, at: Date.now() });
  const p = new URLSearchParams({ s, r: location.origin, ret: ret || state.route.full || '/' });
  location.href = `${authBridgeOrigin()}/auth.html?${p}`;
}

function decodeJwt(t) {
  try {
    const b = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch {
    return {};
  }
}

// Dipanggil sekali saat aplikasi dibuka: menyelesaikan login yang kembali dari auth.html
function handleAuthReturn() {
  if (!location.hash.startsWith('#/auth-done')) return false;
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const ret = q.get('ret') || '/';
  const safeRet = /^\/[^\s#]*$/.test(ret) && !ret.startsWith('/auth-done') ? ret : '/';
  // Hapus token dari alamat & riwayat browser secepatnya
  history.replaceState(null, '', `${location.pathname}${location.search}#${safeRet}`);
  const saved = store.get('authState', null);
  store.set('authState', null);
  const err = q.get('e');
  if (err) {
    if (safeRet === '/qr-ok') store.set('qrPending', null);
    toast(err === 'cancelled' ? 'Login dibatalkan' : authErrorMessage({ code: err }));
    return true;
  }
  const idToken = q.get('t');
  const accessToken = q.get('a');
  const stateOk = saved && saved.s === q.get('s') && Date.now() - saved.at < 15 * 60e3;
  // Menyetujui login komputer lewat QR: token dikirim ke komputer, HP ini tidak ikut masuk
  if (safeRet === '/qr-ok') {
    finishQrApproval(stateOk, idToken, accessToken);
    return true;
  }
  if (!idToken && !accessToken) return true;
  if (!stateOk) {
    // Penyimpanan bisa berbeda (mis. aplikasi iOS di Layar Utama): minta konfirmasi akun agar tidak bisa dipaksa masuk
    const who = idToken ? decodeJwt(idToken).email : '';
    if (!who || !confirm(`Masuk ke ${brandName()} sebagai ${who}?`)) {
      toast('Login dibatalkan');
      return true;
    }
  }
  toast('Sedang masuk…');
  initCloud()
    .then((ok) => {
      if (!ok) throw new Error('Fitur akun belum aktif');
      return cloud.auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(idToken || null, accessToken || null));
    })
    .catch((e) => toast(authErrorMessage(e)));
  return true;
}

async function signIn(ret) {
  if (!cloud.enabled) return toast('Fitur akun belum aktif (Firebase belum diatur).');
  const bridge = authBridgeOrigin();
  const mobile = isMobileDevice() || isStandalone();
  if (mobile && bridge && bridge !== location.origin) return startBridgeLogin(ret);
  if (!(await initCloud())) return toast('Fitur akun belum aktif (Firebase belum diatur).');
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    // Di domain Firebase sendiri, HP memakai redirect di tab yang sama
    if (mobile) return await cloud.auth.signInWithRedirect(provider);
    await cloud.auth.signInWithPopup(provider);
  } catch (err) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(err.code)) {
      await cloud.auth.signInWithRedirect(provider);
    } else {
      toast(authErrorMessage(err));
    }
  }
}

async function signOut() {
  if (!cloud.auth) return;
  await cloud.auth.signOut();
  toast('Kamu sudah keluar. Koleksi tetap tersimpan di perangkat ini.');
}

async function onUserChanged(user) {
  cloud.unsubs.forEach((u) => u());
  cloud.unsubs = [];
  cloud.lastPushed = {};
  cloud.user = user ? { uid: user.uid, name: user.displayName || user.email, email: user.email, photo: user.photoURL } : null;
  cloud.isAdmin = false;
  cloud.isSuper = false;
  cloud.authResolved = true;
  if (user) {
    store.set('syncUid', user.uid);
    await checkAdmin();
    saveProfile(user);
    ensurePublicProfile(user);
    publishBadges();
    publishTaste();
  }
  emit('account');
  watchFriends();
  if (!user) { if (jam.id) stopJamLocal(); return; }
  publishNowPlaying();
  resumeJam();
  try {
    await syncOnLogin();
    toast(`Masuk sebagai ${cloud.user.name} • koleksi tersinkron`);
  } catch (err) {
    console.warn(err);
    toast('Gagal sinkronisasi, akan dicoba lagi saat ada perubahan.');
  }
  for (const name of Object.keys(SYNC_DOCS)) {
    cloud.unsubs.push(userDoc(name).onSnapshot((snap) => applyRemote(name, snap), (err) => console.warn(err)));
  }
  startHistorySync();
  startConnect();
}

/* ---------- Sinkronisasi koleksi ---------- */

const userDoc = (name) => cloud.db.collection('users').doc(cloud.user.uid).collection('lib').doc(name);

/* Penanda hapus (tombstone): item yang dihapus di satu perangkat tidak boleh muncul lagi saat perangkat lain
   yang datanya masih lama disinkronkan. Disimpan per akun & ikut tersimpan di dokumen Firestore (field `removed`). */
const TOMB_MAX_AGE = 180 * 864e5;
const TOMB_MAX = 1000;
const itemTime = (name, x) => (name === 'playlists' ? x.updated || x.created : x.addedAt) || 0;
// Akun terakhir yang login: penghapusan sebelum sesi login pulih (beberapa detik pertama) tetap tercatat
const tombUid = () => cloud.user?.uid || store.get('syncUid', '');
const libIds = (name) => new Set((state[SYNC_DOCS[name].field] || []).map(SYNC_DOCS[name].id));

function loadTombs() {
  const u = tombUid();
  if (!u) return {};
  if (cloud.tombs?.uid !== u) cloud.tombs = { uid: u, data: store.get(`syncRemoved:${u}`, {}) };
  return cloud.tombs.data;
}

function tombsOf(name) {
  const all = loadTombs();
  all[name] = all[name] || {};
  return all[name];
}

function addTombs(name, removed) {
  const t = tombsOf(name);
  let changed = false;
  for (const [k, at] of Object.entries(removed || {})) {
    if (typeof at === 'number' && at > (t[k] || 0)) { t[k] = at; changed = true; }
  }
  const now = Date.now();
  const keep = Object.entries(t).filter(([, at]) => now - at < TOMB_MAX_AGE).sort((a, b) => b[1] - a[1]).slice(0, TOMB_MAX);
  if (keep.length !== Object.keys(t).length) { loadTombs()[name] = Object.fromEntries(keep); changed = true; }
  if (changed && tombUid()) store.set(`syncRemoved:${tombUid()}`, loadTombs());
}

// Dipanggil setiap koleksi berubah: item yang hilang sejak terakhir dilihat dicatat sebagai dihapus
function trackRemovals() {
  const prev = cloud.known || {};
  cloud.known = {};
  for (const name of Object.keys(SYNC_DOCS)) {
    const now = libIds(name);
    cloud.known[name] = now;
    if (!tombUid() || !prev[name]) continue;
    const gone = {};
    for (const k of prev[name]) if (!now.has(k)) gone[k] = Date.now();
    if (Object.keys(gone).length) addTombs(name, gone);
  }
}

function mergeLists(name, local, remote, removed = tombsOf(name)) {
  const { id } = SYNC_DOCS[name];
  const map = new Map();
  for (const x of [...remote, ...local]) {
    const k = id(x);
    const prev = map.get(k);
    // Playlist: ambil versi yang paling baru diubah; lainnya: gabungkan saja
    if (!prev || (name === 'playlists' && (x.updated || 0) > (prev.updated || 0))) map.set(k, x);
  }
  // Buang item yang dihapus setelah terakhir ditambahkan/diubah (menambah lagi setelah dihapus tetap berlaku)
  const out = [...map.values()].filter((x) => !(removed[id(x)] >= itemTime(name, x)));
  return name === 'playlists'
    ? out.sort((a, b) => (b.updated || 0) - (a.updated || 0))
    : out.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

function setLocal(name, items) {
  const { field, storeKey } = SYNC_DOCS[name];
  state[field] = items;
  store.set(storeKey, items);
  if (cloud.known) cloud.known[name] = libIds(name);
}

async function syncOnLogin() {
  cloud.known = null;
  const names = Object.keys(SYNC_DOCS);
  const snaps = await Promise.all(names.map((name) => userDoc(name).get()));
  names.forEach((name, i) => {
    const d = snaps[i].exists ? snaps[i].data() : {};
    addTombs(name, d.removed);
    setLocal(name, mergeLists(name, state[SYNC_DOCS[name].field], d.items || []));
  });
  trackRemovals();
  emit('library');
  await pushLibrary(true);
}

function applyRemote(name, snap) {
  if (!snap.exists || snap.metadata.hasPendingWrites) return;
  const d = snap.data();
  if (d.device === cloud.device) return;
  addTombs(name, d.removed);
  const items = d.items || [];
  const json = JSON.stringify(items);
  if (json === cloud.lastPushed[name]) return;
  cloud.lastPushed[name] = json;
  // Gabungkan (bukan timpa) agar perubahan di perangkat ini yang belum terkirim tidak hilang
  const merged = mergeLists(name, state[SYNC_DOCS[name].field], items);
  setLocal(name, merged);
  if (JSON.stringify(merged) !== json) schedulePush();
  emit('library');
}

const pushing = {};

// Tiap jenis koleksi disimpan terpisah: satu dokumen yang gagal tidak menggagalkan yang lain, dan dicoba lagi nanti.
async function pushLibrary(force = false) {
  if (!cloud.user) return;
  const uidNow = cloud.user.uid;
  let failed = 0;
  await Promise.all(Object.entries(SYNC_DOCS).map(async ([name, { field }]) => {
    const json = JSON.stringify(state[field] || []);
    if (!force && json === cloud.lastPushed[name]) return;
    if (pushing[name] === json) return;
    pushing[name] = json;
    const prevPushed = cloud.lastPushed[name];
    cloud.lastPushed[name] = json;
    const removed = { ...tombsOf(name) };
    try {
      // JSON.parse(JSON.stringify()) membuang nilai undefined yang ditolak Firestore
      await userDoc(name).set({ items: JSON.parse(json), removed, updated: Date.now(), device: cloud.device });
    } catch (err) {
      console.warn('sync', name, err);
      if (cloud.user?.uid === uidNow && cloud.lastPushed[name] === json) cloud.lastPushed[name] = prevPushed;
      failed++;
    } finally {
      if (pushing[name] === json) delete pushing[name];
    }
  }));
  if (failed) {
    clearTimeout(cloud.retryTimer);
    cloud.retryTimer = setTimeout(() => pushLibrary().catch(() => {}), 30e3);
    if (!cloud.warnedSync) { cloud.warnedSync = true; toast('Sebagian koleksi gagal disinkronkan, akan dicoba lagi otomatis.'); }
  }
}

const schedulePush = debounce(() => pushLibrary().catch((err) => console.warn('sync', err)), 1500);
on('library', trackRemovals);
trackRemovals();

/* ---------- Cache bersama: lagu katalog -> ID video YouTube ---------- */

const YT_ID = /^[\w-]{11}$/;

async function cloudGetYt(key) {
  if (!cloud.enabled || !/^catalog:\d+$/.test(key)) return null;
  try {
    const ok = await Promise.race([initCloud(), new Promise((r) => setTimeout(() => r(false), 4000))]);
    if (!ok) return null;
    const snap = await Promise.race([
      cloud.db.collection('yt').doc(key).get(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000)),
    ]);
    const ids = snap.exists ? snap.data().ids : null;
    return Array.isArray(ids) && ids.length && ids.every((x) => YT_ID.test(x)) ? ids : null;
  } catch {
    return null;
  }
}

function cloudPutYt(key, ids) {
  if (!cloud.db || !cloud.user || !/^catalog:\d+$/.test(key) || !ids.length) return;
  cloud.db.collection('yt').doc(key).set({ ids: ids.slice(0, 6), at: Date.now(), by: cloud.user.uid })
    .catch(() => { /* entri milik orang lain, tanpa izin, atau offline: abaikan */ });
}

/* ---------- Tampilan akun ---------- */

function updateAccountUI() {
  for (const b of $$('[data-act=account]')) {
    const u = cloud.user;
    const label = b.querySelector('span:not(.acc-icon)');
    const icon = b.querySelector('.acc-icon');
    if (label) label.textContent = u ? u.name.split(' ')[0] : 'Masuk';
    if (icon) icon.replaceChildren(u?.photo ? el('img', { src: u.photo, alt: '', referrerpolicy: 'no-referrer' }) : '👤');
    b.title = u ? `Akun: ${u.email || u.name}` : 'Masuk dengan Google untuk sinkron antar perangkat';
    b.hidden = !cloud.enabled;
  }
  for (const b of $$('[data-admin-only]')) b.hidden = !cloud.isAdmin;
}

/* ---------- Admin ---------- */

async function checkAdmin() {
  const email = (cloud.user?.email || '').toLowerCase();
  cloud.isSuper = email === SUPERADMIN_EMAIL;
  try {
    // Dokumen ini hanya bisa dibaca admin (dijaga firestore.rules)
    const snap = await cloud.db.collection('config').doc('admins').get();
    cloud.adminEmails = snap.exists ? snap.data().emails || [] : [];
    cloud.isAdmin = true;
  } catch {
    cloud.adminEmails = [];
    cloud.isAdmin = cloud.isSuper;
  }
}

function saveProfile(user) {
  const ref = cloud.db.collection('users').doc(user.uid);
  ref.set({
    name: user.displayName || '', email: user.email || '', photo: user.photoURL || '',
    lastSeen: Date.now(), created: user.metadata?.creationTime ? Date.parse(user.metadata.creationTime) : Date.now(),
  }, { merge: true }).catch(() => {});
}

/* ---------- Data publik real-time: pengaturan global & playlist editor ---------- */

function watchPublicData() {
  cloud.db.collection('config').doc('app').onSnapshot((snap) => {
    applyRemoteConfig(snap.exists ? snap.data() : {});
  }, () => applyRemoteConfig({}));
  cloud.db.collection('featured').onSnapshot((qs) => {
    state.featured = qs.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (b.updated || 0) - (a.updated || 0));
    state.featuredLoaded = true;
    emit('featured');
  }, (err) => console.warn('featured', err));
}

/* ---------- Statistik global (untuk Panel Admin) ---------- */

const todayId = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // tanggal WIB

function recordPlay(t) {
  if (!cloud.db) return;
  const inc = firebase.firestore.FieldValue.increment(1);
  cloud.db.collection('statDaily').doc(todayId()).set({ plays: inc }, { merge: true }).catch(() => {});
  if (!/^[\w:.-]{1,120}$/.test(keyOf(t))) return;
  cloud.db.collection('statTracks').doc(keyOf(t)).set({
    count: inc, title: String(t.title || '').slice(0, 200), artist: String(t.artist || '').slice(0, 200),
    artwork: /^https:\/\/\S+$/.test(t.artwork || '') ? t.artwork.slice(0, 500) : '', last: Date.now(),
  }, { merge: true }).catch(() => {});
}

function recordYtSearch() {
  if (!cloud.db) return;
  cloud.db.collection('statDaily').doc(todayId()).set({ yt: firebase.firestore.FieldValue.increment(1) }, { merge: true }).catch(() => {});
}
