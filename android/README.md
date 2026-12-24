# MusikKu untuk Android (Trusted Web Activity)

Aplikasi Android ini membuka `https://khasic-8137b.web.app` di Chrome **layar penuh tanpa bilah alamat**
(Trusted Web Activity). Semua fitur web ikut: login Google, YouTube (termasuk YouTube Premium bila login),
notifikasi push, Dengar Bareng. Pembaruan fitur cukup deploy web; APK tidak perlu di-update.

- Package name: `app.musikku.twa`
- Ikon adaptif, splash screen, warna status bar `#121212`
- Verifikasi domain: `/.well-known/assetlinks.json` (SHA-256 sertifikat penandatangan)

## Build

```bash
export JAVA_HOME=/path/ke/jdk17 ANDROID_HOME=/path/ke/android-sdk
export MUSIKKU_KEYSTORE=/path/ke/musikku-release.jks
export MUSIKKU_KEYSTORE_PASSWORD='…'
./gradlew assembleRelease bundleRelease
# APK: app/build/outputs/apk/release/app-release.apk  (pasang langsung di HP)
# AAB: app/build/outputs/bundle/release/app-release.aab (unggah ke Google Play)
```

Naikkan `versionCode` & `versionName` di `app/build.gradle` setiap mengunggah versi baru ke Play Store.

## ⚠️ Keystore
`musikku-release.jks` + kata sandinya **tidak** ada di repo. Simpan cadangannya di tempat aman (mis. Google Drive pribadi).
Tanpa keystore yang sama, aplikasi tidak bisa diperbarui (kecuali memakai Play App Signing, lihat di bawah).

## Unggah ke Google Play
1. Daftar [Google Play Console](https://play.google.com/console) (biaya sekali US$25).
2. **Create app** → nama MusikKu, bahasa Indonesia, *App*, *Free*.
3. **Release → Testing → Internal testing** (atau Production) → **Create new release** → unggah `MusikKu-1.0.0.aab`.
   Aktifkan **Play App Signing** (disarankan).
4. Setelah Play App Signing aktif, buka **Setup → App signing**, salin **SHA-256 "App signing key certificate"**,
   lalu tambahkan ke `sha256_cert_fingerprints` di `.well-known/assetlinks.json` dan deploy ulang website.
   (Tanpa langkah ini, versi dari Play Store akan menampilkan bilah alamat.)
5. Lengkapi **Store listing** (ikon 512px: `icons/icon-512.png`, deskripsi, screenshot HP), **Data safety**,
   **Content rating**, dan **Target audience**, lalu kirim untuk ditinjau.

Catatan kebijakan: MusikKu memutar YouTube lewat player resmi yang selalu terlihat dan tidak memblokir iklan,
sesuai ketentuan YouTube API — penting agar lolos peninjauan.
