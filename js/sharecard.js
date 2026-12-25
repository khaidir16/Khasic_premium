'use strict';
/* Kartu lagu 1080×1920 untuk Story IG/WA: sampul, judul, artis, dan baris lirik pilihan */

const CARD_MAX_LINES = 4;
const cardState = { track: null, style: 'color', lines: [], lyrics: [], color: DEFAULT_COLOR, art: null, logo: null, token: 0 };

const cardFont = (w, px) => `${w} ${px}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;

// Pecah teks menjadi baris yang muat di lebar maxW (maks. maxLines, sisanya diberi …)
function wrapText(ctx, text, maxW, maxLines) {
  const out = [];
  let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const tryLine = line ? `${line} ${w}` : w;
    if (ctx.measureText(tryLine).width <= maxW || !line) line = tryLine;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  if (out.length > maxLines) {
    out.length = maxLines;
    out[maxLines - 1] = fitText(ctx, `${out[maxLines - 1]}…`, maxW);
  }
  return out.map((l) => fitText(ctx, l, maxW));
}

// Blur murah & didukung semua browser: kecilkan sampul lalu perbesar lagi dengan penghalusan
function drawBlurred(ctx, im, W, H) {
  const tiny = document.createElement('canvas');
  tiny.width = 18;
  tiny.height = 32;
  const t = tiny.getContext('2d');
  const s = Math.max(tiny.width / im.width, tiny.height / im.height);
  t.drawImage(im, (tiny.width - im.width * s) / 2, (tiny.height - im.height * s) / 2, im.width * s, im.height * s);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tiny, 0, 0, W, H);
}

function drawCover(ctx, im, x, y, size, r) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  roundRect(ctx, x, y, size, size, r);
  ctx.fillStyle = '#222';
  ctx.fill();
  ctx.restore();
  if (!im) return;
  ctx.save();
  roundRect(ctx, x, y, size, size, r);
  ctx.clip();
  const s = Math.max(size / im.width, size / im.height);
  ctx.drawImage(im, x + (size - im.width * s) / 2, y + (size - im.height * s) / 2, im.width * s, im.height * s);
  ctx.restore();
}

function renderCard(canvas) {
  const t = cardState.track;
  const W = 1080;
  const H = 1920;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Latar
  if (cardState.style === 'blur' && cardState.art) {
    drawBlurred(ctx, cardState.art, W, H);
    ctx.fillStyle = 'rgba(0,0,0,.38)';
    ctx.fillRect(0, 0, W, H);
  } else if (cardState.style === 'dark') {
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W * 0.2, 0, 0, W * 0.2, 0, H * 0.75);
    g.addColorStop(0, `${cardState.color.replace('rgb', 'rgba').replace(')', ', .55)')}`);
    g.addColorStop(1, 'rgba(16,16,16,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, cardState.color);
    g.addColorStop(1, '#0d0d0d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  const lines = cardState.lines.map((i) => cardState.lyrics[i]).filter(Boolean);
  ctx.fillStyle = '#fff';
  if (!lines.length) {
    // Sampul besar + judul
    drawCover(ctx, cardState.art, 130, 300, 820, 40);
    ctx.font = cardFont(800, 76);
    const title = wrapText(ctx, t.title, 820, 2);
    title.forEach((l, i) => ctx.fillText(l, 130, 1260 + i * 88));
    ctx.font = cardFont(600, 44);
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.fillText(fitText(ctx, t.artist || '', 820), 130, 1260 + title.length * 88 + 22);
  } else {
    // Panel lirik
    ctx.font = cardFont(800, 68);
    // Tiap baris lirik bisa terbungkus; beri jarak ekstra antar baris lirik agar mudah dibaca
    const shown = [];
    let y = 0;
    for (const l of lines) {
      if (shown.length) y += 26;
      for (const row of wrapText(ctx, l, 780, 3)) { shown.push({ row, y }); y += 86; }
    }
    const panelH = 330 + y + 60;
    const top = Math.max(200, Math.round((H - 260 - panelH) / 2));
    ctx.save();
    roundRect(ctx, 80, top, W - 160, panelH, 48);
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.fill();
    ctx.restore();
    drawCover(ctx, cardState.art, 140, top + 60, 190, 22);
    ctx.fillStyle = '#fff';
    ctx.font = cardFont(800, 50);
    const tl = wrapText(ctx, t.title, 520, 2);
    tl.forEach((l, i) => ctx.fillText(l, 370, top + 130 + i * 58));
    ctx.font = cardFont(600, 36);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillText(fitText(ctx, t.artist || '', 520), 370, top + 130 + tl.length * 58 + 6);
    ctx.fillStyle = '#fff';
    ctx.font = cardFont(800, 68);
    for (const s of shown) ctx.fillText(s.row, 140, top + 380 + s.y);
  }

  // Kaki: logo + nama aplikasi
  if (cardState.logo) {
    ctx.save();
    roundRect(ctx, 130, H - 210, 84, 84, 20);
    ctx.clip();
    ctx.drawImage(cardState.logo, 130, H - 210, 84, 84);
    ctx.restore();
  }
  ctx.fillStyle = '#fff';
  ctx.font = cardFont(800, 40);
  ctx.fillText(tr(`Dengarkan di ${brandName()}`), 236, H - 160);
  ctx.font = cardFont(600, 30);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  ctx.fillText(location.host || '', 236, H - 118);
}

const redrawCard = () => { if (cardState.track) renderCard($('#card-canvas')); };

function renderLyricPicker() {
  const box = $('#card-lyrics');
  if (cardState.lyrics === null) return box.replaceChildren(el('p', { class: 'muted small', text: 'Memuat lirik…' }));
  if (!cardState.lyrics.length) return box.replaceChildren(el('p', { class: 'muted small', text: 'Lirik lagu ini tidak tersedia. Kartu dibuat dengan sampul besar.' }));
  box.replaceChildren(...cardState.lyrics.map((text, i) => {
    const on = cardState.lines.includes(i);
    return el('button', {
      type: 'button', class: `card-line${on ? ' on' : ''}`, 'aria-pressed': String(on), text,
      onclick: () => {
        if (on) cardState.lines = cardState.lines.filter((x) => x !== i);
        else if (cardState.lines.length >= CARD_MAX_LINES) return toast(`Maksimal ${CARD_MAX_LINES} baris lirik`);
        else cardState.lines = [...cardState.lines, i].sort((a, b) => a - b);
        renderLyricPicker();
        redrawCard();
      },
    });
  }));
}

async function openShareCard(t, { pick = [] } = {}) {
  if (!t) return;
  const token = ++cardState.token;
  Object.assign(cardState, { track: t, style: 'color', lines: [], lyrics: null, art: null, color: DEFAULT_COLOR });
  for (const r of $$('input[name=card-style]')) r.checked = r.value === 'color';
  renderLyricPicker();
  $('#dlg-card').showModal();
  try { await Promise.all([document.fonts.load(cardFont(800, 40)), document.fonts.load(cardFont(600, 40))]); } catch { /* font cadangan */ }
  // Video YouTube: thumbnail 1280×720 tanpa garis hitam bila ada
  const hiRes = t.source === 'youtube' ? `https://i.ytimg.com/vi/${t.id}/hq720.jpg` : null;
  const [art, logo, color] = await Promise.all([
    (hiRes ? loadImg(hiRes) : Promise.resolve(null)).then((im) => im || loadImg(t.artwork)),
    cardState.logo ? cardState.logo : loadImg('icons/icon-192.png'), dominantColor(t.artwork),
  ]);
  if (token !== cardState.token) return;
  Object.assign(cardState, { art, logo, color });
  redrawCard();
  let lyr = null;
  try { lyr = t.source === 'radio' ? null : await fetchLyrics(t); } catch { /* tanpa lirik */ }
  if (token !== cardState.token) return;
  const raw = lyr?.synced ? lyr.synced.map((l) => l.text) : (lyr?.plain || '').split('\n');
  cardState.lyrics = [...new Set(raw.map((s) => s.trim()).filter((s) => s && !/^\[.*\]$/.test(s)))].slice(0, 120);
  // Baris yang dipilih langsung dari tampilan lirik
  cardState.lines = [...new Set(pick.map((s) => cardState.lyrics.indexOf(s.trim())).filter((i) => i >= 0))]
    .sort((a, b) => a - b).slice(0, CARD_MAX_LINES);
  renderLyricPicker();
  if (cardState.lines.length) {
    redrawCard();
    $('#card-lyrics .card-line.on')?.scrollIntoView({ block: 'center' });
  }
}

async function cardBlob() {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  renderCard(c);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

const cardFileName = () => `${brandName()}-${(cardState.track?.title || 'lagu').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'lagu'}.png`;

async function shareCardImage() {
  const blob = await cardBlob();
  if (!blob) return toast('Gagal membuat gambar.');
  const t = cardState.track;
  const file = new File([blob], cardFileName(), { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: t.title, text: `${t.title} — ${t.artist} 🎧 ${trackShareUrl(t)}`.trim() });
      bumpCounter('card');
      return;
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
  downloadCardImage(blob);
}

async function downloadCardImage(blob) {
  const b = blob || await cardBlob();
  if (!b) return toast('Gagal membuat gambar.');
  const a = el('a', { href: URL.createObjectURL(b), download: cardFileName() });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30e3);
  toast('Gambar tersimpan');
  bumpCounter('card');
}

function setupShareCard() {
  for (const r of $$('input[name=card-style]')) r.addEventListener('change', () => { cardState.style = r.value; redrawCard(); });
  $('#card-share').addEventListener('click', shareCardImage);
  $('#card-download').addEventListener('click', () => downloadCardImage());
  $('#dlg-card').addEventListener('close', () => { cardState.token++; cardState.track = null; });
}
