'use strict';
/* Akses Firestore memakai login Firebase CLI di mesin ini (firebase login), tanpa kunci rahasia di repo.
   Token pemilik project melewati security rules, jadi hanya dipakai oleh skrip di folder server/. */

const path = require('path');

const PROJECT = process.env.FIREBASE_PROJECT || 'khasic-8137b';
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const BASE = `projects/${PROJECT}/databases/(default)/documents`;

// firebase-tools terpasang global di samping node yang menjalankan skrip ini
const tools = process.env.FIREBASE_TOOLS_LIB || path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'firebase-tools', 'lib');

let cached = { token: '', at: 0 };

async function token() {
  if (cached.token && Date.now() - cached.at < 30 * 60e3) return cached.token;
  const { configstore } = require(path.join(tools, 'configstore'));
  const auth = require(path.join(tools, 'auth'));
  const tokens = configstore.get('tokens');
  if (!tokens?.refresh_token) throw new Error('Belum login Firebase CLI (jalankan: firebase login)');
  const { access_token: t } = await auth.getAccessToken(tokens.refresh_token, []);
  cached = { token: t, at: Date.now() };
  return t;
}

async function call(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

module.exports = { PROJECT, DOCS, BASE, token, call };
