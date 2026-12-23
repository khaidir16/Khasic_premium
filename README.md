# MusikKu 🎵

Pemutar musik gratis bergaya Spotify (HTML/CSS/JS murni, tanpa build).
Cukup **ketik judul** → saran & hasil langsung muncul → klik → diputar.

## Cara kerja

| Bagian | Sumber | Butuh key? |
|---|---|---|
| Saran, hasil pencarian, artis, Top lagu Indonesia | Katalog **iTunes Search API** | Tidak |
| Pemutaran lagu **penuh** | **YouTube IFrame Player resmi**; video dicocokkan otomatis via YouTube Data API v3 | Ya (gratis) |
| Tanpa key YouTube | Preview resmi 30 detik dari iTunes | Tidak |
| Musik gratis lagu penuh | **Audius** | Tidak |
| Musik Creative Commons | **Jamendo** | Ya (gratis, opsional) |
| Tempel link YouTube | oEmbed + player resmi | Tidak |

## Fitur
- Pencarian langsung saat mengetik + dropdown saran (artis & lagu), navigasi keyboard (↑ ↓ Enter Esc, `/` untuk fokus)
- Hasil teratas (lagu/artis), daftar lagu, artis, Audius, Jamendo; tab filter seperti Spotify
- Halaman artis (Putar / Acak), riwayat pencarian
- Beranda: Terakhir diputar, Mungkin kamu suka, Top lagu Indonesia, Trending Audius
- Antrian, favorit, acak, ulangi (semua/satu), seek, volume, kontrol media lockscreen
- Antrian habis → otomatis lanjut lagu serupa (bisa dimatikan di Pengaturan)
- Hemat kuota: hasil pencocokan lagu→video YouTube disimpan, lagu yang sama tidak memakai kuota lagi
- Video diblokir pemiliknya → coba video lain → jatuh ke preview 30 detik
- Batas waktu jaringan & pesan jelas saat offline; responsif untuk HP

## Menjalankan
YouTube embed **tidak berjalan dari `file://`**, jadi jalankan lewat server lokal:

```bash
cd musikku
python3 -m http.server 8000
```

Buka <http://localhost:8000>, lalu isi key di menu **⚙ Pengaturan**.

## Mendapatkan API key
1. **YouTube Data API v3**: [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   → aktifkan API → *Credentials* → *Create API key*. Batasi key dengan *HTTP referrer* ke domain website kamu.
   Kuota gratis 10.000 unit/hari; mencocokkan 1 lagu baru = 100 unit (±100 lagu baru/hari).
2. **Jamendo** (opsional): daftar di [devportal.jamendo.com](https://devportal.jamendo.com/) → buat aplikasi → salin *Client ID*.

## Aturan penting (agar tidak melanggar ToS / hak cipta)
- Jangan mengunduh/rip audio YouTube; selalu putar lewat player resmi.
- Player YouTube harus tetap terlihat (min. 200×200 px), tidak boleh disembunyikan untuk "audio saja"
  atau diputar di latar belakang.
- iTunes Search API dibatasi ±20 permintaan/menit; aplikasi sudah memakai debounce & cache.

## Struktur
```
index.html      tata letak halaman
css/style.css   tampilan (tema gelap, responsif)
js/app.js       katalog & sumber musik, pencarian + saran, antrian, mesin pemutar (audio HTML5 + YouTube IFrame)
```
