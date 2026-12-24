'use strict';
/* Pencapaian (lencana) dari kebiasaan mendengarkan. Dihitung di perangkat; lencana tertinggi ditampilkan di profil publik. */

const TIER_NAMES = ['Perunggu', 'Perak', 'Emas', 'Platinum'];
const fmtN = (n) => n.toLocaleString('id-ID');

const BADGES = [
  { id: 'plays', emoji: '🎵', name: 'Pendengar', tiers: [10, 100, 500, 1000], unit: 'lagu', desc: (n) => `Dengarkan ${fmtN(n)} lagu (min. 30 detik)`, value: (s) => s.plays },
  { id: 'minutes', emoji: '⏱️', name: 'Maraton', tiers: [60, 600, 3000], unit: 'menit', desc: (n) => `${fmtN(n)} menit mendengarkan`, value: (s) => s.minutes },
  { id: 'streak', emoji: '🔥', name: 'Beruntun', tiers: [3, 7, 30], unit: 'hari', desc: (n) => `Dengarkan musik ${n} hari berturut-turut`, value: (s) => s.bestStreak },
  { id: 'artists', emoji: '🧭', name: 'Penjelajah', tiers: [10, 50, 100], unit: 'artis', desc: (n) => `Dengarkan ${n} artis berbeda`, value: (s) => s.artists },
  { id: 'liked', emoji: '💚', name: 'Kolektor', tiers: [10, 50, 200], unit: 'lagu', desc: (n) => `Simpan ${n} lagu ke Lagu yang Disukai`, value: (s) => s.liked },
  { id: 'playlists', emoji: '📝', name: 'Kurator', tiers: [1, 5, 15], unit: 'playlist', desc: (n) => `Buat ${n} playlist`, value: (s) => s.playlists },
  { id: 'fan', emoji: '⭐', name: 'Fans Berat', tiers: [25, 100], unit: 'kali', desc: (n) => `Putar lagu dari satu artis ${n} kali`, value: (s) => s.topArtistPlays },
  { id: 'repeat', emoji: '♾️', name: 'Lagu Andalan', tiers: [10, 30], unit: 'kali', desc: (n) => `Putar satu lagu ${n} kali`, value: (s) => s.topTrackPlays },
  { id: 'night', emoji: '🦉', name: 'Burung Hantu', tiers: [1, 25], unit: 'lagu', desc: (n) => (n === 1 ? 'Dengarkan musik jam 00.00–04.00' : `${n} lagu didengar jam 00.00–04.00`), value: (s) => s.night },
  { id: 'morning', emoji: '🌅', name: 'Si Pagi', tiers: [1, 25], unit: 'lagu', desc: (n) => (n === 1 ? 'Dengarkan musik jam 05.00–07.00' : `${n} lagu didengar jam 05.00–07.00`), value: (s) => s.morning },
  { id: 'social', emoji: '🤝', name: 'Teman Musik', tiers: [1, 5], unit: 'teman', desc: (n) => `Ikuti ${n} teman`, value: (s) => s.following },
  { id: 'karaoke', emoji: '🎶', name: 'Bintang Karaoke', tiers: [1], desc: () => 'Nyanyi bareng mode Karaoke', value: (s) => s.karaoke },
  { id: 'jam', emoji: '🎉', name: 'Dengar Bareng', tiers: [1], desc: () => 'Ikut sesi Dengar Bareng', value: (s) => s.jam },
  { id: 'import', emoji: '📥', name: 'Pindahan', tiers: [1], desc: () => 'Impor playlist dari YouTube atau daftar judul', value: (s) => s.import },
  { id: 'story', emoji: '📸', name: 'Kreator Story', tiers: [1], desc: () => 'Bagikan lagu sebagai gambar', value: (s) => s.card },
];

const counters = () => store.get('counters', {});
function bumpCounter(name) {
  const c = counters();
  c[name] = (c[name] || 0) + 1;
  store.set('counters', c);
  scheduleBadgeCheck();
}

const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// Hari beruntun: terpanjang & yang sedang berjalan (berakhir hari ini atau kemarin)
function listeningStreaks(plays = state.plays) {
  const days = new Set(plays.map((p) => dayKey(p.at)));
  if (!days.size) return { best: 0, current: 0 };
  const sorted = [...days].map((k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }).sort((a, b) => a - b);
  let best = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = Math.round((sorted[i] - sorted[i - 1]) / 86400e3) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const last = sorted[sorted.length - 1];
  const current = Math.round((today.getTime() - last) / 86400e3) <= 1 ? run : 0;
  return { best, current };
}

function badgeStats() {
  flushPlays();
  const s = statsFor(0);
  const hours = state.plays.map((p) => new Date(p.at).getHours());
  const { best, current } = listeningStreaks();
  const c = counters();
  return {
    plays: s.plays, minutes: Math.floor(s.sec / 60), bestStreak: best, streak: current, artists: s.topArtists.length,
    liked: state.liked.length, playlists: state.playlists.filter((p) => p.role !== 'viewer' && p.role !== 'collab').length,
    topArtistPlays: s.topArtists[0]?.count || 0, topTrackPlays: s.topTracks[0]?.count || 0,
    night: hours.filter((h) => h < 4).length, morning: hours.filter((h) => h >= 5 && h < 7).length,
    following: state.following.length, karaoke: c.karaoke || 0, jam: c.jam || 0, import: c.import || 0, card: c.card || 0,
  };
}

function badgeStatus(b, st, got = store.get('badges', {}) || {}) {
  const v = b.value(st);
  // Lencana yang pernah didapat tetap dimiliki walau datanya berkurang (mis. lagu dihapus dari Disukai)
  let tier = b.tiers.filter((t) => v >= t).length;
  while (got[`${b.id}:${tier}`]) tier++;
  tier = Math.min(tier, b.tiers.length);
  return { v, tier, next: b.tiers[tier], at: tier ? got[`${b.id}:${tier - 1}`] : 0 };
}

// Lencana tertinggi tiap jenis, untuk profil publik ("plays:2")
function topBadgeIds(got = store.get('badges', {}) || {}) {
  return BADGES.map((b) => {
    let t = -1;
    b.tiers.forEach((_, i) => { if (got[`${b.id}:${i}`]) t = i; });
    return t >= 0 ? `${b.id}:${t}` : null;
  }).filter(Boolean).slice(0, 40);
}

function publishBadges() {
  if (!cloud.user || !cloud.db) return;
  profileRef(cloud.user.uid).set({ badges: topBadgeIds(), updated: Date.now() }, { merge: true }).catch(() => {});
}

function checkBadges({ silent = false } = {}) {
  const saved = store.get('badges', null);
  const got = saved || {};
  const st = badgeStats();
  const fresh = [];
  for (const b of BADGES) {
    const v = b.value(st);
    b.tiers.forEach((t, i) => {
      const k = `${b.id}:${i}`;
      if (v >= t && !got[k]) { got[k] = Date.now(); fresh.push({ b, i }); }
    });
  }
  if (!fresh.length && saved) return;
  store.set('badges', got);
  // Saat fitur pertama kali aktif, lencana lama dicatat tanpa notifikasi
  if (saved && !silent && fresh.length) {
    const { b, i } = fresh[fresh.length - 1];
    toast(fresh.length === 1
      ? `🏅 Pencapaian baru: ${b.emoji} ${b.name}${b.tiers.length > 1 ? ` (${TIER_NAMES[i]})` : ''}`
      : `🏅 ${fresh.length} pencapaian baru! Lihat di Pencapaian`);
  }
  if (fresh.length) {
    publishBadges();
    emit('badges');
  }
}

const scheduleBadgeCheck = debounce(() => checkBadges(), 1200);

/* ---------- Tampilan ---------- */

function badgeIcon(b, tier, size = '') {
  return el('div', { class: `badge-ico no-ic tier-${tier}${size ? ` ${size}` : ''}`, 'aria-hidden': 'true' }, el('span', { text: b.emoji }));
}

function badgeTile(b, st, got) {
  const { v, tier, next, at } = badgeStatus(b, st, got);
  const done = tier >= b.tiers.length;
  const pct = done ? 100 : Math.min(100, Math.round((v / next) * 100));
  return el('div', { class: `badge-tile${tier ? '' : ' locked'}` },
    badgeIcon(b, tier),
    el('div', { class: 'meta' },
      el('div', { class: 'title' }, b.name, tier && b.tiers.length > 1 ? el('span', { class: `tier-chip tier-${tier}`, text: TIER_NAMES[tier - 1] }) : null),
      el('div', { class: 'artist', text: done ? `${b.desc(b.tiers[b.tiers.length - 1])} ✓` : b.desc(next) }),
      done ? null : el('div', { class: 'badge-progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
        el('div', { style: { width: `${pct}%` } })),
      el('small', { class: 'muted', text: done
        ? `Didapat ${new Date(at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : `${fmtN(Math.min(v, next))} / ${fmtN(next)}${b.unit ? ` ${b.unit}` : ''}` })));
}

function badgeSummary(st = badgeStats(), got = store.get('badges', {}) || {}) {
  const total = BADGES.reduce((n, b) => n + b.tiers.length, 0);
  const have = Object.keys(got).filter((k) => BADGES.some((b) => k.startsWith(`${b.id}:`))).length;
  return { total, have, streak: st.streak };
}

function pageBadges(page) {
  page.classList.add('padded');
  checkBadges({ silent: true });
  const st = badgeStats();
  const got = store.get('badges', {}) || {};
  const { total, have, streak } = badgeSummary(st, got);
  page.append(
    el('h1', { class: 'page-title', text: 'Pencapaian' }),
    el('div', { class: 'badge-hero' },
      el('div', {}, el('b', { text: `${have} / ${total}` }), el('small', { text: 'lencana didapat' })),
      el('div', {}, el('b', { text: `🔥 ${streak}` }), el('small', { text: streak ? 'hari beruntun' : 'putar lagu hari ini untuk memulai' })),
      el('div', {}, el('b', { text: fmtN(st.minutes) }), el('small', { text: 'menit mendengarkan' }))),
    el('div', { class: 'badge-grid' }, BADGES.map((b) => badgeTile(b, st, got))),
    el('p', { class: 'muted small', text: 'Lagu dihitung setelah didengarkan minimal 30 detik. Lencana tertinggimu tampil di profil publik saat kamu masuk.' }));
}

// Baris lencana ringkas (profil publik / statistik)
function badgeRow(ids) {
  const items = (ids || []).map((id) => {
    const [bid, t] = id.split(':');
    const b = BADGES.find((x) => x.id === bid);
    return b ? { b, tier: Number(t) + 1 } : null;
  }).filter(Boolean).sort((a, b) => b.tier - a.tier);
  if (!items.length) return null;
  return el('div', { class: 'badge-row' }, items.map(({ b, tier }) => el('div', {
    class: 'badge-mini', title: `${b.name}${b.tiers.length > 1 ? ` (${TIER_NAMES[tier - 1]})` : ''}`,
  }, badgeIcon(b, tier, 'sm'), el('span', { text: b.name }))));
}
