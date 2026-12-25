'use strict';
/* Masuk dengan kode QR: komputer menampilkan QR, HP memindainya dan memilih akun Google,
   lalu token login dikirim ke komputer dalam keadaan terenkripsi. Kunci AES hanya ada di QR
   (bagian # alamat, tidak pernah terkirim ke server); Firestore hanya menyimpan data terenkripsi. */

const QR_TTL = 3 * 60e3;
const qrl = { sid: '', key: null, unsub: null, timer: null, scan: null, approve: null };

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const qrDoc = (sid) => cloud.db.collection('qrlogin').doc(sid);
const qrAesKey = (raw, usage) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);

// Angka pencocokan 2 digit dari kunci QR. Komputer menampilkannya; di HP pengguna harus memilih angka yang sama,
// sehingga tautan QR yang dikirim orang lain (tanpa layar komputer di depan korban) tidak cukup untuk disetujui.
async function qrMatchCode(raw) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return String(10 + ((h[0] << 8) | h[1]) % 90);
}

function setQrMatch(code) {
  const m = $('#qr-match');
  if (!m) return;
  m.hidden = !code;
  m.replaceChildren(...(code ? [el('span', { class: 'muted small', text: 'Angka pencocokan (pilih angka ini di HP):' }), el('b', { text: code })] : []));
}

/* ---------- Komputer: tampilkan QR & tunggu persetujuan ---------- */

function setQrStatus(text, actions = []) {
  $('#qr-status')?.replaceChildren(text ? el('span', { text }) : '', ...actions);
}

const newQrButton = () => el('button', { type: 'button', class: 'ghost', onclick: newQrCode }, 'Buat kode baru');

function stopQrSession() {
  qrl.unsub?.();
  clearTimeout(qrl.timer);
  if (qrl.sid && cloud.db) qrDoc(qrl.sid).delete().catch(() => {});
  setQrMatch('');
  Object.assign(qrl, { sid: '', key: null, unsub: null, timer: null });
}

async function openQrLogin() {
  const dlg = $('#dlg-qr');
  if (!dlg.open) dlg.showModal();
  dlg.addEventListener('close', stopQrSession, { once: true });
  addEventListener('pagehide', stopQrSession, { once: true });
  await newQrCode();
}

async function newQrCode() {
  stopQrSession();
  const box = $('#qr-box');
  box.classList.remove('expired');
  box.replaceChildren(loading(true));
  setQrStatus('');
  try {
    if (!(await initCloud())) throw new Error('Fitur akun belum aktif.');
    if (typeof qrcode !== 'function') await loadScript('js/vendor/qrcode.js');
    const sid = b64u(crypto.getRandomValues(new Uint8Array(16)));
    const raw = crypto.getRandomValues(new Uint8Array(32));
    await qrDoc(sid).set({
      status: 'wait', ua: deviceInfo().name, created: Date.now(),
      expireAt: firebase.firestore.Timestamp.fromMillis(Date.now() + 10 * 60e3),
    });
    Object.assign(qrl, { sid, key: raw });
    const q = qrcode(0, 'M');
    q.addData(`${location.origin}${location.pathname}#/qr/${sid}/${b64u(raw)}`);
    q.make();
    box.replaceChildren(el('img', { src: q.createDataURL(8, 2), alt: 'Kode QR untuk masuk' }));
    setQrMatch(await qrMatchCode(raw));
    setQrStatus('Menunggu dipindai…');
    qrl.unsub = qrDoc(sid).onSnapshot((snap) => onQrSnap(sid, snap), () => {});
    qrl.timer = setTimeout(() => {
      stopQrSession();
      box.classList.add('expired');
      setQrStatus('Kode sudah kedaluwarsa.', [newQrButton()]);
    }, QR_TTL);
  } catch (err) {
    box.replaceChildren();
    setQrStatus(err.message, [newQrButton()]);
  }
}

async function onQrSnap(sid, snap) {
  if (sid !== qrl.sid || !snap.exists) return;
  const d = snap.data();
  if (d.status === 'seen') return setQrStatus('Sudah dipindai. Pilih angka yang sama di HP, lalu pilih akun Google…');
  if (d.status === 'cancel') {
    stopQrSession();
    $('#qr-box').classList.add('expired');
    return setQrStatus('Ditolak di HP.', [newQrButton()]);
  }
  if (d.status !== 'done' || !d.ct) return;
  const key = qrl.key;
  stopQrSession();
  try {
    const k = await qrAesKey(key, 'decrypt');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(d.iv) }, k, unb64u(d.ct));
    const { t, a, email } = JSON.parse(new TextDecoder().decode(plain));
    setQrStatus(`Masuk sebagai ${email || 'akun Google'}…`);
    await cloud.auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(t || null, a || null));
    $('#dlg-qr').close();
  } catch (err) {
    console.warn(err);
    $('#qr-box').classList.add('expired');
    setQrStatus(err.code ? authErrorMessage(err) : 'Data login tidak valid.', [newQrButton()]);
  }
}

/* ---------- HP: setujui permintaan dari QR ---------- */

function pageQr(page, sid, key) {
  page.classList.add('padded');
  if (key) {
    qrl.scan = { sid, key };
    // Kunci dihapus dari alamat & riwayat browser; cukup disimpan di memori
    history.replaceState(null, '', `${location.pathname}${location.search}#/qr/${sid}`);
    state.route = parseRoute();
  }
  const k = qrl.scan?.sid === sid ? qrl.scan.key : '';
  const body = el('div', { class: 'qr-approve' }, loading(true));
  page.append(el('div', { class: 'me-hero' }, el('div', { class: 'qr-ico', text: '🖥' }), el('h1', { text: 'Masuk di komputer?' })), body);
  if (!k) {
    body.replaceChildren(el('p', { class: 'muted', text: 'Tautan ini tidak lengkap. Pindai ulang kode QR di layar komputer.' }));
    return;
  }
  (async () => {
    try {
      if (!(await initCloud())) throw new Error('Fitur akun belum aktif.');
      const ref = qrDoc(sid);
      const snap = await ref.get();
      const d = snap.data();
      if (!snap.exists || !['wait', 'seen'].includes(d.status)) throw new Error('Kode QR sudah kedaluwarsa. Buat kode baru di komputer, lalu pindai lagi.');
      if (d.status === 'wait') ref.update({ status: 'seen' }).catch(() => {});
      const code = await qrMatchCode(unb64u(k));
      const choices = new Set([code]);
      while (choices.size < 3) choices.add(String(10 + Math.floor(Math.random() * 90)));
      const pickNum = (n) => (n === code ? approveQr(sid, k) : mismatchQr(sid, body));
      body.replaceChildren(
        el('div', { class: 'qr-device' }, el('span', { class: 'dev-ico' }, icon('monitor')), el('b', { text: d.ua || 'Komputer' })),
        el('p', { class: 'info-box' }, `⚠ Lanjutkan hanya jika kode QR ini tampil di layar komputermu sendiri di ${location.host}. `
          + 'Jangan memindai kode QR yang dikirim orang lain, karena orang itu bisa masuk ke akunmu.'),
        el('p', { text: 'Pilih angka yang tampil di layar komputer:' }),
        el('div', { class: 'qr-choices' }, [...choices].sort(() => Math.random() - 0.5)
          .map((n) => el('button', { type: 'button', class: 'ghost', onclick: () => pickNum(n) }, n))),
        el('button', { class: 'ghost', onclick: () => rejectQr(sid) }, 'Batal'));
    } catch (err) {
      body.replaceChildren(el('p', { class: 'muted', text: err.message }));
    }
  })();
}

function approveQr(sid, key) {
  if (!authBridgeOrigin()) return toast('Fitur akun belum aktif.');
  store.set('qrPending', { sid, key, at: Date.now() });
  startBridgeLogin('/qr-ok');
}

function rejectQr(sid) {
  qrl.scan = null;
  if (cloud.db) qrDoc(sid).update({ status: 'cancel' }).catch(() => {});
  navigate('/', { replace: true });
}

// Angka salah: batalkan permintaan ini agar tidak bisa ditebak ulang
function mismatchQr(sid, body) {
  qrl.scan = null;
  if (cloud.db) qrDoc(sid).update({ status: 'cancel' }).catch(() => {});
  body.replaceChildren(el('p', { class: 'muted', text: 'Angka tidak cocok, jadi permintaan masuk ini dibatalkan. '
    + 'Jika komputer itu milikmu, buat kode baru di komputer lalu pindai lagi.' }));
}

// Dipanggil oleh handleAuthReturn saat kembali dari pemilihan akun Google untuk menyetujui QR
async function finishQrApproval(stateOk, t, a) {
  const p = store.get('qrPending', null);
  store.set('qrPending', null);
  const emitQr = () => { if (routeName() === 'qr-ok') renderRoute({ keepScroll: true }); };
  if (!stateOk || !p || Date.now() - p.at > 10 * 60e3 || (!t && !a)) {
    qrl.approve = { error: 'Sesi persetujuan tidak valid atau sudah lewat. Pindai ulang kode QR di komputer.' };
    return;
  }
  qrl.approve = { state: 'sending' };
  try {
    if (!(await initCloud())) throw new Error('Fitur akun belum aktif.');
    const ref = qrDoc(p.sid);
    const snap = await ref.get();
    if (!snap.exists || !['wait', 'seen'].includes(snap.data().status)) throw new Error('Kode QR sudah kedaluwarsa. Buat kode baru di komputer, lalu pindai lagi.');
    const email = t ? decodeJwt(t).email || '' : '';
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await qrAesKey(unb64u(p.key), 'encrypt');
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ t, a, email })));
    await ref.update({ status: 'done', iv: b64u(iv), ct: b64u(ct) });
    qrl.approve = { state: 'done', email, device: snap.data().ua || 'Komputer' };
  } catch (err) {
    qrl.approve = { error: err.message };
  }
  emitQr();
}

function pageQrOk(page) {
  page.classList.add('padded');
  const a = qrl.approve;
  const [ico, title, text] = !a ? ['✕', 'Dibatalkan', 'Persetujuan dibatalkan. Pindai ulang kode QR di komputer bila ingin mencoba lagi.']
    : a.state === 'sending' ? ['⏳', 'Mengirim izin…', 'Sedang mengirim izin masuk ke komputer.']
      : a.state === 'done' ? ['✅', 'Komputer diizinkan masuk', `${a.device} akan masuk sebagai ${a.email || 'akun Google kamu'}. Halaman ini boleh ditutup.`]
        : ['⚠', 'Gagal', a.error];
  page.append(el('div', { class: 'me-hero' },
    el('div', { class: 'qr-ico', text: ico }), el('h1', { text: title }), el('p', { class: 'muted', text }),
    a?.state === 'sending' ? null : el('a', { class: 'ghost', href: '#/' }, 'Ke Beranda')));
}
