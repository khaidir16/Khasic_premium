'use strict';
/* Wrapped versi cerita: slide ala Instagram Story + kartu ringkasan yang bisa dibagikan sebagai gambar */

const STORY_MS = 6000;
const story = { slides: [], i: 0, timer: null, start: 0, elapsed: 0, paused: false, data: null };

const PERIOD_LABEL = { 28: '4 minggu terakhir', 182: '6 bulan terakhir', 0: 'Sepanjang waktu' };

function listeningPersona(plays, s) {
  const hours = new Array(24).fill(0);
  for (const p of plays) hours[new Date(p.at).getHours()] += 1;
  const night = hours.slice(22).concat(hours.slice(0, 4)).reduce((a, b) => a + b, 0);
  const morning = hours.slice(5, 11).reduce((a, b) => a + b, 0);
  const variety = s.topArtists.length / Math.max(1, s.plays);
  const loyal = s.topTracks[0] ? s.topTracks[0].count / Math.max(1, s.plays) : 0;
  const peak = hours.indexOf(Math.max(...hours));
  if (night / s.plays > 0.35) return { name: 'Burung Hantu', emoji: '🌙', desc: 'Musikmu paling hidup saat semua orang sudah tidur.', peak };
  if (morning / s.plays > 0.4) return { name: 'Si Pagi Ceria', emoji: '☀', desc: 'Kamu memulai hari dengan lagu favorit.', peak };
  if (loyal > 0.25) return { name: 'Si Setia', emoji: '♥', desc: 'Sekali suka satu lagu, kamu putar terus sampai hafal.', peak };
  if (variety > 0.5) return { name: 'Si Penjelajah', emoji: '🔍', desc: 'Selalu mencari artis baru, jarang mengulang.', peak };
  return { name: 'Pendengar Sejati', emoji: '🎵', desc: 'Musik selalu menemanimu di segala suasana.', peak };
}

function minutesComparison(min) {
  if (min >= 180 * 2) return `Setara ${Math.round(min / 180)}× perjalanan Jakarta–Bandung 🚗`;
  if (min >= 90) return `Setara ${Math.round(min / 90)}× nonton pertandingan sepak bola ⚽`;
  return `Setara ${Math.max(1, Math.round(min / 4))} lagu berdurasi 4 menit`;
}

function openWrapped(days = statsDays) {
  flushPlays();
  const since = days ? Date.now() - days * 86400e3 : 0;
  const plays = state.plays.filter((p) => p.at >= since);
  const s = statsFor(days);
  if (!s.plays) return toast('Belum ada data. Putar beberapa lagu dulu ya!');
  const min = Math.round(s.sec / 60);
  const persona = listeningPersona(plays, s);
  const topA = s.topArtists[0];
  const topT = s.topTracks[0];
  story.data = { days, s, min, persona, topA, topT };
  const big = (text, cls = '') => el('div', { class: `st-big ${cls}`, text });
  const label = (text) => el('div', { class: 'st-label', text });
  const rank = (items) => el('ol', { class: 'st-rank' }, items.map((x, i) => el('li', {},
    el('span', { class: 'st-n', text: String(i + 1) }), img(x.artwork, x.round ? 'round' : ''),
    el('div', { class: 'meta' }, el('div', { class: 'title', text: x.title }), x.sub ? el('div', { class: 'artist', text: x.sub }) : null))));

  story.slides = [
    { bg: 'linear-gradient(160deg,#1ed760,#0a7f9c 60%,#121212)', body: [
      el('img', { class: 'st-logo', src: 'icons/logo.svg', alt: '' }), label(PERIOD_LABEL[days] || ''),
      big(`${brandName()} Wrapped`, 'xl'), el('p', { class: 'st-p', text: 'Yuk lihat perjalanan musikmu! Ketuk kanan untuk lanjut →' })] },
    { bg: 'linear-gradient(160deg,#ff4f8b,#7c5cff)', body: [
      label('Kamu mendengarkan musik selama'), big(min.toLocaleString(LOCALE), 'xxl'), big('menit'),
      el('p', { class: 'st-p', text: minutesComparison(min) }),
      el('p', { class: 'st-p dim', text: `${s.plays.toLocaleString(LOCALE)} lagu diputar • ${s.topArtists.length} artis berbeda` })] },
    topA && { bg: 'linear-gradient(160deg,#ff8a00,#e8115b)', body: [
      label('Artis teratasmu'), img(topA.artwork, 'st-art round', 600), big(topA.name, 'lg'),
      el('p', { class: 'st-p', text: `${topA.count}× diputar • ${fmtTotal(topA.sec)}` })] },
    { bg: 'linear-gradient(160deg,#148a08,#1e3264)', body: [
      label('Top 5 artis'), rank(s.topArtists.slice(0, 5).map((a) => ({ title: a.name, sub: `${a.count}× diputar`, artwork: a.artwork, round: true })))] },
    topT && { bg: 'linear-gradient(160deg,#19b4c9,#7c5cff)', body: [
      label('Lagu yang paling sering kamu putar'), img(topT.track.artwork, 'st-art', 600), big(topT.track.title, 'lg'),
      el('p', { class: 'st-p', text: `${topT.track.artist} • ${topT.count}× diputar` })] },
    { bg: 'linear-gradient(160deg,#dc148c,#1e3264)', body: [
      label('Top 5 lagu'), rank(s.topTracks.slice(0, 5).map((x) => ({ title: x.track.title, sub: `${x.track.artist} • ${x.count}×`, artwork: x.track.artwork })))] },
    { bg: 'linear-gradient(160deg,#ffd23f,#ff8a00 55%,#e8115b)', body: [
      label('Kepribadian musikmu'), el('div', { class: 'st-emoji', text: persona.emoji }), big(persona.name, 'lg'),
      el('p', { class: 'st-p', text: persona.desc }),
      el('p', { class: 'st-p dim', text: `Jam favoritmu: ${String(persona.peak).padStart(2, '0')}.00` })] },
    { bg: 'linear-gradient(160deg,#121212,#1e3264)', summary: true, body: [
      label('Ringkasan'), summaryCard(story.data),
      el('div', { class: 'st-actions' },
        el('button', { class: 'primary', onclick: (e) => { e.stopPropagation(); shareWrappedImage(); } }, '↗', ' Bagikan gambar'),
        el('button', { class: 'ghost', onclick: (e) => { e.stopPropagation(); showSlide(0); } }, 'Ulangi'))] },
  ].filter(Boolean);

  const ov = $('#story');
  ov.hidden = false;
  document.body.classList.add('story-on');
  history.pushState({ overlay: 'story' }, '', location.href);
  $('#st-bars').replaceChildren(...story.slides.map(() => el('div', { class: 'st-bar' }, el('i'))));
  showSlide(0);
}

function summaryCard({ s, min, persona }) {
  return el('div', { class: 'st-summary' },
    el('div', { class: 'st-sum-grid' },
      el('div', {}, el('small', { text: 'Top artis' }), el('ol', {}, s.topArtists.slice(0, 5).map((a) => el('li', { text: a.name })))),
      el('div', {}, el('small', { text: 'Top lagu' }), el('ol', {}, s.topTracks.slice(0, 5).map((x) => el('li', { text: x.track.title }))))),
    el('div', { class: 'st-sum-grid' },
      el('div', {}, el('small', { text: 'Menit mendengarkan' }), el('b', { text: min.toLocaleString(LOCALE) })),
      el('div', {}, el('small', { text: 'Kepribadian' }), el('b', { text: persona.name }))));
}

function showSlide(i) {
  story.i = Math.max(0, Math.min(i, story.slides.length - 1));
  const sl = story.slides[story.i];
  const stage = $('#st-stage');
  stage.style.background = sl.bg;
  stage.replaceChildren(el('div', { class: 'st-slide' }, sl.body));
  $$('#st-bars .st-bar').forEach((b, j) => {
    b.classList.toggle('done', j < story.i);
    b.classList.toggle('now', j === story.i);
    b.firstChild.style.width = j < story.i ? '100%' : '0%';
  });
  story.elapsed = 0;
  story.start = performance.now();
  story.paused = false;
  clearInterval(story.timer);
  if (sl.summary) return; // slide terakhir tidak berganti otomatis
  story.timer = setInterval(() => {
    if (story.paused) return;
    const t = story.elapsed + (performance.now() - story.start);
    const bar = $$('#st-bars .st-bar')[story.i]?.firstChild;
    if (bar) bar.style.width = `${Math.min(100, (t / STORY_MS) * 100)}%`;
    if (t >= STORY_MS) showSlide(story.i + 1);
  }, 50);
}

function pauseStory(p) {
  if (p && !story.paused) { story.elapsed += performance.now() - story.start; story.paused = true; }
  else if (!p && story.paused) { story.start = performance.now(); story.paused = false; }
}

function closeWrapped() {
  if ($('#story').hidden) return;
  if (history.state?.overlay === 'story') history.back();
  else hideWrapped();
}

function hideWrapped() {
  clearInterval(story.timer);
  $('#story').hidden = true;
  document.body.classList.remove('story-on');
}

window.addEventListener('popstate', () => {
  if (!$('#story')?.hidden && history.state?.overlay !== 'story') hideWrapped();
});

function setupStory() {
  const stage = $('#st-stage');
  let downAt = 0;
  stage.addEventListener('pointerdown', () => { downAt = performance.now(); pauseStory(true); });
  stage.addEventListener('pointerup', (e) => {
    pauseStory(false);
    if (e.target.closest('button, a')) return;
    if (performance.now() - downAt > 400) return; // tahan = jeda saja
    const r = stage.getBoundingClientRect();
    showSlide(story.i + (e.clientX - r.left < r.width * 0.33 ? -1 : 1));
  });
  stage.addEventListener('pointerleave', () => pauseStory(false));
  document.addEventListener('keydown', (e) => {
    if ($('#story').hidden) return;
    if (e.key === 'ArrowRight') showSlide(story.i + 1);
    else if (e.key === 'ArrowLeft') showSlide(story.i - 1);
    else if (e.key === 'Escape') closeWrapped();
  });
}

/* ---------- Gambar ringkasan 1080×1920 (untuk IG Story / WA) ---------- */

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = artUrl(src, 600);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxW) {
  let t = String(text);
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

async function renderWrappedImage() {
  const { s, min, persona, topA, days } = story.data;
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px "Plus Jakarta Sans", system-ui, sans-serif`;
  try { await Promise.all([document.fonts.load(font(800, 40)), document.fonts.load(font(600, 40))]); } catch { /* font cadangan */ }

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1ed760');
  g.addColorStop(0.45, '#0a7f9c');
  g.addColorStop(1, '#121212');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.08)';
  ctx.beginPath(); ctx.arc(W - 80, 160, 300, 0, Math.PI * 2); ctx.fill();

  const [logo, artistImg, ...trackImgs] = await Promise.all([
    loadImg('icons/icon-192.png'), loadImg(topA?.artwork),
    ...s.topTracks.slice(0, 5).map((x) => loadImg(x.track.artwork)),
  ]);
  if (logo) ctx.drawImage(logo, 80, 90, 96, 96);
  ctx.fillStyle = '#fff';
  ctx.font = font(800, 52);
  ctx.fillText(`${brandName()} Wrapped`, 196, 158);
  ctx.font = font(600, 34);
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  ctx.fillText(tr(PERIOD_LABEL[days] || ''), 196, 202);

  if (artistImg) {
    ctx.save();
    ctx.beginPath(); ctx.arc(W / 2, 470, 190, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(artistImg, W / 2 - 190, 280, 380, 380);
    ctx.restore();
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.font = font(600, 34);
  ctx.fillText(tr('Artis teratas'), W / 2, 730);
  ctx.fillStyle = '#fff';
  ctx.font = font(800, 72);
  ctx.fillText(fitText(ctx, topA?.name || '-', W - 160), W / 2, 815);
  ctx.textAlign = 'left';

  roundRect(ctx, 60, 880, W - 120, 760, 36);
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fill();
  ctx.fillStyle = '#1ed760';
  ctx.font = font(800, 36);
  ctx.fillText(tr('TOP 5 LAGU'), 110, 950);
  s.topTracks.slice(0, 5).forEach((x, i) => {
    const y = 990 + i * 116;
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = font(800, 40);
    ctx.fillText(String(i + 1), 110, y + 62);
    if (trackImgs[i]) ctx.drawImage(trackImgs[i], 160, y, 96, 96);
    ctx.fillStyle = '#fff';
    ctx.font = font(800, 38);
    ctx.fillText(fitText(ctx, x.track.title, W - 420), 280, y + 44);
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.font = font(600, 30);
    ctx.fillText(fitText(ctx, `${x.track.artist} • ${x.count}×`, W - 420), 280, y + 86);
  });

  const box = (x, label, value) => {
    roundRect(ctx, x, 1680, 450, 150, 30);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = font(600, 28);
    ctx.fillText(tr(label), x + 30, 1728);
    ctx.fillStyle = '#fff';
    ctx.font = font(800, 50);
    ctx.fillText(fitText(ctx, value, 400), x + 30, 1795);
  };
  box(60, 'Menit mendengarkan', min.toLocaleString(LOCALE));
  box(570, 'Kepribadian', tr(persona.name));

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.font = font(600, 26);
  ctx.fillText(location.host || brandName(), W / 2, 1885);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

async function shareWrappedImage() {
  toast('Membuat gambar…');
  const blob = await renderWrappedImage();
  if (!blob) return toast('Gagal membuat gambar.');
  const file = new File([blob], `${brandName()}-wrapped.png`, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `${brandName()} Wrapped`, text: tr(`${brandName()} Wrapped aku 🎧`) });
      return;
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  toast('Gambar Wrapped tersimpan');
}
