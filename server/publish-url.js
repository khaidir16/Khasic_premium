'use strict';
/* Simpan alamat server pencarian cadangan ke config/app.searchServer di Firestore.
   Memakai login Firebase CLI di mesin ini (firebase login), jadi tidak ada kunci rahasia di repo.
   Pemakaian: node server/publish-url.js <https://alamat>   (string kosong = hapus alamat) */

const path = require('path');

const PROJECT = process.env.FIREBASE_PROJECT || 'khasic-8137b';
const url = process.argv[2] ?? '';
if (url && !/^https:\/\/[\w.-]+$/.test(url)) {
  console.error('Alamat tidak valid:', url);
  process.exit(1);
}

// firebase-tools terpasang global di samping node yang menjalankan skrip ini
const tools = process.env.FIREBASE_TOOLS_LIB || path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'firebase-tools', 'lib');
const { configstore } = require(path.join(tools, 'configstore'));
const auth = require(path.join(tools, 'auth'));

(async () => {
  const tokens = configstore.get('tokens');
  if (!tokens?.refresh_token) throw new Error('Belum login Firebase CLI (jalankan: firebase login)');
  const { access_token: token } = await auth.getAccessToken(tokens.refresh_token, []);
  const doc = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/config/app`;
  const res = await fetch(`${doc}?updateMask.fieldPaths=searchServer`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { searchServer: { stringValue: url } } }),
  });
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${await res.text()}`);
  console.log(url ? `Alamat server disimpan: ${url}` : 'Alamat server dihapus');
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
