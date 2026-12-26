'use strict';

// Uji katalog saja. Kandidat masih perlu pemeriksaan hak dan pemutaran rekaman penuh.
const { setTimeout: wait } = require('node:timers/promises');

// ID rekaman iTunes tetap agar setiap penyedia mendapat sampel yang sama.
const sample = {
  'Pop Indonesia': [1481804596, 1512861068, 1707487554, 1693108606, 1590801595, 1674118304, 1846781247, 1735686438,
    326506560, 1789526398, 1455074686, 1703287801, 1703287778, 6836788114, 1862469451],
  Dangdut: [1790150960, 1557269648, 1745097535, 1885464114, 6830245451, 6827549436, 1810575571, 6842988617,
    6817361450, 1833080938, 6839952433, 1544729711, 1764286328, 1609612811, 1188252940],
  'Musik Timur': [1799649384, 1799283288, 1800046240, 1801780486, 1801780031, 1867777845, 6815604625,
    1889343825, 6773021561, 1750950242, 1721216007, 1889098146, 1868956761, 6767536022],
  Reggae: [931961479, 1440256679, 1469575900, 1469575893, 6804106085, 6843178806, 1807726627,
    900378485, 823700242, 6839042748, 1567041991, 6819325292, 6817521235, 6813439658],
  'K-Pop': [1657231962, 1824672652, 1398185834, 6838633282, 1868481905, 6770401926, 1868482088,
    1596532400, 6844829653, 6790246893, 6793277028, 6847406016, 6820428730, 1497419784],
  DJ: [6776518953, 6774838711, 6779047780, 6781456943, 6791222439, 1445141002, 1202263655,
    1196786344, 1670593167, 6810353249, 1527301006, 1776623957, 1053378170, 1839424856],
  'Musik Barat': [1850019038, 1739659144, 1440899467, 1866732797, 1762656732, 844604690, 6794168373,
    6795697687, 6838484084, 793046501, 6814997425, 1793663645, 6829976181, 6822497774],
};

async function get(url, params, headers) {
  const endpoint = `${url}?${new URLSearchParams(params)}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.json();
    await res.body?.cancel();
    const error = `${new URL(url).hostname}: HTTP ${res.status}`;
    if (res.status < 500 || attempt >= 2) throw new Error(error);
    console.error(`${error}, mencoba lagi.`);
    await wait(4000 * (attempt + 1));
  }
}

async function references() {
  const groups = new Map(Object.entries(sample).flatMap(([group, ids]) => ids.map(id => [id, group])));
  if (groups.size !== 100) throw new Error('Sampel harus berisi 100 ID lagu unik.');
  const songs = [];
  for (const country of ['id', 'us']) {
    if (country === 'us') await wait(3200);
    const ids = [...groups.keys()].filter(id => (groups.get(id) === 'Musik Barat' ? 'us' : 'id') === country);
    const { results } = await get('https://itunes.apple.com/lookup', { country, id: ids.join(',') });
    const tracks = new Map(results.map(t => [t.trackId, t]));
    for (const id of ids) {
      const t = tracks.get(id);
      if (!t?.trackName || !t.artistName || !(t.trackTimeMillis > 0)) throw new Error(`Acuan tidak lengkap: ${id}`);
      songs.push({ id, group: groups.get(id), title: t.trackName, artist: t.artistName, seconds: t.trackTimeMillis / 1000 });
    }
  }
  return songs;
}

const providers = {
  async audius(query) {
    const { data } = await get('https://api.audius.co/v1/tracks/search', { app_name: 'MusikKu', limit: 20, query });
    return data.map(t => ({
      title: t.title, artist: t.user?.name, seconds: t.duration, verified: t.user?.is_verified === true,
      stream: t.is_streamable === true && !t.is_stream_gated && t.access?.stream === true && t.is_available !== false,
      alternate: !!(t.cover_original_artist || t.remix_of?.tracks?.length),
    }));
  },
  async jamendo(query) {
    const { headers, results } = await get('https://api.jamendo.com/v3.0/tracks/', {
      client_id: process.env.JAMENDO_CLIENT_ID, search: query, limit: 20, type: 'single albumtrack', format: 'json',
    });
    if (headers.status !== 'success') throw new Error(`Jamendo menolak permintaan (kode ${headers.code}).`);
    return results.map(t => ({ title: t.name, artist: t.artist_name, seconds: t.duration, stream: !!t.audio }));
  },
  async openverse(query) {
    const { results } = await get('https://api.openverse.org/v1/audio/', {
      q: query, category: 'music', license: 'cc0,by', page_size: 20,
    }, { Authorization: `Bearer ${process.env.OPENVERSE_TOKEN}` });
    return results.map(t => ({ title: t.title, artist: t.creator, seconds: t.duration / 1000, stream: !!t.url }));
  },
};

// Pertahankan penanda versi dan huruf non-Latin. Nama artis di judul bukan bukti kepemilikan akun.
const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const mainArtist = artist => artist.split(/, | & | feat\.? | ft\.? /i)[0];

function assess(song, results) {
  const artist = norm(mainArtist(song.artist));
  const title = norm(song.title);
  const fullArtist = norm(song.artist);
  const hasArtist = t => norm(t.artist) === artist || norm(t.artist) === fullArtist;
  const matches = results.filter(t => {
    const name = norm(t.title).replace(/ (official )?(music video|audio|video|lyrics?)$/, '');
    if (t.alternate || !Number.isFinite(t.seconds) || Math.abs(t.seconds - song.seconds) > 5) return false;
    return (name === title && hasArtist(t)) || name === `${artist} ${title}` ||
      name === `${title} ${artist}` || name === `${fullArtist} ${title}` || name === `${title} ${fullArtist}`;
  });
  const streams = matches.filter(t => t.stream);
  const credited = streams.filter(hasArtist);
  return {
    results: results.length, matches: matches.length, streams: streams.length, sameArtist: credited.length,
    verifiedArtist: credited.filter(t => t.verified).length,
  };
}

async function run(source, start = 1) {
  if (!Object.hasOwn(providers, source)) throw new Error('Pilih sumber: audius, jamendo, atau openverse.');
  if (!Number.isInteger(start) || start < 1 || start > 100) throw new Error('Nomor awal harus 1 sampai 100.');
  if (source === 'jamendo' && !process.env.JAMENDO_CLIENT_ID) throw new Error('JAMENDO_CLIENT_ID belum diatur.');
  if (source === 'openverse' && !process.env.OPENVERSE_TOKEN) throw new Error('OPENVERSE_TOKEN belum diatur.');
  const songs = await references();
  for (const [i, song] of songs.slice(start - 1).entries()) {
    if (i) await wait(1000);
    const query = `${mainArtist(song.artist)} ${song.title}`;
    const results = await providers[source](query).catch(err => {
      throw new Error(`Lagu ${i + start} (${song.id}): ${err.message}`, { cause: err });
    });
    const counts = assess(song, results);
    if (source !== 'audius') counts.verifiedArtist = null;
    console.log(JSON.stringify({ source, ...song, ...counts }));
  }
}

if (require.main === module) {
  run(process.argv[2], process.argv[3] === undefined ? 1 : Number(process.argv[3])).catch(err => {
    console.error(`Uji belum selesai: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { assess };
