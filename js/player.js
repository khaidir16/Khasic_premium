'use strict';
/* Mesin pemutar: audio HTML5 + YouTube IFrame, antrian ala Spotify, timer tidur */

const audio = $('#audio-player');
let ytPlayer = null;
let ytReady = false;
let pendingYT = null;
let playToken = 0;
let previewNoticeShown = false;

window.onYouTubeIframeAPIReady = () => {
  ytPlayer = new YT.Player('yt-player', {
    width: '100%',
    height: '100%',
    playerVars: { playsinline: 1, rel: 0 },
    events: {
      onReady: () => {
        ytReady = true;
        ytPlayer.setVolume(fadeOut);
        if (state.muted) ytPlayer.mute();
        if (pendingYT) {
          const { id, autoplay } = pendingYT;
          pendingYT = null;
          loadYouTubeVideo(id, autoplay);
        }
      },
      onStateChange: onYouTubeState,
      onError: onYouTubeError,
    },
  });
};

// Player YouTube (±1,5 MB) baru dimuat saat dibutuhkan agar halaman cepat selesai dimuat.
// Di iPhone, "Tambahkan ke Layar Utama" menunggu halaman selesai dimuat.
let ytApiRequested = false;
function loadYouTubeApi() {
  if (ytApiRequested) return;
  ytApiRequested = true;
  document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));
}

const isYouTube = () => state.playback?.kind === 'yt';
const playbackAllowed = () => !document.hidden || (state.backgroundAudio && state.playback?.kind === 'audio');

function loadYouTubeVideo(id, autoplay = true, start = 0) {
  $('#np-youtube').href = `https://music.youtube.com/watch?v=${encodeURIComponent(id)}`;
  if (!ytReady) {
    pendingYT = { id, autoplay: autoplay && !document.hidden };
    loadYouTubeApi();
  } else if (!autoplay || document.hidden) ytPlayer.cueVideoById(id, start);
  else if (start) ytPlayer.loadVideoById({ videoId: id, startSeconds: start });
  else ytPlayer.loadVideoById(id);
}

function onYouTubeState(e) {
  if (!isYouTube()) {
    // Video yang terlambat mulai (mis. setelah musik dipindah ke perangkat lain) tidak boleh berbunyi
    if (e.data === YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
    return;
  }
  const S = YT.PlayerState;
  if (e.data === S.PLAYING) {
    if (document.hidden) return ytPlayer.pauseVideo();
    if (ytSeekOnPlay) {
      const sec = ytSeekOnPlay;
      ytSeekOnPlay = 0;
      ytPlayer.seekTo(sec, true);
    }
    setPlaying(true);
    ytRetries = 0;
    const pb = state.playback;
    // Simpan video yang berhasil diputar di urutan pertama
    if (pb.i > 0 && state.current?.source === 'catalog') {
      ytMap[keyOf(state.current)] = [pb.ids[pb.i], ...pb.ids.filter((_, j) => j !== pb.i)];
      store.set('ytMap', ytMap);
      cloudPutYt(keyOf(state.current), ytMap[keyOf(state.current)]);
    }
  } else if (e.data === S.PAUSED || e.data === S.CUED) {
    setPlaying(false);
  } else if (e.data === S.ENDED) {
    setPlaying(false);
    onEnded();
  }
}

// Kode yang berarti video memang tidak bisa diputar (bukan gangguan sementara)
const YT_UNPLAYABLE = new Set([2, 100, 101, 150, 152, 153]);
let ytRetries = 0;
let ytLastPos = 0;

function onYouTubeError(e) {
  const pb = state.playback;
  if (pb?.kind !== 'yt') return;
  if (state.isPlaying) setPlaying(false);
  // Gangguan sementara (mis. koneksi putus): muat ulang video yang sama dari posisi terakhir
  if (!YT_UNPLAYABLE.has(e.data) && ytRetries < 2) {
    ytRetries++;
    loadYouTubeVideo(pb.ids[pb.i], true, Math.max(0, ytLastPos - 1));
    return;
  }
  ytRetries = 0;
  ytLastPos = 0;
  // 101/150 = pemilik video melarang diputar di luar YouTube -> coba kandidat lain
  if (pb.i < pb.ids.length - 1) {
    pb.i++;
    loadYouTubeVideo(pb.ids[pb.i]);
    return;
  }
  const t = state.current;
  if (t?.preview) {
    toast(`Video tidak bisa diputar di sini (kode ${e.data}), memutar preview 30 detik.`);
    state.playback = { kind: 'audio', src: t.preview, preview: true };
    emit('playback');
    startPlayback(!document.hidden);
    return;
  }
  toast(`Video tidak bisa diputar di sini (kode ${e.data}). Lanjut…`);
  const token = playToken;
  setTimeout(() => token === playToken && playbackAllowed() && next(true), 1200);
}

let screenLock = null;
let screenLockBlocked = false;

function updateScreenNote() {
  const note = $('#screen-note');
  if (!navigator.wakeLock?.request) note.textContent = 'Tidak didukung browser ini';
  else if (screenLockBlocked) note.textContent = 'Perangkat tidak mengizinkan layar tetap menyala. Periksa mode hemat daya.';
  else if (screenLock?.sentinel) note.textContent = 'Layar tetap menyala. Kamu bisa menguncinya sendiri.';
  else note.textContent = 'Berlaku saat MusikKu terlihat. Kamu tetap bisa mengunci layar sendiri.';
}

function releaseScreenLock() {
  if (!screenLock && !screenLockBlocked) return;
  const lock = screenLock?.sentinel;
  screenLock = null;
  screenLockBlocked = false;
  if (lock && !lock.released) lock.release().catch(err => console.warn('Screen Wake Lock', err));
  updateScreenNote();
}

async function syncScreenLock() {
  if (!state.keepScreenOn || !state.isPlaying || !state.playback || remoteActive() || document.visibilityState !== 'visible') {
    return releaseScreenLock();
  }
  if (!navigator.wakeLock?.request || screenLock) return;
  const request = { sentinel: null };
  screenLock = request;
  try {
    const lock = await navigator.wakeLock.request('screen');
    // Pengguna mungkin sudah menjeda lagu atau berpindah tab sebelum izin diterima.
    if (screenLock !== request) {
      await lock.release();
      return;
    }
    request.sentinel = lock;
    screenLockBlocked = false;
    lock.addEventListener('release', () => {
      if (screenLock !== request) return;
      screenLock = null;
      screenLockBlocked = !document.hidden;
      updateScreenNote();
    }, { once: true });
    updateScreenNote();
  } catch (err) {
    console.warn('Screen Wake Lock', err);
    if (screenLock !== request) return;
    screenLock = null;
    screenLockBlocked = true;
    updateScreenNote();
  }
}

function setPlaybackSession(playing) {
  const session = navigator.audioSession;
  if (!session) return;
  const type = playing && state.backgroundAudio ? 'playback' : 'auto';
  if (session.type === type) return;
  try {
    session.type = type;
  } catch (err) {
    console.warn('AudioSession', err);
  }
}

function updateBackgroundPlayback() {
  if (remoteActive()) return;
  if (!playbackAllowed()) pausePlayback();
  setPlaybackSession(state.playback?.kind === 'audio' && !audio.paused);
  updateMediaPosition();
}

function playAudio() {
  if (!playbackAllowed()) return;
  setPlaybackSession(true);
  const token = playToken;
  audio.play().catch((err) => {
    if (token !== playToken || err.name === 'AbortError') return;
    setPlaybackSession(false);
    setPlaying(false);
    toast(`Gagal memutar: ${err.message}`);
  });
}

audio.addEventListener('play', () => {
  if (state.playback?.kind !== 'audio' || audio.paused) return;
  if (!playbackAllowed()) return audio.pause();
  setPlaying(true);
});
audio.addEventListener('pause', () => {
  if (state.playback?.kind !== 'audio' || !audio.paused) return;
  if (!audio.ended) setPlaybackSession(false);
  setPlaying(false);
});
audio.addEventListener('ended', () => {
  if (state.playback?.kind !== 'audio' || !audio.ended) return;
  onEnded();
  if (audio.paused) setPlaybackSession(false);
});
audio.addEventListener('error', () => {
  if (state.playback?.kind !== 'audio' || !audio.getAttribute('src')) return;
  if (state.isPlaying) setPlaying(false);
  setPlaybackSession(false);
  toast('Lagu gagal dimuat. Lanjut ke berikutnya…');
  const token = playToken;
  setTimeout(() => token === playToken && playbackAllowed() && next(true), 1200);
});

function showYouTube(show) {
  $('#yt-wrap').classList.toggle('hidden', !show);
  $('#np-youtube').hidden = !show;
  document.body.classList.toggle('yt-on', show);
  positionYouTube();
}

/* Ukuran video: "Kecil" (bawaan) = 200×200, ukuran minimum player menurut aturan YouTube; "Besar" = 16:9.
   Player tidak boleh disembunyikan/ditutupi, jadi pilihan ini hanya mengubah ukurannya. */
const YT_MIN = 200;

function setVideoSize(size) {
  if (size !== 'small' && size !== 'large') return;
  state.videoSize = size;
  store.set('videoSize', size);
  updateVideoSizeUI();
}

function updateVideoSizeUI() {
  const large = state.videoSize === 'large';
  document.body.classList.toggle('video-large', large);
  const b = $('#yt-wrap .yt-size');
  if (b) {
    b.replaceChildren(icon(large ? 'shrink' : 'expand'), el('span', { text: large ? 'Perkecil video' : 'Perbesar video' }));
    b.title = large ? 'Perkecil video' : 'Perbesar video';
  }
  positionYouTube();
}

function positionYouTube() {
  const wrap = $('#yt-wrap');
  const slot = $('#np-art-slot');
  if (npOpen && isYouTube() && slot) {
    // Di layar Sedang Diputar video selalu memenuhi tempat sampul (pilihan Kecil/Besar hanya untuk video mengambang)
    const r = slot.getBoundingClientRect();
    Object.assign(wrap.style, {
      left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(YT_MIN, r.width)}px`, height: `${Math.max(YT_MIN, r.height)}px`,
      right: 'auto', bottom: 'auto',
    });
    wrap.classList.add('in-np');
  } else {
    wrap.removeAttribute('style');
    wrap.classList.remove('in-np');
  }
  wrap.classList.toggle('in-karaoke', karaokeOpen && isYouTube());
}

function stopAll({ keepAudio = false } = {}) {
  releaseScreenLock();
  playToken++;
  state.resolving = false;
  pendingYT = null;
  $('#np-youtube').hidden = true;
  if (!keepAudio && audio.getAttribute('src')) {
    setPlaybackSession(false);
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  updateMediaPosition();
  if (ytReady) {
    try { ytPlayer.stopVideo(); } catch { /* player belum siap */ }
  }
}

function directPlayback(t) {
  if (t.source === 'youtube') return { kind: 'yt', ids: [t.id], i: 0 };
  if (t.source === 'radio') { radioClicked(t); return { kind: 'audio', src: t.src, live: true }; }
  if (t.source !== 'catalog') return { kind: 'audio', src: t.src };
  return null;
}

async function resolveCatalogPlayback(t) {
  if (state.keys.youtube) {
    try {
      const ids = await findOnYouTube(t);
      if (ids.length) return { kind: 'yt', ids, i: 0 };
    } catch (err) {
      toast(`${err.message} Memutar preview 30 detik.`);
    }
  } else if (!previewNoticeShown) {
    previewNoticeShown = true;
    toast('Tanpa API key YouTube, lagu hanya diputar preview 30 detik.');
  }
  if (t.preview) return { kind: 'audio', src: t.preview, preview: true };
  throw new Error('Lagu ini tidak tersedia untuk diputar.');
}

function saveQueueState() {
  store.set('queue', state.queue);
  store.set('index', state.index);
  store.set('context', state.context);
  store.set('userQueue', state.userQueue);
  store.set('current', state.current);
  store.set('fromUserQueue', state.fromUserQueue);
  store.set('smartKeys', [...state.smartKeys]);
}

function addHistory(t) {
  state.history = [t, ...state.history.filter((h) => keyOf(h) !== keyOf(t))].slice(0, 30);
  store.set('history', state.history);
}

/* ---------- Memutar ---------- */

// Putar daftar lagu sebagai "konteks" (playlist, album, artis, hasil cari, dll.)
function playContext(tracks, i = 0, context = null) {
  if (!tracks?.length) return;
  state.queue = tracks.slice();
  state.context = context;
  state.smartKeys = new Set();
  pushRecentContext(context);
  playIndex(i);
  if (state.shuffle && state.smartShuffle) applySmartShuffle();
}

function playIndex(i, autoplay = true) {
  const t = state.queue[i];
  if (!t) return;
  state.index = i;
  state.fromUserQueue = false;
  playTrack(t, autoplay);
}

async function playTrack(t, autoplay = true) {
  // Sedang mengendalikan perangkat lain: lagu & antriannya diputar di sana
  if (remoteActive()) {
    remoteCmd('load', { ...packQueue(), ctx: packCtx(state.context) });
    return;
  }
  state.current = t;
  state.loaded = true;
  state.playback = null;
  ytRetries = 0;
  ytLastPos = 0;
  // Ganti sumber langsung agar sesi audio tidak terputus saat berganti lagu di latar belakang.
  let pb = directPlayback(t);
  stopAll({ keepAudio: pb?.kind === 'audio' && autoplay && (!document.hidden || state.backgroundAudio) });
  const token = playToken;
  state.resolving = true;
  setPlaying(false);
  startListen(t);
  saveQueueState();
  addHistory(t);
  emit('track', t);
  jamPublish({ pos: 0, playing: autoplay });

  try {
    if (!pb) pb = await resolveCatalogPlayback(t);
  } catch (err) {
    if (token !== playToken) return;
    state.resolving = false;
    toast(err.message);
    setTimeout(() => token === playToken && next(true), 1500);
    return;
  }
  if (token !== playToken) return;
  state.resolving = false;
  state.playback = pb;
  emit('playback');
  startPlayback(autoplay);
}

// Posisi awal lagu berikutnya (detik), dipakai saat lagu dipindahkan dari perangkat lain.
// YouTube: lompat setelah video mulai berputar (memuat dengan startSeconds bisa membuat video tertahan).
let startAtNext = 0;
let ytSeekOnPlay = 0;
const setStartAt = (sec) => { startAtNext = sec > 2 ? sec : 0; };

function startPlayback(autoplay) {
  const pb = state.playback;
  const start = startAtNext;
  startAtNext = 0;
  if (pb.kind === 'yt') {
    showYouTube(true);
    ytSeekOnPlay = start;
    loadYouTubeVideo(pb.ids[pb.i], autoplay);
  } else {
    showYouTube(false);
    audio.src = pb.src;
    if (start && !pb.live) {
      audio.addEventListener('loadedmetadata', () => {
        if (state.playback === pb) audio.currentTime = start;
      }, { once: true });
    }
    if (autoplay) playAudio();
  }
}

function togglePlay() {
  if (remoteActive()) return remoteCmd(state.isPlaying ? 'pause' : 'play');
  if (state.resolving || !playbackAllowed()) return;
  if (!state.current) {
    if (state.queue.length) playIndex(Math.max(0, state.index));
    else if (state.userQueue.length) next();
    return;
  }
  if (!state.loaded || !state.playback) return playTrack(state.current);
  jamPublish({ playing: !state.isPlaying, pos: getTime() });
  if (isYouTube()) {
    if (!ytReady) return;
    if (ytPlayer.getPlayerState() === YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
    else ytPlayer.playVideo();
  } else if (audio.paused) {
    playAudio();
  } else {
    audio.pause();
  }
}

function pausePlayback() {
  if (remoteActive()) return remoteCmd('pause');
  if (pendingYT) pendingYT.autoplay = false;
  if (isYouTube()) { if (ytReady) ytPlayer.pauseVideo(); }
  else audio.pause();
}

function pauseForSpotify() {
  if (remoteActive()) return;
  // Batalkan pencarian dan perpindahan lagu yang tertunda agar pemutar lokal tidak mulai lagi.
  playToken++;
  pausePlayback();
  if (state.resolving) {
    state.resolving = false;
    state.loaded = false;
    startAtNext = 0;
    showYouTube(false);
    emit('playback');
  }
}

function next(auto = false) {
  if (remoteActive()) return remoteCmd('next');
  if (state.userQueue.length) {
    const t = state.userQueue.shift();
    state.fromUserQueue = true;
    emit('queue');
    return playTrack(t);
  }
  const n = state.queue.length;
  if (!n) return;
  if (state.shuffle && n > 1) {
    let i;
    do { i = Math.floor(Math.random() * n); } while (i === state.index);
    return playIndex(i);
  }
  const i = state.index + 1;
  if (i < n) return playIndex(i);
  if (state.repeat === 'all') return playIndex(0);
  if (state.autoplay) return radio();
  if (!auto) return playIndex(0);
  setPlaying(false);
}

function prev() {
  if (remoteActive()) return remoteCmd('prev');
  if (getTime() > 3) return seek(0);
  if (state.fromUserQueue) {
    if (state.queue[state.index]) return playIndex(state.index);
    return seek(0);
  }
  if (!state.queue.length) return;
  const i = state.index - 1;
  playIndex(i < 0 ? (state.repeat === 'all' ? state.queue.length - 1 : 0) : i);
}

function onEnded() {
  if (!playbackAllowed()) return setPlaying(false);
  if (jamActive()) {
    if (!jam.isHost) { setPlaying(false); return; } // host yang menentukan lagu berikutnya
    if (state.repeat !== 'one' && jamAdvance()) return;
  }
  if (state.sleep?.eot) {
    state.sleep = null;
    updateSleepUI();
    setPlaying(false);
    toast('Timer tidur: musik dihentikan');
    return;
  }
  if (state.repeat === 'one') {
    seek(0);
    if (isYouTube()) ytPlayer.playVideo();
    else playAudio();
  } else {
    // Transisi halus: lagu berikutnya (token berikutnya) mulai pelan lalu naik
    if (state.fadeSec && !state.current?.live) fadeInFor = playToken + 1;
    next(true);
  }
}

/* ---------- Antrian manual ---------- */

function addToQueue(t) {
  if (remoteActive()) { remoteCmd('enqueue', { track: packTrack(t) }); return toast(`Ditambahkan ke antrian di ${connect.remote.name}`); }
  if (jamActive()) return jamQueueAdd(t);
  state.userQueue.push(t);
  saveQueueState();
  emit('queue');
  if (!state.current) return next();
  toast('Ditambahkan ke antrian');
}

function playNext(t) {
  if (remoteActive()) { remoteCmd('enqueue', { track: packTrack(t), next: true }); return toast(`Akan diputar berikutnya di ${connect.remote.name}`); }
  if (jamActive()) return jamQueueAdd(t, true);
  state.userQueue.unshift(t);
  saveQueueState();
  emit('queue');
  if (!state.current) return next();
  toast('Akan diputar berikutnya');
}

function removeQueueItem(which, i) {
  if (which === 'user') {
    state.userQueue.splice(i, 1);
  } else {
    if (i === state.index && !state.fromUserQueue) return;
    state.queue.splice(i, 1);
    if (i < state.index) state.index--;
  }
  saveQueueState();
  emit('queue');
}

function moveQueueItem(which, from, to) {
  const list = which === 'user' ? state.userQueue : state.queue;
  const cur = state.queue[state.index];
  const [t] = list.splice(from, 1);
  list.splice(to, 0, t);
  if (which !== 'user') state.index = state.queue.indexOf(cur);
  saveQueueState();
  emit('queue');
}

function clearUserQueue() {
  state.userQueue = [];
  saveQueueState();
  emit('queue');
}

function playFromUserQueue(i) {
  const t = state.userQueue[i];
  state.userQueue.splice(0, i + 1);
  state.fromUserQueue = true;
  emit('queue');
  playTrack(t);
}

/* ---------- Radio & putar otomatis ---------- */

// Lagu dari Audius/Jamendo/radio dilanjutkan dari sumbernya sendiri; lagu katalog & YouTube memakai similarTo()
async function otherSourcePool(seed) {
  if (seed.source === 'radio') return radioStations('id').catch(() => []);
  if (seed.source === 'audius') return trendingAudius().catch(() => []);
  if (seed.source === 'jamendo') return searchJamendo('').catch(() => []);
  return null;
}

// Rekomendasi disiapkan saat lagu terakhir di antrian mulai diputar, agar tidak ada jeda ketika antrian habis
let radioPrefetch = null;
function prefetchRadio() {
  const t = state.current;
  if (!t || !state.autoplay || state.userQueue.length || state.fromUserQueue || state.index < state.queue.length - 1) return;
  if (jamActive() || remoteActive() || ['radio', 'audius', 'jamendo'].includes(t.source) || radioPrefetch?.key === keyOf(t)) return;
  radioPrefetch = { key: keyOf(t), p: similarTo(t, { n: 6, exclude: [...state.queue.slice(-60), ...state.history] }) };
  radioPrefetch.p.catch(() => {});
}
on('track', () => setTimeout(prefetchRadio, 3000));

// Saat antrian habis: lanjutkan dengan lagu yang setema dengan lagu terakhir. Diisi sedikit-sedikit (6 lagu)
// supaya setiap kelompok berikutnya mengacu ke lagu yang baru saja diputar.
async function radio() {
  const seed = state.current;
  if (!seed) return;
  const token = playToken;
  try {
    const other = await otherSourcePool(seed);
    let fresh;
    if (other) {
      const have = new Set(state.queue.map(keyOf));
      fresh = shuffled(other.filter((t) => !have.has(keyOf(t)))).slice(0, 10);
    } else {
      const pre = radioPrefetch?.key === keyOf(seed) ? radioPrefetch.p : null;
      radioPrefetch = null;
      const have = new Set(state.queue.map(keyOf));
      fresh = ((pre && await pre.catch(() => null)) || await similarTo(seed, { n: 6, exclude: [...state.queue.slice(-60), ...state.history] }))
        .filter((t) => !have.has(keyOf(t)));
    }
    if (token !== playToken) return;
    if (!fresh.length) return setPlaying(false);
    state.queue.push(...fresh);
    saveQueueState();
    toast('Antrian habis — memutar lagu serupa');
    playIndex(state.index + 1);
  } catch {
    setPlaying(false);
  }
}

async function startRadio(t) {
  toast(`Menyiapkan radio "${t.title}"…`);
  const other = await otherSourcePool(t);
  const k = keyOf(t);
  const rest = other
    ? shuffled(other.filter((x) => keyOf(x) !== k)).slice(0, 30)
    : await similarTo(t, { n: 30, exclude: state.history }).catch(() => []);
  playContext([t, ...rest], 0, { type: 'radio', id: k, name: `Radio ${t.title}` });
}

/* ---------- Posisi, volume ---------- */

function getTime() {
  if (remoteActive()) return remoteTime();
  if (isYouTube()) return ytReady ? ytPlayer.getCurrentTime() || 0 : 0;
  return audio.currentTime || 0;
}

function getDuration() {
  if (remoteActive()) return remoteDuration();
  if (isYouTube()) return ytReady ? ytPlayer.getDuration() || 0 : 0;
  if (Number.isFinite(audio.duration)) return audio.duration;
  return state.playback?.preview ? 30 : state.current?.duration || 0;
}

function seek(sec) {
  if (state.current?.live) return;
  if (remoteActive()) {
    if (connect.remoteState) { connect.remoteState.pos = sec; connect.remoteRecv = Date.now(); }
    return remoteCmd('seek', { pos: Math.round(sec * 10) / 10 });
  }
  jamPublish({ pos: sec });
  if (isYouTube()) {
    if (ytReady && !document.hidden) ytPlayer.seekTo(sec, true);
  } else if (audio.getAttribute('src')) {
    audio.currentTime = sec;
  }
}

const sendRemoteVolume = debounce((v) => remoteCmd('volume', { vol: v }), 300);

function setVolume(v) {
  if (remoteActive()) {
    state.volume = v;
    $('#volume')?.style.setProperty('--p', `${v}%`);
    sendRemoteVolume(v);
    return;
  }
  state.volume = v;
  audio.volume = v / 100;
  if (ytReady) ytPlayer.setVolume(v);
  fadeOut = v;
  store.set('volume', v);
  $('#volume')?.style.setProperty('--p', `${v}%`);
  if (state.muted && v > 0) toggleMute();
  updateVolumeUI();
}

function toggleMute() {
  state.muted = !state.muted;
  audio.muted = state.muted;
  if (ytReady) (state.muted ? ytPlayer.mute() : ytPlayer.unMute());
  updateVolumeUI();
}

function updateVolumeUI() {
  const b = $('[data-act=mute]');
  if (b) b.textContent = state.muted || state.volume === 0 ? '🔇' : state.volume < 50 ? '🔉' : '🔊';
}

/* ---------- Transisi halus antarlagu ----------
   Hanya ada satu player YouTube, jadi dua lagu tidak bisa berbunyi bersamaan. Sebagai gantinya volume
   memudar di detik terakhir lagu, lalu lagu berikutnya (yang berganti otomatis) mulai pelan dan naik.
   Volume pengguna (state.volume) tidak diubah; yang diatur hanya volume keluaran. */
let fadeOut = state.volume; // volume keluaran terakhir yang diterapkan
let fadeInFor = -1; // playToken lagu yang harus mulai pelan
let fadeInStart = 0;

function setFade(sec) {
  state.fadeSec = [0, 3, 6, 10].includes(sec) ? sec : 0;
  store.set('fadeSec', state.fadeSec);
  if (!state.fadeSec) { fadeInFor = -1; fadeInStart = 0; }
}

function updateFade() {
  let k = 1;
  const f = state.fadeSec;
  if (f && !remoteActive() && state.current && !state.current.live) {
    const dur = getDuration();
    const left = dur - getTime();
    if (state.isPlaying && dur > f * 3 && state.repeat !== 'one' && !seeking.size && left <= f) k = Math.max(0, left / f);
    if (fadeInFor === playToken) k = Math.min(k, 0.03); // tunggu lagu berikutnya benar-benar mulai
    if (fadeInStart) {
      const p = (Date.now() - fadeInStart) / (f * 1000);
      if (p >= 1) fadeInStart = 0;
      else k = Math.min(k, Math.max(0.03, p));
    }
  }
  const v = Math.round(state.volume * k);
  if (v === fadeOut) return;
  fadeOut = v;
  audio.volume = v / 100;
  if (ytReady) ytPlayer.setVolume(v);
}

/* ---------- Timer tidur ---------- */

function setSleep(v) {
  if (v == null) {
    state.sleep = null;
    toast('Timer tidur dimatikan');
  } else if (v === 'eot') {
    state.sleep = { eot: true };
    toast('Musik akan berhenti di akhir lagu ini');
  } else {
    state.sleep = { at: Date.now() + v * 60e3 };
    toast(`Musik akan berhenti dalam ${v} menit`);
  }
  updateSleepUI();
}

function openSleepMenu(anchor) {
  openMenu([
    ...[5, 10, 15, 30, 45, 60].map((m) => ({ icon: '🌙', label: `${m} menit`, action: () => setSleep(m) })),
    { icon: '⏹', label: 'Akhir lagu ini', action: () => setSleep('eot') },
    state.sleep ? { sep: true } : null,
    state.sleep ? { icon: '✕', label: 'Matikan timer', action: () => setSleep(null) } : null,
  ], anchor, { label: 'Timer tidur', title: 'Timer tidur' });
}

function updateSleepUI() {
  for (const b of $$('[data-act=sleep]')) {
    b.classList.toggle('on', !!state.sleep);
    b.title = !state.sleep ? 'Timer tidur'
      : state.sleep.eot ? 'Timer tidur: akhir lagu'
        : `Timer tidur: ${Math.ceil((state.sleep.at - Date.now()) / 60e3)} menit lagi`;
  }
}

function checkSleep() {
  if (state.sleep?.at && Date.now() >= state.sleep.at) {
    state.sleep = null;
    pausePlayback();
    updateSleepUI();
    toast('Timer tidur: musik dihentikan');
  }
}

/* ---------- Status UI pemutar ---------- */

function setPlaying(playing) {
  state.isPlaying = playing;
  if (playing && fadeInFor === playToken) { fadeInFor = -1; fadeInStart = Date.now(); }
  document.body.classList.toggle('is-playing', playing);
  emit('playstate', playing);
  for (const b of $$('[data-act=play]')) {
    b.textContent = playing ? '⏸' : '▶';
    b.setAttribute('aria-label', playing ? 'Jeda' : 'Putar');
    b.title = playing ? 'Jeda' : 'Putar';
  }
  for (const b of $$('[data-ctx-play]')) {
    const p = playing && isCtxPlaying(b.dataset.ctxPlay);
    b.textContent = p ? '⏸' : '▶';
  }
  if (navigator.mediaSession) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}

function updateModeButtons() {
  for (const b of $$('[data-act=shuffle]')) {
    b.classList.toggle('on', state.shuffle);
    b.classList.toggle('smart', state.shuffle && state.smartShuffle);
    b.title = !state.shuffle ? 'Acak: mati' : state.smartShuffle ? 'Acak Pintar' : 'Acak';
  }
  for (const rep of $$('[data-act=repeat]')) {
    rep.classList.toggle('on', state.repeat !== 'off');
    rep.textContent = state.repeat === 'one' ? '🔂' : '🔁';
    rep.title = { off: 'Ulangi: mati', all: 'Ulangi: semua', one: 'Ulangi: satu lagu' }[state.repeat];
  }
}

// Tombol acak berganti: Acak -> Acak Pintar -> mati (seperti Spotify)
function toggleShuffle() {
  if (!state.shuffle) [state.shuffle, state.smartShuffle] = [true, false];
  else if (!state.smartShuffle) state.smartShuffle = true;
  else [state.shuffle, state.smartShuffle] = [false, false];
  store.set('shuffle', state.shuffle);
  store.set('smartShuffle', state.smartShuffle);
  updateModeButtons();
  toast(!state.shuffle ? 'Putar acak mati' : state.smartShuffle ? '✨ Acak Pintar aktif: lagu serupa ikut disisipkan' : 'Putar acak aktif');
  if (state.smartShuffle) applySmartShuffle();
  else clearSmartShuffle();
}

/* ---------- Acak Pintar ---------- */

let smartToken = 0;

async function applySmartShuffle() {
  if (!state.shuffle || !state.smartShuffle || jamActive() || remoteActive()) return;
  const base = state.queue.filter((t) => !state.smartKeys.has(keyOf(t)));
  // Radio sudah berisi lagu serupa; antrian yang terlalu pendek tidak punya cukup petunjuk selera
  if (base.length < 3 || state.context?.type === 'radio') return;
  const token = ++smartToken;
  let recs;
  try {
    recs = await suggestFor(base, { n: Math.min(15, Math.max(5, Math.ceil(base.length / 3))), seed: `${Date.now()}` });
  } catch {
    return;
  }
  if (token !== smartToken || !state.shuffle || !state.smartShuffle || !recs.length) return;
  const cur = state.queue[state.index];
  const keep = state.queue.filter((t) => t === cur || !state.smartKeys.has(keyOf(t)));
  const curSmart = cur && state.smartKeys.has(keyOf(cur));
  // Sisipkan tersebar: kira-kira satu lagu saran setiap tiga lagu
  const out = [];
  const step = keep.length / recs.length;
  let r = 0;
  keep.forEach((t, i) => {
    out.push(t);
    while (r < recs.length && i + 1 >= Math.round((r + 1) * step)) out.push(recs[r++]);
  });
  out.push(...recs.slice(r));
  state.queue = out;
  state.index = Math.max(0, out.indexOf(cur));
  state.smartKeys = new Set(recs.map(keyOf));
  if (curSmart) state.smartKeys.add(keyOf(cur));
  saveQueueState();
  emit('queue');
  updateSmartLabel();
}

const updateSmartLabel = () => { const n = $('#np-source'); if (n) n.textContent = playbackLabel(); };

function clearSmartShuffle() {
  smartToken++;
  if (!state.smartKeys.size) return;
  const cur = state.queue[state.index];
  state.queue = state.queue.filter((t) => t === cur || !state.smartKeys.has(keyOf(t)));
  state.index = Math.max(0, state.queue.indexOf(cur));
  state.smartKeys = new Set();
  saveQueueState();
  emit('queue');
  updateSmartLabel();
}

function cycleRepeat() {
  state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
  store.set('repeat', state.repeat);
  updateModeButtons();
}

function setupMediaSession() {
  const session = navigator.mediaSession;
  if (!session?.setActionHandler) return;
  const actions = {
    play: () => !state.isPlaying && togglePlay(),
    pause: () => state.isPlaying && togglePlay(),
    previoustrack: prev,
    nexttrack: () => next(false),
    seekto: ({ seekTime }) => {
      if (state.playback?.kind !== 'audio' || state.playback.live || !Number.isFinite(seekTime)) return;
      if (Number.isFinite(audio.duration)) seek(Math.max(0, Math.min(seekTime, audio.duration)));
    },
  };
  for (const [name, handler] of Object.entries(actions)) {
    try {
      session.setActionHandler(name, (details) => {
        if (playbackAllowed() || remoteActive()) handler(details);
      });
    } catch (err) {
      console.warn('MediaSession', name, err);
    }
  }
  for (const event of ['durationchange', 'playing', 'pause', 'seeked', 'ratechange']) {
    audio.addEventListener(event, updateMediaPosition);
  }
}

function updateMediaPosition() {
  const session = navigator.mediaSession;
  if (!session?.setPositionState) return;
  const { duration, currentTime, playbackRate } = audio;
  if (state.playback?.kind !== 'audio' || state.playback.live || !Number.isFinite(duration) || duration <= 0 || !playbackRate) {
    session.setPositionState();
    return;
  }
  session.setPositionState({ duration, position: Math.max(0, Math.min(currentTime, duration)), playbackRate });
}

function updateMediaSession() {
  if (!navigator.mediaSession || typeof MediaMetadata === 'undefined' || !state.current) return;
  const t = state.current;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || SOURCE_LABEL[t.source],
    artwork: t.artwork ? [{ src: artUrl(t.artwork, 600), sizes: '600x600' }] : [],
  });
}

const seeking = new Set();
let tickCount = 0;
function tick() {
  trackListening();
  checkSleep();
  updateFade();
  if (++tickCount % 60 === 0) { flushPlays(); updateSleepUI(); }
  const dur = getDuration();
  const cur = getTime();
  if (isYouTube() && cur > 0) ytLastPos = cur;
  for (const s of $$('.seek-input')) {
    if (!seeking.has(s)) s.value = dur ? Math.round((cur / dur) * 1000) : 0;
    s.style.setProperty('--p', `${s.value / 10}%`);
  }
  const shown = seeking.size ? ([...seeking][0].value / 1000) * dur : cur;
  for (const n of $$('.time-cur')) n.textContent = fmt(shown);
  const live = !!state.current?.live;
  for (const n of $$('.time-dur')) n.textContent = live ? 'LIVE' : fmt(dur);
  document.body.classList.toggle('is-live', live);
  const bar = $('#mini-progress');
  if (bar) bar.style.width = dur ? `${(cur / dur) * 100}%` : '0';
  syncLyrics(cur);
  syncKaraoke(cur);
  syncJam();
}
