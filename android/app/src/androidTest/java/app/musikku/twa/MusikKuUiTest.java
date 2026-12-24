package app.musikku.twa;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.BySelector;
import androidx.test.uiautomator.StaleObjectException;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import org.junit.Before;
import org.junit.FixMethodOrder;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.MethodSorters;

import java.util.regex.Pattern;

/**
 * Tes ujung-ke-ujung di HP Android sungguhan (mis. Firebase Test Lab): membuka aplikasi (TWA), mencari & memutar
 * lagu, mengganti ukuran video, layar Sedang Diputar + tombol Back, jeda/putar, keluar & kembali.
 * Tangkapan layar disimpan di /sdcard/musikku, hasil dicatat di logcat dengan tag "MusikKuTest".
 */
@RunWith(AndroidJUnit4.class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
public class MusikKuUiTest {
    private static final String TAG = "MusikKuTest";
    private static final String PKG = "app.musikku.twa";
    private static final String HOST = "https://khasic-8137b.web.app/";
    private static final String SONG = "Hati-Hati di Jalan";
    private static final String QUERY = "Tulus " + SONG;
    private static final long WAIT = 45_000;
    // Dialog bawaan sistem/browser saat pertama kali dibuka (bahasa Inggris & Indonesia)
    private static final Pattern POPUP = Pattern.compile(
            "(?i)(accept & continue|accept and continue|terima & lanjutkan|terima dan lanjutkan|use without an account"
                    + "|lanjutkan tanpa akun|gunakan tanpa akun|no thanks|no, thanks|tidak, terima kasih|not now|lain kali"
                    + "|got it|mengerti|oke, mengerti|don.t allow|jangan izinkan)");
    private static final Pattern MINI_SUB = Pattern.compile("(?s).*(Diputar via YouTube|Preview 30 detik).*");

    // Diisi t2, dipakai tes berikutnya: apakah YouTube benar-benar memutar di jaringan perangkat ini
    private static boolean ytPlaying = false;

    private UiDevice d;
    private Context ctx;

    @Before
    public void setUp() {
        d = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        ctx = InstrumentationRegistry.getInstrumentation().getTargetContext();
        sh("mkdir -p /sdcard/musikku");
    }

    /* ---------- Utilitas ---------- */

    private String sh(String cmd) {
        try {
            return d.executeShellCommand(cmd);
        } catch (java.io.IOException e) {
            Log.w(TAG, cmd, e);
            return "";
        }
    }

    private void shot(String name) {
        sh("screencap -p /sdcard/musikku/" + name + ".png");
    }

    private static void log(String key, Object value) {
        Log.i(TAG, "RESULT " + key + "=" + value);
    }

    private static BySelector contains(String s) {
        return By.text(Pattern.compile("(?s).*" + Pattern.quote(s) + ".*"));
    }

    private UiObject2 find(String s) {
        UiObject2 o = d.findObject(By.text(s));
        if (o == null) o = d.findObject(By.desc(s));
        if (o == null) o = d.findObject(contains(s));
        return o;
    }

    private UiObject2 waitFor(String s, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            UiObject2 o = find(s);
            if (o != null) return o;
            SystemClock.sleep(400);
        } while (SystemClock.uptimeMillis() < end);
        return null;
    }

    private UiObject2 waitFor(BySelector sel, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            UiObject2 o = d.findObject(sel);
            if (o != null) return o;
            SystemClock.sleep(400);
        } while (SystemClock.uptimeMillis() < end);
        return null;
    }

    private boolean waitGone(String s, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            if (find(s) == null) return true;
            SystemClock.sleep(400);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    // Halaman web bisa merender ulang elemen: cari ulang lalu ketuk, ulangi bila elemen sempat basi
    private boolean tap(BySelector sel, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            try {
                UiObject2 o = d.findObject(sel);
                if (o != null) {
                    o.click();
                    return true;
                }
            } catch (StaleObjectException ignored) {
                // dicoba lagi
            }
            SystemClock.sleep(400);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    private boolean tapName(String name, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            if (tap(By.desc(name), 0) || tap(By.text(name), 0) || tap(contains(name), 0)) return true;
            SystemClock.sleep(400);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    // Teks elemen (null bila tidak ada); aman bila elemen dirender ulang saat dibaca
    private String textOf(BySelector sel) {
        for (int i = 0; i < 3; i++) {
            try {
                UiObject2 o = d.findObject(sel);
                return o == null ? null : o.getText();
            } catch (StaleObjectException ignored) {
                SystemClock.sleep(200);
            }
        }
        return null;
    }

    // Tombol putar/jeda di mini-player berlabel "Putar" saat berhenti dan "Jeda" saat memutar
    private boolean waitPlayButton(String label, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            if (d.hasObject(By.desc(label)) || d.hasObject(By.text(label))) return true;
            SystemClock.sleep(300);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    private boolean musicActive() {
        return ((AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE)).isMusicActive();
    }

    private boolean waitMusic(boolean active, long ms) {
        long end = SystemClock.uptimeMillis() + ms;
        do {
            if (musicActive() == active) return true;
            SystemClock.sleep(500);
        } while (SystemClock.uptimeMillis() < end);
        return false;
    }

    private void dismissPopups() {
        for (int i = 0; i < 4; i++) {
            UiObject2 o = d.findObject(By.text(POPUP));
            if (o == null) o = d.findObject(By.desc(POPUP));
            if (o == null) return;
            Log.i(TAG, "menutup dialog: " + o.getText());
            o.click();
            SystemClock.sleep(1500);
        }
    }

    // Dibuka lewat shell (seperti mengetuk ikon): sebagian HP (mis. Xiaomi/HyperOS) memblokir activity yang
    // dibuka dari proses tes di latar belakang.
    private void launch() {
        Intent i = ctx.getPackageManager().getLaunchIntentForPackage(PKG);
        assertNotNull("Aplikasi MusikKu tidak terpasang", i);
        sh("am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "
                + i.getComponent().flattenToShortString());
    }

    // Tautan ke aplikasi (App Links): membuka halaman tertentu langsung di aplikasi.
    // Perintah dijalankan tanpa shell, jadi "#" & "?" aman; spasi harus ditulis %20.
    private void openLink(String hashPath) {
        sh("am start -W -a android.intent.action.VIEW -d " + HOST + "#" + hashPath + " " + PKG);
    }

    private UiObject2 waitHome() {
        long end = SystemClock.uptimeMillis() + 90_000;
        while (SystemClock.uptimeMillis() < end) {
            dismissPopups();
            UiObject2 home = find("Beranda");
            if (home != null) return home;
            SystemClock.sleep(1000);
        }
        return null;
    }

    private String versionName() {
        try {
            return ctx.getPackageManager().getPackageInfo(PKG, 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /* ---------- Tes ---------- */

    @Test
    public void t1_bukaAplikasi() {
        d.pressHome();
        launch();
        UiObject2 home = waitHome();
        shot("01_beranda");
        log("browser", d.getCurrentPackageName());
        log("versi_app", versionName());
        log("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + " Android " + android.os.Build.VERSION.RELEASE);
        assertNotNull("Beranda MusikKu tidak tampil", home);
        boolean urlBar = d.hasObject(By.res(Pattern.compile(".*:id/(url_bar|location_bar|title_bar)")));
        log("bilah_url_tampil", urlBar);
        assertFalse("Bilah alamat tampil: verifikasi domain (assetlinks) gagal", urlBar);
        // Di dalam aplikasi, kartu "Install MusikKu" tidak boleh muncul lagi
        assertNull("Kartu install masih muncul di dalam aplikasi", find("Install MusikKu di HP kamu"));
        log("katalog_beranda_gagal", find("Gagal terhubung ke server") != null);
    }

    @Test
    public void t2_cariDanPutar() {
        openLink("/search?q=" + QUERY.replace(" ", "%20"));
        UiObject2 song = waitFor(By.text(SONG), WAIT);
        shot("02_hasil_cari");
        if (song == null) log("hasil_cari_gagal", find("Gagal terhubung ke server") != null ? "katalog iTunes gagal dimuat" : "?");
        assertNotNull("Hasil pencarian tidak muncul", song);
        assertTrue("Gagal mengetuk lagu", tap(By.text(SONG), 5_000));
        UiObject2 size = waitFor("Perbesar video", WAIT);
        log("player_youtube_tampil", size != null);
        // Tunggu salah satu: YouTube memutar, atau aplikasi beralih ke preview karena YouTube menolak
        long end = SystemClock.uptimeMillis() + WAIT;
        String toastYt = null;
        while (SystemClock.uptimeMillis() < end) {
            String t = textOf(contains("Video tidak bisa diputar"));
            if (t != null && toastYt == null) {
                toastYt = t;
                shot("03a_pesan_youtube");
            }
            String sub = textOf(By.text(MINI_SUB));
            if (musicActive() && sub != null && (sub.contains("YouTube") || sub.contains("Preview"))) break;
            SystemClock.sleep(500);
        }
        SystemClock.sleep(2500);
        String sub = textOf(By.text(MINI_SUB));
        String mode = sub == null ? "?" : sub;
        ytPlaying = musicActive() && mode.contains("YouTube") && find("Perbesar video") != null;
        shot("03_diputar");
        log("musik_berbunyi", musicActive());
        log("mode_putar", mode);
        log("pesan_youtube", toastYt);
        assertNotNull("Player YouTube tidak tampil", size);
        assertTrue("Tidak ada suara musik yang diputar (YouTube maupun preview)", waitMusic(true, 5_000));
    }

    @Test
    public void t3_ubahUkuranVideo() {
        assumeTrue("YouTube tidak memutar di jaringan perangkat ini", ytPlaying);
        assertTrue("Tombol Perbesar video tidak ada", tapName("Perbesar video", 8_000));
        UiObject2 kecil = waitFor("Perkecil video", 8_000);
        SystemClock.sleep(1500);
        shot("04_video_besar");
        assertNotNull("Gagal memperbesar video", kecil);
        assertTrue("Musik berhenti saat video diperbesar", waitMusic(true, 5_000));
        assertTrue(tapName("Perkecil video", 5_000));
        assertNotNull("Gagal memperkecil video", waitFor("Perbesar video", 8_000));
        SystemClock.sleep(1000);
        shot("05_video_kecil");
        assertTrue("Musik berhenti saat video diperkecil", waitMusic(true, 5_000));
    }

    @Test
    public void t4_sedangDiputarDanBack() {
        boolean wasPlaying = musicActive();
        assertTrue("Mini-player tidak ada", tap(By.text(MINI_SUB), 8_000));
        UiObject2 np = waitFor("DIPUTAR DARI", 8_000);
        SystemClock.sleep(1500);
        shot("06_sedang_diputar");
        assertNotNull("Layar Sedang Diputar tidak terbuka", np);
        d.pressBack();
        boolean closed = waitGone("DIPUTAR DARI", 8_000);
        SystemClock.sleep(800);
        shot("07_setelah_back");
        assertTrue("Tombol Back tidak menutup layar Sedang Diputar", closed);
        assertNotNull("Tombol Back malah keluar dari aplikasi", find("Beranda"));
        if (wasPlaying) assertTrue("Musik berhenti setelah tombol Back", waitMusic(true, 5_000));
    }

    @Test
    public void t5_jedaDanPutar() {
        if (!musicActive()) { // preview 30 detik bisa sudah habis: putar lagi dulu
            tapName("Putar", 5_000);
            waitMusic(true, 20_000);
        }
        assertTrue("Tombol jeda tidak ada", tapName("Jeda", 8_000));
        // Status dibaca dari tombol: Chrome membiarkan saluran audio terbuka beberapa detik setelah dijeda,
        // sehingga AudioManager.isMusicActive() terlambat menjadi false.
        assertTrue("Lagu tidak berhenti saat dijeda", waitPlayButton("Putar", 8_000));
        shot("08_dijeda");
        log("audio_padam_setelah_jeda", waitMusic(false, 20_000));
        assertTrue("Tombol putar tidak muncul", tapName("Putar", 5_000));
        assertTrue("Lagu tidak lanjut setelah diputar lagi", waitPlayButton("Jeda", 15_000));
        assertTrue("Tidak ada suara setelah diputar lagi", waitMusic(true, 20_000));
        shot("08_lanjut_putar");
    }

    @Test
    public void t6_keluarDanKembali() {
        d.pressHome();
        SystemClock.sleep(6_000);
        log("musik_saat_di_latar", musicActive()); // informasi saja (perilaku player YouTube/Chrome)
        launch();
        UiObject2 home = waitHome();
        SystemClock.sleep(1500);
        shot("09_kembali_ke_aplikasi");
        assertNotNull("Aplikasi tidak kembali dengan benar", home);
        log("halaman_dimuat_ulang", d.findObject(By.text(MINI_SUB)) == null);
        assertNull("Lagu terakhir hilang dari mini-player", find("Belum ada lagu"));
    }

    // Informasi saja: apakah YouTube & iTunes bisa diakses dari jaringan perangkat ini (dibuka di Chrome)
    @Test
    public void t7_diagnosaJaringan() {
        Pattern blocked = Pattern.compile("(?is).*(not a bot|bukan bot|sign in to confirm|login untuk mengonfirmasi|konfirmasi bahwa).*");
        sh("am start -W -a android.intent.action.VIEW -d https://m.youtube.com/watch?v=_N6vSc_mT6I com.android.chrome");
        String yt = "tidak ada pesan blokir";
        long end = SystemClock.uptimeMillis() + 30_000;
        while (SystemClock.uptimeMillis() < end) {
            dismissPopups();
            if (d.findObject(By.text(blocked)) != null || d.findObject(By.desc(blocked)) != null) {
                yt = "DIBLOKIR: YouTube meminta login (deteksi bot)";
                break;
            }
            SystemClock.sleep(1000);
        }
        shot("10_youtube_di_chrome");
        log("youtube_di_chrome", yt);
        sh("am start -W -a android.intent.action.VIEW -d https://itunes.apple.com/search?country=ID&term=Tulus&entity=song&limit=1 com.android.chrome");
        UiObject2 ok = null;
        end = SystemClock.uptimeMillis() + 20_000;
        while (ok == null && SystemClock.uptimeMillis() < end) {
            dismissPopups();
            ok = d.findObject(contains("resultCount"));
            SystemClock.sleep(1000);
        }
        shot("11_itunes_di_chrome");
        log("itunes_di_chrome", ok != null ? "OK" : "gagal/tidak terbaca");
    }
}
