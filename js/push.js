'use strict';
/* Notifikasi push (Firebase Cloud Messaging). Pengguna mengaktifkan dari Pengaturan/Beranda;
   admin mengirim dari Panel Admin langsung lewat FCM HTTP v1 memakai izin akun Google admin (tanpa server). */

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushEnabled = () => pushSupported() && Notification.permission === 'granted' && !!store.get('pushToken', '');
let messagingReady = null;

function loadMessaging() {
  if (!messagingReady) {
    messagingReady = initCloud()
      .then((ok) => { if (!ok) throw new Error('Firebase belum aktif'); })
      .then(() => loadScript(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK}/firebase-messaging-compat.js`))
      .then(() => {
        const m = firebase.messaging();
        // Pesan saat aplikasi sedang dibuka: tampilkan juga sebagai notifikasi + toast
        // Notifikasi sistem ditampilkan oleh service worker; di sini cukup info di dalam aplikasi
        m.onMessage((payload) => {
          const d = payload.data || {};
          toast(`${d.title || 'Notifikasi'}${d.body ? `: ${d.body}` : ''}`);
        });
        return m;
      })
      .catch((err) => { messagingReady = null; throw err; });
  }
  return messagingReady;
}

async function getPushToken() {
  const m = await loadMessaging();
  const reg = await navigator.serviceWorker.ready;
  return m.getToken({ serviceWorkerRegistration: reg });
}

async function enablePush() {
  if (!pushSupported()) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return toast(ios && !isStandalone()
      ? 'Di iPhone/iPad, install MusikKu ke Layar Utama dulu (iOS 16.4+), lalu aktifkan notifikasi dari aplikasinya.'
      : 'Browser ini belum mendukung notifikasi push.');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('Izin notifikasi ditolak. Aktifkan lewat pengaturan browser.');
  try {
    const token = await getPushToken();
    await cloud.db.collection('pushTokens').doc(token).set({
      uid: cloud.user?.uid || '', at: Date.now(), lang: navigator.language || '',
      ua: /Android/.test(navigator.userAgent) ? 'android' : /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' : 'desktop',
    });
    store.set('pushToken', token);
    toast('Notifikasi aktif 🔔');
    emit('push');
  } catch (err) {
    console.warn('push', err);
    toast(`Gagal mengaktifkan notifikasi: ${err.message || err}`);
  }
}

async function disablePush() {
  try { await (await loadMessaging()).deleteToken(); } catch { /* token mungkin sudah tidak ada */ }
  store.set('pushToken', '');
  toast('Notifikasi dimatikan');
  emit('push');
}

// Perbarui token setiap aplikasi dibuka (token FCM bisa berubah)
function refreshPushToken() {
  if (!pushSupported() || Notification.permission !== 'granted' || !store.get('pushToken', '')) return;
  getPushToken().then((token) => {
    if (!token) return;
    store.set('pushToken', token);
    return cloud.db.collection('pushTokens').doc(token).set({ uid: cloud.user?.uid || '', at: Date.now() }, { merge: true });
  }).catch(() => {});
}

function pushPromptCard() {
  if (!cloud.enabled || !pushSupported() || Notification.permission !== 'default' || store.get('pushPromptDismissed', false)) return null;
  const box = el('div', { class: 'banner push-prompt' },
    el('span', { class: 'banner-icon', text: '📣' }),
    el('div', { class: 'banner-text', text: 'Aktifkan notifikasi supaya tidak ketinggalan playlist & info terbaru.' }),
    el('button', { class: 'banner-link', onclick: () => { box.remove(); enablePush(); } }, 'Aktifkan'),
    el('button', { class: 'icon', 'aria-label': 'Nanti saja', onclick: () => { store.set('pushPromptDismissed', true); box.remove(); } }, '✕'));
  return box;
}

/* ---------- Kirim dari Panel Admin ---------- */

let fcmAccess = null; // { token, exp }

async function adminFcmAccessToken() {
  if (fcmAccess && fcmAccess.exp > Date.now() + 60e3) return fcmAccess.token;
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.addScope(FCM_SCOPE);
  provider.setCustomParameters({ login_hint: cloud.user?.email || '' });
  const res = await cloud.auth.currentUser.reauthenticateWithPopup(provider);
  const token = res.credential?.accessToken;
  if (!token) throw new Error('Izin pengiriman notifikasi tidak diberikan.');
  fcmAccess = { token, exp: Date.now() + 50 * 60e3 };
  return token;
}

async function sendPushToTokens(tokens, msg, onProgress) {
  const access = await adminFcmAccessToken();
  const projectId = window.FIREBASE_CONFIG.projectId;
  const data = Object.fromEntries(Object.entries({
    title: msg.title, body: msg.body || '', link: msg.link || '#/', image: msg.image || '',
  }).map(([k, v]) => [k, String(v)]));
  const result = { sent: 0, failed: 0, removed: 0 };
  const queue = tokens.slice();
  const worker = async () => {
    while (queue.length) {
      const token = queue.shift();
      try {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token, data, webpush: { headers: { Urgency: 'high' } } } }),
        });
        if (res.ok) {
          result.sent++;
        } else {
          const err = (await res.json().catch(() => ({}))).error || {};
          if (res.status === 401 || res.status === 403) { fcmAccess = null; throw new Error(err.message || 'Akun ini tidak punya izin mengirim notifikasi.'); }
          result.failed++;
          if (res.status === 404 || err.status === 'NOT_FOUND' || /registration token/i.test(err.message || '')) {
            result.removed++;
            cloud.db.collection('pushTokens').doc(token).delete().catch(() => {});
          }
        }
      } catch (err) {
        if (/izin/i.test(err.message)) throw err;
        result.failed++;
      }
      onProgress?.(result, tokens.length);
    }
  };
  await Promise.all([...Array(Math.min(8, tokens.length))].map(worker));
  return result;
}

function adminNotifikasi(body) {
  const title = el('input', { type: 'text', maxlength: '80', placeholder: 'Mis. Playlist Natal sudah tersedia! 🎄' });
  const text = el('textarea', { rows: '3', maxlength: '200', placeholder: 'Isi notifikasi' });
  const link = el('input', { type: 'text', placeholder: '#/featured/… atau https://… (opsional)' });
  const image = el('input', { type: 'text', placeholder: 'URL gambar (opsional, tampil di Android/desktop)' });
  const status = el('p', { class: 'muted small' });
  const count = el('span', { class: 'muted small', text: 'Menghitung penerima…' });
  const history = el('div', {}, loading());
  let tokens = [];
  cloud.db.collection('pushTokens').get().then((qs) => {
    tokens = qs.docs.map((d) => d.id);
    count.textContent = `${tokens.length} perangkat berlangganan notifikasi`;
  }).catch((err) => { count.textContent = err.code || err.message; });
  const loadHistory = () => cloud.db.collection('pushLog').orderBy('at', 'desc').limit(15).get().then((qs) => {
    history.replaceChildren(qs.empty ? el('p', { class: 'muted', text: 'Belum ada notifikasi terkirim.' }) : el('ul', { class: 'order-list' }, qs.docs.map((d) => {
      const x = d.data();
      return el('li', { class: 'order-row' }, el('div', { class: 'meta' }, el('div', { class: 'title', text: x.title }),
        el('div', { class: 'artist', text: `${new Date(x.at).toLocaleString('id-ID')} • terkirim ${x.sent}, gagal ${x.failed} • oleh ${x.by}` })));
    })));
  }).catch((err) => history.replaceChildren(errorBox(err)));
  loadHistory();
  const send = async (targets, isTest) => {
    const msg = { title: title.value.trim(), body: text.value.trim(), link: link.value.trim(), image: image.value.trim() };
    if (!msg.title) return toast('Judul notifikasi wajib diisi');
    if (!targets.length) return toast(isTest ? 'Aktifkan notifikasi di perangkat ini dulu.' : 'Belum ada perangkat yang berlangganan.');
    if (!isTest && !confirm(`Kirim notifikasi ke ${targets.length} perangkat?`)) return;
    status.textContent = 'Meminta izin & mengirim…';
    try {
      const r = await sendPushToTokens(targets, msg, (p, n) => { status.textContent = `Mengirim… ${p.sent + p.failed}/${n}`; });
      status.textContent = `Selesai: terkirim ${r.sent}, gagal ${r.failed}${r.removed ? ` (${r.removed} token kedaluwarsa dihapus)` : ''}.`;
      if (!isTest) {
        await cloud.db.collection('pushLog').add({ ...msg, sent: r.sent, failed: r.failed, at: Date.now(), by: cloud.user.email });
        loadHistory();
      }
    } catch (err) {
      status.textContent = `Gagal: ${err.message || err}`;
    }
  };
  body.append(
    el('div', { class: 'admin-card' }, el('div', { class: 'card-head' }, el('h2', { text: 'Kirim notifikasi push' }), count),
      el('p', { class: 'muted small', text: 'Notifikasi muncul di HP/laptop pengguna yang mengaktifkannya, walau aplikasi sedang ditutup. Saat pertama mengirim, Google akan meminta izin "Firebase Cloud Messaging" untuk akunmu (hanya pemilik project yang bisa mengirim).' }),
      field('Judul', title), field('Isi', text), field('Buka saat diketuk', link), field('Gambar', image),
      el('div', { class: 'admin-actions', style: { marginTop: '14px' } },
        el('button', { class: 'primary', onclick: () => send(tokens, false) }, '📣', ' Kirim ke semua'),
        el('button', { class: 'ghost', onclick: () => send(store.get('pushToken', '') ? [store.get('pushToken', '')] : [], true) }, 'Kirim tes ke perangkat ini')),
      status),
    el('div', { class: 'admin-card' }, el('h2', { text: 'Riwayat' }), history));
}
