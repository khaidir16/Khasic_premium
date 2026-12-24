'use strict';
/* Firebase: login Google, sinkronisasi koleksi antar perangkat, cache bersama pencocokan lagu -> YouTube.
   Aktif otomatis bila js/firebase-config.js berisi konfigurasi; tanpa itu aplikasi tetap jalan lokal. */

const FIREBASE_SDK = '13.5.1';
const SYNC_DOCS = {
  liked: { field: 'liked', storeKey: 'favorites', id: (x) => keyOf(x) },
  playlists: { field: 'playlists', storeKey: 'playlists', id: (x) => x.id },
  followed: { field: 'followed', storeKey: 'followed', id: (x) => x.id },
  albums: { field: 'savedAlbums', storeKey: 'savedAlbums', id: (x) => x.id },
};

const cloud = {
  enabled: !!window.FIREBASE_CONFIG?.projectId,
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
    // Di Firebase Hosting, pakai domain sendiri sebagai authDomain agar login lancar di Safari/iOS
    if (/\.(web\.app|firebaseapp\.com)$/.test(location.hostname)) cfg.authDomain = location.hostname;
    firebase.initializeApp(cfg);
    cloud.auth = firebase.auth();
    cloud.db = firebase.firestore();
    if (emulatorHost) { // hanya untuk pengujian lokal (Firebase Emulator Suite)
      cloud.auth.useEmulator(`http://${emulatorHost}:9099`);
      cloud.db.useEmulator(emulatorHost, 8080);
    }
    cloud.auth.getRedirectResult().catch((err) => toast(authErrorMessage(err)));
    cloud.auth.onAuthStateChanged(onUserChanged);
    return true;
  })().catch((err) => {
    console.warn(err);
    cloud.enabled = false;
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

async function signIn() {
  if (!(await initCloud())) return toast('Fitur akun belum aktif (Firebase belum diatur).');
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    if (isStandalone() && /iPhone|iPad|iPod/.test(navigator.userAgent)) await cloud.auth.signInWithRedirect(provider);
    else await cloud.auth.signInWithPopup(provider);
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
  emit('account');
  if (!user) return;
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
}

/* ---------- Sinkronisasi koleksi ---------- */

const userDoc = (name) => cloud.db.collection('users').doc(cloud.user.uid).collection('lib').doc(name);

function mergeLists(name, local, remote) {
  const { id } = SYNC_DOCS[name];
  const map = new Map();
  for (const x of [...remote, ...local]) {
    const k = id(x);
    const prev = map.get(k);
    // Playlist: ambil versi yang paling baru diubah; lainnya: gabungkan saja
    if (!prev || (name === 'playlists' && (x.updated || 0) > (prev.updated || 0))) map.set(k, x);
  }
  const out = [...map.values()];
  return name === 'playlists'
    ? out.sort((a, b) => (b.updated || 0) - (a.updated || 0))
    : out.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

function setLocal(name, items) {
  const { field, storeKey } = SYNC_DOCS[name];
  state[field] = items;
  store.set(storeKey, items);
}

async function syncOnLogin() {
  const snaps = await Promise.all(Object.keys(SYNC_DOCS).map((name) => userDoc(name).get()));
  Object.keys(SYNC_DOCS).forEach((name, i) => {
    const remote = snaps[i].exists ? snaps[i].data().items || [] : [];
    setLocal(name, mergeLists(name, state[SYNC_DOCS[name].field], remote));
  });
  emit('library');
  await pushLibrary(true);
}

function applyRemote(name, snap) {
  if (!snap.exists || snap.metadata.hasPendingWrites) return;
  const d = snap.data();
  if (d.device === cloud.device) return;
  const items = d.items || [];
  const json = JSON.stringify(items);
  if (json === cloud.lastPushed[name]) return;
  cloud.lastPushed[name] = json;
  setLocal(name, items);
  emit('library');
}

async function pushLibrary(force = false) {
  if (!cloud.user) return;
  const batch = cloud.db.batch();
  let n = 0;
  for (const [name, { field }] of Object.entries(SYNC_DOCS)) {
    const items = state[field];
    const json = JSON.stringify(items);
    if (!force && json === cloud.lastPushed[name]) continue;
    cloud.lastPushed[name] = json;
    batch.set(userDoc(name), { items, updated: Date.now(), device: cloud.device });
    n++;
  }
  if (n) await batch.commit();
}

const schedulePush = debounce(() => pushLibrary().catch((err) => console.warn('sync', err)), 1500);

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
  if (!cloud.db || !/^catalog:\d+$/.test(key) || !ids.length) return;
  cloud.db.collection('yt').doc(key).set({ ids: ids.slice(0, 6), at: Date.now() }).catch(() => { /* tanpa izin/offline: abaikan */ });
}

/* ---------- Tampilan akun ---------- */

function openAccountMenu(anchor) {
  if (!cloud.enabled) return toast('Fitur akun belum aktif (Firebase belum diatur).');
  if (!cloud.user) return signIn();
  openMenu([
    { icon: '🔄', label: 'Sinkronkan sekarang', action: () => pushLibrary(true).then(() => toast('Koleksi tersinkron')).catch((e) => toast(e.message)) },
    { icon: '⎋', label: 'Keluar', action: signOut },
  ], anchor, { label: cloud.user.email || cloud.user.name, title: cloud.user.name, subtitle: cloud.user.email, art: cloud.user.photo });
}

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
}
