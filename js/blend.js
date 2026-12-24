'use strict';
/* Blend: playlist gabungan selera kamu & teman. Selera (lagu & artis teratas) dibagikan lewat profil publik
   hanya bila "Aktivitas teman" aktif di Pengaturan. */

const TASTE_TTL = 6 * 3600e3;
const BLEND_SIZE = 30;
const blendCache = new Map(); // uid -> { friend, tracks } untuk "putar lagi" dari Akses cepat

const slimTrack = (t) => ({
  s: t.source, i: String(t.id), t: String(t.title || '').slice(0, 200), a: String(t.artist || '').slice(0, 200),
  ar: String(t.artistId || ''), al: String(t.album || '').slice(0, 200), ai: String(t.albumId || ''),
  art: String(t.artwork || '').slice(0, 400), d: Math.round(t.duration || 0), p: String(t.preview || '').slice(0, 400),
});
const fromSlim = (x) => ({
  source: x.s, id: x.i, title: x.t, artist: x.a, artistId: x.ar, album: x.al, albumId: x.ai, artwork: x.art,
  duration: x.d, preview: x.p, link: x.s === 'youtube' ? `https://www.youtube.com/watch?v=${x.i}` : '',
});
// Hanya lagu yang bisa diputar ulang dari data ringkas (katalog & YouTube)
const blendable = (t) => t && (t.source === 'catalog' || t.source === 'youtube') && t.id;

// Pecah nama gabungan ("A, B & C") jadi artis tunggal, buang entri seperti "… - Cast"/"Soundtrack"
const NOT_ARTIST = /\b(cast|soundtrack|various artists|original score)\b/i;
function normArtists(list) {
  const by = new Map();
  for (const a of list) {
    const parts = splitArtists(a.name).filter((n) => n && !NOT_ARTIST.test(n));
    for (const n of parts) {
      const k = lc(n);
      const e = by.get(k) || { id: '', name: n, art: '', w: 0 };
      if (parts.length === 1 && a.id && !e.id) { e.id = String(a.id); e.art = a.art || a.artwork || ''; }
      e.w += (a.count || 1) / parts.length;
      by.set(k, e);
    }
  }
  return [...by.values()].sort((x, y) => y.w - x.w)
    .map((e) => ({ id: e.id, name: String(e.name).slice(0, 200), art: String(e.art || '').slice(0, 400) }));
}

function myTaste() {
  let s = statsFor(28);
  if (s.plays < 15) s = statsFor(0);
  const tracks = [];
  const seen = new Set();
  const push = (t) => { if (blendable(t) && !seen.has(keyOf(t)) && tracks.length < BLEND_SIZE) { seen.add(keyOf(t)); tracks.push(slimTrack(t)); } };
  s.topTracks.forEach((x) => push(x.track));
  state.liked.forEach(push);
  state.history.forEach(push);
  const artists = normArtists(s.topArtists.slice(0, 25)).slice(0, 10);
  return { at: Date.now(), tracks, artists };
}

function publishTaste(force = false) {
  if (!cloud.user || !cloud.db) return;
  if (!force && Date.now() - store.get('tasteAt', 0) < TASTE_TTL) return;
  store.set('tasteAt', Date.now());
  const taste = state.shareActivity ? myTaste() : null;
  const data = { taste: taste?.tracks.length ? taste : firebase.firestore.FieldValue.delete(), updated: Date.now() };
  profileRef(cloud.user.uid).set(data, { merge: true }).catch(() => store.set('tasteAt', 0));
}

/* ---------- Perhitungan ---------- */

const tkey = (x) => `${lc(cleanTitle(x.t))}|${lc(mainArtist(x.a))}`;
const akeys = (a) => [a.id ? `id:${a.id}` : null, `n:${lc(a.name)}`].filter(Boolean);

function computeBlend(mineIn, theirsIn) {
  const mine = { ...mineIn, artists: normArtists(mineIn.artists).slice(0, 10) };
  const theirs = { ...theirsIn, artists: normArtists(theirsIn.artists).slice(0, 10) };
  const theirArtistKeys = new Set(theirs.artists.flatMap(akeys));
  const sharedArtists = mine.artists.filter((a) => akeys(a).some((k) => theirArtistKeys.has(k)));
  const theirTrackKeys = new Set(theirs.tracks.map(tkey));
  const both = mine.tracks.filter((x) => theirTrackKeys.has(tkey(x)));
  const bothKeys = new Set(both.map(tkey));
  // Lagu dari artis yang sama-sama disukai juga dihitung "kalian berdua"
  const sharedArtistNames = new Set(sharedArtists.map((a) => lc(a.name)));
  const isSharedArtist = (x) => sharedArtistNames.has(lc(mainArtist(x.a)));
  const me = mine.tracks.filter((x) => !bothKeys.has(tkey(x)));
  const them = theirs.tracks.filter((x) => !bothKeys.has(tkey(x)));

  // Kecocokan = 60% kesamaan artis teratas + 40% kesamaan lagu (lagu dari artis yang sama dihitung seperempat)
  const aDen = Math.min(mine.artists.length, theirs.artists.length) || 1;
  const tDen = Math.min(mine.tracks.length, theirs.tracks.length) || 1;
  const artistScore = Math.min(1, sharedArtists.length / aDen);
  const trackScore = Math.min(1, (both.length + [...me, ...them].filter(isSharedArtist).length / 4) / tDen);
  const match = mine.tracks.length && theirs.tracks.length
    ? Math.max(5, Math.min(99, Math.round(100 * (0.6 * artistScore + 0.4 * trackScore))))
    : 0;

  // Urutan putar: lagu kalian berdua dulu, lalu bergantian kamu & teman (tanpa duplikat)
  const order = [];
  const seen = new Set();
  const add = (x, who) => { const k = tkey(x); if (seen.has(k) || order.length >= BLEND_SIZE) return; seen.add(k); order.push({ x, who }); };
  both.forEach((x) => add(x, 'both'));
  for (let i = 0; order.length < BLEND_SIZE && (me[i] || them[i]); i++) {
    if (me[i]) add(me[i], isSharedArtist(me[i]) ? 'both' : 'me');
    if (them[i]) add(them[i], isSharedArtist(them[i]) ? 'both' : 'them');
  }
  return { match, sharedArtists, items: order.map(({ x, who }) => ({ t: fromSlim(x), who })) };
}

const blendCtx = (f, t) => ({ type: 'blend', id: f.uid, name: `Blend • ${f.name}`, route: `/blend/${f.uid}`, art: t?.artwork || '' });

const playBlend = (uid, shuffle) => guardPlay(async () => {
  const b = blendCache.get(uid) || await loadBlend(uid);
  if (!b?.tracks.length) throw new Error('Blend belum tersedia.');
  playContext(maybeShuffle(b.tracks, shuffle), 0, blendCtx(b.friend, b.tracks[0]));
});

async function loadBlend(uid) {
  if (!(await initCloud())) throw new Error('Fitur akun belum aktif.');
  const snap = await profileRef(uid).get();
  if (!snap.exists) throw new Error('Profil tidak ditemukan.');
  const friend = { uid, ...snap.data() };
  const mine = myTaste();
  const theirs = friend.taste && Array.isArray(friend.taste.tracks) ? { tracks: friend.taste.tracks.filter((x) => x?.i && x?.t), artists: (friend.taste.artists || []).filter((a) => a?.name) } : null;
  const result = theirs && mine.tracks.length ? computeBlend(mine, theirs) : null;
  const out = { friend, mine, theirs, result, tracks: result ? result.items.map((i) => i.t) : [] };
  if (out.tracks.length) blendCache.set(uid, out);
  return out;
}

/* ---------- Tampilan ---------- */

function blendCover(me, friend) {
  return el('div', { class: 'gcover blend-cover' },
    el('div', { class: 'blend-avatars' }, avatar(me || { name: 'K' }, 'lg'), avatar(friend, 'lg')),
    el('span', { text: 'Blend' }));
}

function pageBlendPicker(page) {
  page.classList.add('padded');
  page.append(el('h1', { class: 'page-title', text: 'Blend' }),
    el('p', { class: 'muted', text: 'Gabungkan selera musikmu dengan teman jadi satu playlist. Pilih teman yang kamu ikuti, atau bagikan ajakan.' }));
  if (!cloud.user) {
    page.append(el('div', { class: 'empty' }, el('h2', { text: 'Masuk untuk membuat Blend' }), el('button', { class: 'primary', 'data-act': 'signin' }, 'Masuk dengan Google')));
    return;
  }
  page.append(el('div', { class: 'action-bar' },
    el('button', { class: 'primary', onclick: () => shareLink(`Blend selera musik denganku di ${brandName()}`, shareUrl(`/blend/${cloud.user.uid}`)) }, '↗', ' Bagikan ajakan Blend')));
  if (!state.following.length) {
    page.append(el('p', { class: 'muted', text: 'Kamu belum mengikuti siapa pun. Ikuti teman dari profil mereka, atau kirim ajakan di atas.' }));
    return;
  }
  page.append(section('Teman yang kamu ikuti', el('div', { class: 'people' }, state.following.map((f) => el('a', { class: 'person', href: `#/blend/${f.uid}` },
    avatar(f, 'lg'), el('b', { text: f.name }), el('small', { class: 'muted', text: 'Buat Blend' }))))));
}

function pageBlend(page, uid) {
  if (cloud.user?.uid === uid) return navigate('/blend', { replace: true });
  const head = loading(true);
  page.append(head);
  loadBlend(uid).then((b) => {
    const { friend, result } = b;
    const me = cloud.user || { name: 'Kamu' };
    setPageColor(page, '#19b4c9');
    if (!b.mine.tracks.length) {
      head.replaceWith(content(el('div', { class: 'empty' }, el('h2', { text: 'Dengarkan beberapa lagu dulu' }),
        el('p', { class: 'muted', text: 'Blend dibuat dari lagu yang sering kamu putar. Putar beberapa lagu (min. 30 detik), lalu kembali ke sini.' }))));
      return;
    }
    if (!result) {
      head.replaceWith(content(
        el('div', { class: 'empty' }, blendCover(me, friend), el('h2', { text: `${friend.name} belum membagikan selera musiknya` }),
          el('p', { class: 'muted', text: `Minta ${friend.name} membuka ${brandName()}, masuk dengan Google, dan mengaktifkan "Aktivitas teman" di Pengaturan. Setelah itu Blend kalian langsung jadi.` }),
          cloud.user ? el('button', { class: 'primary', onclick: () => shareLink(`Blend selera musik denganku di ${brandName()}`, shareUrl(`/blend/${cloud.user.uid}`)) }, '↗', ' Kirim ajakan') : null)));
      return;
    }
    const ctx = blendCtx(friend, b.tracks[0]);
    head.replaceWith(pageHeader({
      cover: blendCover(me, friend), kind: 'Blend', title: `Kamu + ${friend.name}`,
      desc: 'Playlist gabungan selera kalian berdua, ikut berubah saat kalian mendengarkan lagu baru.',
      meta: [`Kecocokan selera ${result.match}% • ${b.tracks.length} lagu`],
    }));
    const startAt = (t) => playContext(b.tracks, Math.max(0, b.tracks.findIndex((x) => keyOf(x) === keyOf(t))), ctx);
    const group = (title, who) => {
      const list = result.items.filter((i) => i.who === who).map((i) => i.t);
      return list.length ? section(title, trackList(list, { context: ctx, numbered: false, showAlbum: false, onPlay: (i) => startAt(list[i]) })) : null;
    };
    page.append(content(
      el('div', { class: 'action-bar' },
        el('button', { class: 'fab big', 'aria-label': 'Putar Blend', 'data-ctx-play': ctxKeyOf(ctx), onclick: ctxPlay(ctxKeyOf(ctx), () => playBlend(uid)) }, '▶'),
        el('button', { class: 'icon big', title: 'Acak', 'aria-label': 'Putar acak', onclick: () => playBlend(uid, true) }, '🔀'),
        el('button', { class: 'ghost', onclick: () => createPlaylist({ name: `Blend: Kamu + ${friend.name}`.slice(0, 100), tracks: b.tracks, open: false }) }, '＋', ' Simpan ke Koleksi'),
        el('button', {
          class: 'icon big', title: 'Bagikan ajakan Blend', 'aria-label': 'Bagikan ajakan Blend',
          onclick: () => shareLink(`Blend aku & ${friend.name} di ${brandName()}`, shareUrl(`/blend/${cloud.user?.uid || uid}`)),
        }, '↗')),
      el('div', { class: 'blend-match' },
        el('div', { class: 'blend-meter' }, el('div', { style: { width: `${result.match}%` } })),
        el('b', { text: `${result.match}% cocok` }),
        el('small', { class: 'muted', text: result.sharedArtists.length
          ? `Kalian sama-sama suka ${result.sharedArtists.slice(0, 4).map((a) => a.name).join(', ')}`
          : 'Selera kalian berbeda: saatnya saling bertukar lagu!' })),
      group('Kalian berdua suka', 'both'),
      group('Dari kamu', 'me'),
      group(`Dari ${friend.name}`, 'them')));
    refreshHighlights(page);
  }).catch((err) => head.replaceWith(content(errorBox(err))));
}
