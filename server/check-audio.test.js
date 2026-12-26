'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assess } = require('./check-audio');

const song = { title: 'Tepi Kota', artist: 'Langit & Pagi', seconds: 218 };
const release = { ...song, stream: true, verified: true };

test('menerima kredit bersama dan batas lima detik, tetapi menolak versi dan durasi lain', () => {
  const result = assess(song, [
    { ...release, title: 'Tepi Kota (Official Audio)', seconds: 223 },
    { ...release, seconds: 212.9 },
    { ...release, seconds: null },
    { ...release, title: 'Tepi Kota (Live)' },
    { ...release, title: 'Tepi Kota (Remix)' },
    { ...release, alternate: true },
  ]);
  assert.equal(result.matches, 1);
  assert.equal(result.verifiedArtist, 1);
});

test('tidak menggabungkan akses satu unggahan dengan identitas unggahan lain', () => {
  const result = assess(song, [
    { ...release, stream: false },
    { ...release, title: 'Tepi Kota - Langit/Pagi', artist: 'Akun lain' },
    { ...release, artist: 'Langit', verified: false },
  ]);
  assert.deepEqual(result, { results: 3, matches: 3, streams: 2, sameArtist: 1, verifiedArtist: 0 });
});

test('membedakan judul beraksara Korea yang durasinya sama', () => {
  const ref = { ...song, title: '시작' };
  assert.equal(assess(ref, [{ ...release, title: '끝' }]).matches, 0);
});
