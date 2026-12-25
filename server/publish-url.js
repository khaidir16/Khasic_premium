'use strict';
/* Simpan alamat server pencarian cadangan ke config/app.searchServer di Firestore.
   Pemakaian: node server/publish-url.js <https://alamat>   (string kosong = hapus alamat) */

const { DOCS, call } = require('./fb');

const url = process.argv[2] ?? '';
if (url && !/^https:\/\/[\w.-]+$/.test(url)) {
  console.error('Alamat tidak valid:', url);
  process.exit(1);
}

call(`${DOCS}/config/app?updateMask.fieldPaths=searchServer`, {
  method: 'PATCH', body: { fields: { searchServer: { stringValue: url } } },
}).then(() => console.log(url ? `Alamat server disimpan: ${url}` : 'Alamat server dihapus'))
  .catch((err) => { console.error(err.message); process.exit(1); });
