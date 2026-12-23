# MusikKu 🎵

Website pemutar musik gratis (HTML/CSS/JS murni, tanpa build) dengan tiga sumber:

| Sumber | Cara kerja | Butuh key? |
|---|---|---|
| **YouTube** | Diputar lewat **YouTube IFrame Player resmi** (bukan diunduh). Pencarian via YouTube Data API v3. | Ya, untuk pencarian. **Tempel link YouTube** tetap jalan tanpa key. |
| **Audius** | Stream audio langsung (musik yang diunggah kreator untuk di-stream bebas). | Tidak |
| **Jamendo** | Stream musik berlisensi Creative Commons. | Ya (Client ID gratis) |

## Fitur
- Pencarian gabungan atau per sumber, plus daftar populer di halaman awal
- Tempel link YouTube (`youtube.com/watch?v=…`, `youtu.be/…`, `shorts/…`) untuk langsung diputar
- Antrian, favorit, acak (shuffle), ulangi semua/satu lagu, seek, volume
- Antrian, favorit, dan pengaturan tersimpan di browser (localStorage)
- Kontrol media dari lockscreen/keyboard (Media Session API), Spasi = putar/jeda
- Responsif untuk HP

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
   Kuota gratis 10.000 unit/hari (1 pencarian = 100 unit, halaman populer = 1 unit).
2. **Jamendo**: daftar di [devportal.jamendo.com](https://devportal.jamendo.com/) → buat aplikasi → salin *Client ID*.

## Aturan penting (agar tidak melanggar ToS / hak cipta)
- Jangan mengunduh/rip audio YouTube; selalu putar lewat player resmi.
- Player YouTube harus tetap terlihat (min. 200×200 px), tidak boleh disembunyikan untuk "audio saja"
  atau diputar di latar belakang.
- Lagu dari Audius/Jamendo tetap milik kreatornya; cantumkan nama artis (sudah ditampilkan).

## Struktur
```
index.html      tata letak halaman
css/style.css   tampilan (tema gelap, responsif)
js/app.js       sumber musik, antrian, dan mesin pemutar (audio HTML5 + YouTube IFrame)
```
