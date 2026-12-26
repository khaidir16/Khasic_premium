# MusikKu 🎵

Pemutar musik gratis bergaya **Spotify** (HTML/CSS/JS murni, tanpa build).
Ketik judul → saran & hasil langsung muncul → klik → diputar.

## Fitur

**Cari & jelajahi**
- Pencarian langsung saat mengetik + dropdown saran (artis & lagu), navigasi keyboard (↑ ↓ Enter Esc, `/`)
- Hasil teratas, Lagu, Artis, Album, Audius, Jamendo, YouTube (tab filter), riwayat pencarian
- Jelajahi: ubin Chart (Indonesia, AS, Inggris, Jepang) & 16 genre (Indo Pop, K-Pop, Rock, …)

**Beranda**
- Akses cepat (Lagu yang Disukai + yang terakhir diputar), **Daily Mix** (dibuat dari artis favoritmu, berganti tiap hari)
- Artis favoritmu, Terakhir diputar, Mungkin kamu suka, Top lagu Indonesia, Album populer, Chart, Trending Audius

**Koleksi Kamu**
- **Playlist sendiri**: buat, edit nama & deskripsi, hapus, tambah/hapus lagu, **geser untuk ubah urutan** (mouse & sentuh),
  cari lagu langsung di halaman playlist, rekomendasi lagu
- **Lagu yang Disukai**, **ikuti artis**, **simpan album**; daftar koleksi di sidebar & tab Koleksi (filter Playlist/Artis/Album)

**Halaman**
- **Artis**: lagu populer (5/10), diskografi (Semua / Album / Single & EP), Ikuti, radio artis
- **Album**: daftar lagu per nomor, durasi total, tanggal rilis, simpan, "Lainnya dari artis"
- **Genre**, **Chart**, **Daily Mix**, **Statistik ala Wrapped** (menit mendengarkan, artis & lagu teratas, 4 minggu/6 bulan/semua)
- Header dengan **warna dinamis** mengikuti sampul; semua nama artis/album bisa diklik

**Pemutar**
- **Menu ⋯ / klik kanan** per lagu: tambah ke playlist, simpan, putar berikutnya, tambah ke antrian, radio lagu, buka artis/album, bagikan
- **Antrian ala Spotify**: "Berikutnya di antrian" (manual, diputar lebih dulu) dan "Berikutnya dari: …", ubah urutan, hapus, kosongkan
- **Layar Sedang Diputar** layar penuh (warna dinamis, lirik), dibuka dari mini-player
- **Ukuran video YouTube**: *Kecil* (bawaan, 200×200) atau *Besar* (16:9) untuk video mengambang; di layar Sedang Diputar
  video selalu memenuhi tempat sampul;
  ganti lewat tombol di atas video atau di Pengaturan
- **Lirik berjalan** (tersinkron, baris aktif menyala, klik baris = lompat) dari LRCLIB
- Acak, ulangi semua/satu, seek, volume/bisukan, **timer tidur**, **bagikan**, putar otomatis lagu serupa
- **Layar tetap menyala** saat MusikKu terlihat dan musik diputar di perangkat ini. Opsi *Pengaturan →
  Biarkan layar menyala saat musik diputar* aktif secara default. Saat kamu menjeda musik, berpindah tab,
  atau memindahkan pemutaran ke perangkat lain, waktu mati layar kembali mengikuti pengaturan perangkat.
  Kamu tetap bisa mengunci layar sendiri. Peramban yang tidak mendukung Screen Wake Lock atau perangkat
  dalam mode hemat daya mungkin tidak bisa menjaga layar tetap menyala.
- **Pemutaran di latar belakang** aktif secara default untuk Radio, Audius, Jamendo, dan cuplikan lagu.
  Putar audio sebelum berpindah aplikasi atau mengunci layar. Biarkan tab atau aplikasi tetap terbuka.
  Dukungan pemutaran dan kontrol layar kunci bergantung pada perangkat dan peramban. Untuk menjeda audio saat
  meninggalkan aplikasi, nonaktifkan *Pengaturan → Putar audio di latar belakang* di perangkat itu.
- **Spotify**: pilih *Sedang Diputar → Putar di latar belakang* atau *⋯ → Cari di Spotify* pada lagu.
  Jika audio sudah bisa diputar di latar belakang, tombolnya bertuliskan *Dengarkan di Spotify*.
  MusikKu menjeda pemutar lokal dan membuka pencarian judul dan artis di aplikasi Spotify atau pemutar webnya.
  Pilih lagu dan tekan *Putar* di Spotify sebelum mengunci layar. Mengunci layar tidak otomatis membuka
  Spotify. Posisi dan antrean MusikKu tidak ikut pindah.
  Agar lain kali langsung membuka lagu yang sama, salin tautan lagu dari menu *Bagikan* di Spotify, lalu pilih
  *Tautkan lagu* di MusikKu. Perangkat hanya menyimpan ID lagu Spotify. Pilih *Ubah tautan* untuk mengganti
  atau menghapusnya. Fitur ini tidak berlaku untuk siaran radio.
- **YouTube** dijeda saat MusikKu tidak terlihat. Jika antrean mencapai video YouTube, kembali ke MusikKu dan
  tekan *Putar*. Pilihan *Sedang Diputar → Buka di YouTube Music* membuka video di layanan resmi.
  Pemutaran di latar belakang di sana mengikuti ketentuan akun YouTube Music.
- Tombol **Kembali/Maju** (router berbasis URL; tombol back Android ikut berfungsi)

**HP**: navigasi bawah (Beranda/Cari/Koleksi), mini-player, menu sebagai *bottom sheet*.

**Aplikasi (PWA)**: bisa di-install di Android (Chrome → *Install aplikasi*) dan iPhone/iPad
(Safari → Bagikan → *Tambahkan ke Layar Utama*); ikon di layar utama, layar penuh, tetap terbuka saat offline.

**Akun & sinkronisasi (Firebase, opsional)**: masuk dengan Google → playlist, Lagu yang Disukai, artis diikuti &
album tersimpan tersinkron real-time di semua perangkat. **Cache bersama**: lagu yang sudah dicocokkan ke YouTube oleh
satu pengguna tidak memakai kuota lagi untuk pengguna lain. Hanya pengguna yang login yang bisa menambah entri cache, dan
setiap entri hanya bisa diubah oleh pembuatnya (`by` = uid) atau admin; entri dari pra-cache hanya bisa diubah admin.

**Panel Admin** (`#/admin`, untuk superadmin & admin): nama aplikasi & warna aksen, API key global,
mode maintenance, pengumuman di Beranda, susunan bagian Beranda/chart/genre, **Playlist Pilihan Editor**,
perbaikan video YouTube sebuah lagu (dikunci untuk semua pengguna), statistik (pengguna, lagu diputar, kuota
YouTube, lagu terpopuler), dan kelola admin. Superadmin dikunci di `firestore.rules`.

**Aplikasi Android (Trusted Web Activity)**: proyek di `android/` (lihat `android/README.md`), APK siap pasang di
[MusikKu.apk](https://github.com/khaidir16/Khasic_premium/raw/release-apk/MusikKu.apk) (branch `release-apk`), AAB siap unggah ke Google Play.

**Fitur tambahan**: cari lewat lirik & suara, Rilis Baru, Radio FM (LIVE), Mode Karaoke, Wrapped versi cerita (gambar 1080×1920),
profil & ikuti teman, Aktivitas teman, bagikan playlist & playlist kolaborasi, Dengar Bareng (Jam),
notifikasi push dari Panel Admin, pengumuman bergambar & terjadwal.

**Personal & sosial**: tema Gelap/Terang/Ikuti HP + warna aksen pribadi (Pengaturan → Tampilan); impor playlist dari link
YouTube/YouTube Music atau daftar judul (mis. disalin dari Spotify); kartu lagu untuk Story IG/WA (sampul + lirik pilihan);
15 lencana Pencapaian bertingkat (`#/badges`); **Untuk Kamu** (`#/foryou`, 30 lagu & artis baru, diperbarui setiap Senin);
**Radar Rilis** (`#/releases`); **Blend** (`#/blend/<uid>`, playlist gabungan selera kamu & teman, dengan % kecocokan).
Selera untuk Blend dibagikan ke profil hanya bila "Aktivitas teman" aktif.

**Kontrol dari perangkat (ala Spotify Connect)**: tombol Perangkat (bilah pemutar & layar Sedang Diputar) menampilkan HP/
tablet/laptop lain yang membuka MusikKu dengan akun yang sama. Pilih perangkat untuk mengendalikannya (putar/jeda, berikutnya,
geser, volume, pilih lagu, antrian) atau memindahkan lagu yang sedang diputar beserta posisinya; pilih "Perangkat ini" untuk
mengambilnya kembali. Data di `users/{uid}/devices/{id}` (status diperbarui saat lagu/status berubah + tiap 3 menit).

**Server pencarian cadangan** (`server/`): pencarian YouTube memakai kuota API lebih dulu. Saat kuota habis atau API
gagal, aplikasi mencari lewat server ini (membaca halaman hasil pencarian YouTube, jadi tidak memakai kuota; catatan: cara
ini tidak sesuai ketentuan YouTube). Setelah kuota habis, server dipakai langsung selama 1 jam, lalu API dicoba lagi. Bila
server juga mati, aplikasi menampilkan pesan kuota habis dan tidak mencoba server lagi selama 5 menit.
`server/start.sh` menyalakan server + terowongan publik Cloudflare (gratis, alamat `*.trycloudflare.com` berubah setiap
dinyalakan) dan menyimpan alamatnya ke `config/app.searchServer` memakai login Firebase CLI. Server hanya melayani situs
MusikKu (cek Origin), membatasi 30 permintaan/menit per IP, dan menyimpan hasil 24 jam di memori.

```
NODE=~/.local/node/bin/node CLOUDFLARED=~/.local/bin/cloudflared server/start.sh >> ~/.musikku-search.log 2>&1
```

**Pra-cache** (`server/precache.js`): mencocokkan lagu populer ke video YouTube lewat pencarian server, lalu menyimpannya ke
cache bersama `yt/catalog:{id}`, sehingga lagu-lagu itu diputar penuh tanpa kuota. Sumbernya chart iTunes Indonesia
(umum + ±30 genre), Amerika, Inggris, dan Jepang, ditambah 10 lagu teratas artis-artisnya (±4.200 lagu). Penilaian video
sama dengan aplikasi; video yang meragukan dilewati (dicoba lagi setelah 30 hari) dan cache yang sudah ada tidak ditimpa.
Satu pencarian setiap 2,5–4 detik, maksimal 2.500 lagu per putaran; putaran berhenti bila YouTube mulai menolak.

```
node server/precache.js --daily >> ~/.musikku-precache.log 2>&1   # ulangi setiap 24 jam
node server/precache.js --max 100                                  # sekali jalan, 100 lagu
```

**Bahasa Indonesia/English** (Pengaturan → Bahasa / Language, aplikasi dimuat ulang): teks di kode tetap berbahasa
Indonesia. Saat English dipilih, `js/i18n.js` menerjemahkan teks yang tampil lewat kamus `js/i18n-en.js` (cocok persis,
atau pola dengan `{}` untuk bagian yang berubah). Judul lagu, nama artis, dan lirik tidak diterjemahkan. Tanggal dan angka
mengikuti format bahasa yang dipilih. **Teks baru di kode harus ditambahkan ke `js/i18n-en.js`**, kalau tidak teks itu tetap
berbahasa Indonesia di mode English.

**Rekomendasi setema** (`js/suggest.js`; dipakai putar otomatis, Radio lagu, Radio artis, Acak Pintar, dan "Lagu yang
disarankan"): lagu berikutnya harus mirip dengan lagu sebelumnya, populer atau tidak. Kandidat artis = artis yang sama +
artis serupa dari Deezer (daftar artis serupa + radio artis, lewat JSONP tanpa key; disimpan 14 hari). Setiap lagu dinilai
dari kecocokan genre per lagu (persis > satu keluarga > berdekatan; genre jauh dibuang), kedekatan artis, dan profil genre
artisnya; popularitas tidak dihitung. Genre sasaran = genre lagu + genre dominan artisnya. Bila artis punya porsi besar di
genre khusus (mis. Dangdut, Reggae, Metal, K-Pop), artis dari chart genre itu ikut jadi kandidat. Variasi: maks. 2 lagu per
artis serupa dan artis yang sama tidak berurutan. Chart hanya cadangan, dan hanya chart genre yang sama. Putar otomatis
menyiapkan 6 lagu berikutnya saat lagu terakhir di antrian mulai diputar, jadi tidak ada jeda.

**Lagu yang disarankan** (di bawah playlist milik sendiri): memakai rekomendasi setema dengan acuan artis-artis di
playlist (lagu dari YouTube dicocokkan ke artis katalog lewat namanya). Tombol "Tambah" sekali ketuk, "↻ Muat ulang" untuk
saran lain.

**Acak Pintar**: tombol acak berganti Acak → Acak Pintar (✦) → mati. Acak Pintar menyisipkan kira-kira satu lagu serupa
setiap tiga lagu; lagu sisipan ditandai "✨ Saran" di Antrian dan "✨ Acak Pintar" di layar Sedang Diputar, dan dibuang lagi
saat mode dimatikan.

**Transisi antarlagu** (Pengaturan: Mati/3/6/10 detik): volume memudar di akhir lagu dan lagu berikutnya mulai pelan saat
berganti otomatis. Hanya ada satu player YouTube, jadi dua lagu tidak berbunyi bersamaan. Di iPhone/iPad tidak terdengar
karena iOS tidak mengizinkan aplikasi web mengatur volume.

**Lagu dobel**: menambah lagu yang sudah ada (kunci sama, atau judul + artis utama sama walau versinya beda) memunculkan
pilihan "Tambahkan saja" / "Jangan tambahkan" (untuk banyak lagu: "Tambahkan yang baru saja"). Menu ⋯ playlist punya
"Hapus lagu dobel" yang menyimpan kemunculan pertama.

**Bagikan lirik**: tombol "↗ Bagikan lirik" di halaman Lirik dan panel lirik Sedang Diputar. Ketuk hingga 4 baris, lalu
Bagikan; kartu Story terbuka dengan baris itu sudah terpilih.

**Masuk dengan kode QR**: di halaman Akun versi komputer, tombol "Masuk dengan kode QR dari HP" menampilkan kode QR
(berlaku 3 menit) beserta angka pencocokan 2 digit. Pindai dengan kamera HP, pilih angka yang sama dari tiga pilihan, lalu
pilih akun Google di HP; komputer masuk tanpa mengetik kata sandi dan HP tidak ikut masuk. Angka pencocokan diturunkan dari
kunci QR, sehingga orang yang mengirim tautan QR miliknya ke orang lain tidak bisa membuat korban menyetujuinya tanpa melihat
layar komputer. Angka yang salah langsung membatalkan permintaan. Kunci AES-256 hanya ada di QR (bagian `#` alamat),
sehingga `qrlogin/{id}` di Firestore hanya
berisi token terenkripsi. Dokumen dihapus saat login berhasil, kode kedaluwarsa, dialog ditutup, atau tab ditutup, dan
aturan Firestore menolak perubahan setelah `expireAt`.

**Beranda ala Spotify**: chip filter (Semua/Musik/Radio/Rilis baru), akses cepat 8 kotak campuran (Disukai, konteks terakhir,
Untuk Kamu, radio artis, Daily Mix), *Pilihan minggu ini* dengan sampul editorial, *Lanjutkan mendengarkan*, **Radio artis**
(`#/artistradio/<id>`: lagu artis + kolaborator + genre yang sama, diperbarui harian), **Rilis Baru Indonesia** (`#/newreleases`).

**Beranda kaya rekomendasi & riwayat**: Sering kamu putar, Lagi dari <artis favorit> (3 baris), Lagu baru untukmu,
Kolaborasi artis favoritmu, Kenangan (lagu lama yang sering diputar), Populer di genre favoritmu, Indo Pop, K-Pop, Hits dunia.
Seksi yang butuh internet dimuat saat hampir terlihat (`asyncSection({ lazy: true })`). **Riwayat putar** (`#/history`): semua
lagu, video YouTube, dan radio yang mulai diputar (maks. 500; tersinkron antar perangkat lewat akun, `users/{uid}/lib/history`), per hari, dengan jam & lama didengar, cari, filter,
hapus satu/semua.

## Sumber data

| Bagian | Sumber | Butuh key? |
|---|---|---|
| Katalog lagu, artis, album, chart, genre | iTunes Search API & RSS | Tidak |
| Pemutaran lagu **penuh** | **YouTube IFrame Player resmi** (video dicocokkan via YouTube Data API v3) | Ya (gratis) |
| Tanpa key YouTube | Preview resmi 30 detik dari iTunes | Tidak |
| Lirik tersinkron | LRCLIB | Tidak |
| Musik gratis lagu penuh | Audius | Tidak |
| Musik Creative Commons | Jamendo | Ya (gratis, opsional) |

Semua data pengguna (playlist, suka, statistik, pengaturan) disimpan di perangkat (localStorage).

### Uji kelayakan sumber audio

Jalankan `node server/check-audio.js audius` dengan Node.js 22 untuk menguji 100 rekaman acuan tanpa mengubah
pemutar atau menulis ke Firestore. Untuk menguji `jamendo` atau `openverse`, ganti nama sumber dan sediakan
`JAMENDO_CLIENT_ID` atau `OPENVERSE_TOKEN` melalui lingkungan proses. Jangan simpan kredensial di repositori.
Jika proses terhenti pada lagu ke-28, lanjutkan dengan `node server/check-audio.js audius 28`.

Sampel tetap mencakup pop Indonesia, dangdut, musik Timur, reggae, K-Pop, DJ, dan musik Barat.
Setiap baris JSON mewakili satu ID iTunes. Skrip memeriksa maksimal 20 hasil untuk nama artis utama dan judul.
`matches` menghitung kandidat dengan nama artis di kredit atau judul, versi yang sesuai, dan selisih durasi
maksimal lima detik. `streams` menghitung kandidat dengan penanda akses streaming di Audius atau URL audio
di sumber lain. `sameArtist` dan `verifiedArtist` menyaring lagi berdasarkan nama akun dan status verifikasi.
Nilai `null` berarti sumber tidak menyediakan status tersebut.

Hitung satu lagu sekali meskipun ada banyak unggahan. Periksa identitas rekaman, hak pemutaran, dan pemutaran
sampai selesai secara terpisah sebelum menghitungnya untuk target 80 dari 100 lagu. Uji pencocokan dengan
`node --test server/check-audio.test.js`.

Pada 26 Desember 2026, Audius mengembalikan hasil untuk 35 dari 100 lagu. Sebanyak 13 lagu memiliki
kandidat yang cocok dan 11 di antaranya memiliki penanda akses streaming. Identitas pengunggah belum
cukup untuk memastikan versi resmi. Jamendo dan Openverse belum bisa diuji. Pemutar utama tetap memakai
urutan sumber sebelumnya.

## Menjalankan
YouTube embed **tidak berjalan dari `file://`**, jadi jalankan lewat server lokal:

```bash
cd musikku
python3 -m http.server 8000
```

Buka <http://localhost:8000>, lalu isi key di **⚙ Pengaturan**.

Atau salin `js/config.example.js` menjadi `js/config.local.js` dan isi key di sana: key itu dipakai otomatis
sebagai default. File `config.local.js` tidak ikut di-commit (lihat `.gitignore`), tetapi ikut di-deploy ke Firebase
Hosting dan bisa dibaca siapa pun, jadi key itu wajib dibatasi di Google Cloud: *Websites* hanya domain MusikKu dan
*API restrictions* hanya YouTube Data API v3.

## Firebase (hosting + akun + cache bersama)
1. Buat project di [console.firebase.google.com](https://console.firebase.google.com) (paket gratis Spark).
2. **Firestore Database** → *Create database* (lokasi `asia-southeast2`, *production mode*).
3. **Authentication** → *Get started* → aktifkan **Google**.
4. **Project settings → Your apps → Web (`</>`)** → salin `firebaseConfig` ke `js/firebase-config.js`
   (`window.FIREBASE_CONFIG = { ... }`). Konfigurasi ini memang publik; keamanan dijaga `firestore.rules`.
5. Deploy:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use --add            # pilih project
   firebase deploy               # hosting + firestore.rules
   ```
   Aplikasi tersedia di `https://<project-id>.web.app` (produksi saat ini: https://khasic-8137b.web.app). Tambahkan domain itu ke pembatasan *Websites* API key YouTube.

Tanpa `firebase-config.js` (null), MusikKu tetap berjalan penuh secara lokal tanpa akun.

Pengujian lokal dengan Firebase Emulator: isi `emulator: '127.0.0.1'` di konfigurasi lalu jalankan
`firebase emulators:start --only auth,firestore --project demo-musikku`.

## Mendapatkan API key
1. **YouTube Data API v3**: [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   → aktifkan API → *Credentials* → *Create API key*. Batasi key dengan *HTTP referrer* ke domain kamu.
   Kuota gratis 10.000 unit/hari; mencocokkan 1 lagu baru ≈ 101 unit (±99 lagu baru/hari, lagu yang sama tidak memakai kuota lagi).
   Video dipilih otomatis: utamakan channel resmi/"- Topic" dan durasi yang sama dengan lagu asli (lirik pas, tanpa intro video klip).
2. **Jamendo** (opsional): [devportal.jamendo.com](https://devportal.jamendo.com/) → buat aplikasi → salin *Client ID*.

## Aturan penting (ToS / hak cipta)
- Jangan mengunduh/rip audio YouTube; selalu putar lewat player resmi.
- Player YouTube harus tetap terlihat (min. 200×200 px), tidak boleh disembunyikan, ditutupi, diputar di latar belakang,
  atau dibuat "audio saja"; tautan/logo YouTube di dalam player (mis. "Watch on YouTube") tidak boleh dihapus.
- Kecepatan muat: sampul Apple selalu diminta sebagai JPG seukuran tampilan (`artUrl()`), player YouTube dimuat saat
  dibutuhkan, dan Firebase/service worker dimulai setelah halaman selesai dimuat (Safari iPhone menunggu ini saat
  "Tambahkan ke Layar Utama").
- iTunes Search API dibatasi ±20 permintaan/menit; aplikasi memakai debounce & cache.

## Struktur
```
index.html         tata letak (sidebar, topbar, bar pemutar, navigasi bawah, layar Sedang Diputar, dialog)
css/style.css      tampilan (tema gelap & terang ala Spotify, responsif)
manifest.webmanifest, sw.js, icons/   PWA (install di HP, offline)
firebase.json, firestore.rules        Firebase Hosting & aturan keamanan database
js/firebase-config.js                 konfigurasi Firebase (null = tanpa akun)
js/cloud.js        login Google, sinkronisasi koleksi, cache bersama lagu→YouTube, statistik
js/admin.js        Panel Admin, pengaturan global, pengumuman, maintenance, Pilihan Editor, perbaikan lagu
js/core.js         utilitas, penyimpanan, state, warna dinamis
js/i18n.js         bahasa tampilan Indonesia/English (penerjemah tampilan + tr())
js/i18n-en.js      kamus Indonesia -> English
server/            server pencarian cadangan + skrip terowongan (tidak ikut di-deploy ke hosting)
js/sources.js      katalog/chart/genre/album/artis (iTunes), Audius, Jamendo, YouTube, lirik (LRCLIB)
js/library.js      Lagu yang Disukai, playlist (termasuk deteksi lagu dobel), artis diikuti, album tersimpan, statistik
js/suggest.js      saran lagu dari isi playlist/antrian (Lagu yang disarankan & Acak Pintar)
js/ui.js           komponen: daftar lagu, kartu, header, menu ⋯, geser-urutkan, bagikan
js/player.js       mesin pemutar (audio + YouTube), antrian, radio, timer tidur
js/nowplaying.js   layar Sedang Diputar & lirik tersinkron
js/pages.js        router & semua halaman
js/main.js         pencarian + saran, bar pemutar, pengaturan, tema, inisialisasi
js/import.js       impor playlist (link YouTube / daftar judul)
js/sharecard.js    kartu lagu 1080×1920 untuk Story
js/badges.js       lencana Pencapaian
js/foryou.js       Untuk Kamu (mix mingguan) & Radar Rilis
js/blend.js        Blend (selera kamu + teman)
js/history.js      Riwayat putar
js/homefeed.js     rekomendasi tambahan di Beranda
js/connect.js      kontrol dari perangkat lain (ala Spotify Connect)
js/qrlogin.js      masuk dengan kode QR (komputer menampilkan, HP menyetujui)
js/vendor/qrcode.js  pembuat kode QR (qrcode-generator, MIT, Kazuhiko Arase)
js/homex.js        chip Beranda, sampul editorial & radio artis, Lanjutkan mendengarkan, Rilis Baru Indonesia
```
