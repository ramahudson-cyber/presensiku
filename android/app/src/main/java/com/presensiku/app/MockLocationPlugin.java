package com.presensiku.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/**
 * Deteksi mock/fake location untuk keperluan anti-fraud absensi.
 *
 * Sumber deteksi:
 *  1. Flag mock pada SETIAP fix yang diterima (listener) + fix terakhir yang
 *     masih segar (< 10 menit) — sinyal paling andal tanpa izin sistem.
 *  2. Setting lama Settings.Secure.ALLOW_MOCK_LOCATION (Android < 6.0).
 *  3. Emulator/root dan akurasi fix yang terlalu sempurna (heuristik tambahan).
 */
@CapacitorPlugin(
    name = "MockLocationPlugin",
    permissions = {
        @Permission(
            alias = "mockLocation",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        )
    }
)
public class MockLocationPlugin extends Plugin {

    private static final long MAX_FIX_AGE_MS = 10L * 60 * 1000;

    // Listener fix terakhir. Satu-satunya sinyal mock yang andal tanpa izin
    // sistem adalah flag pada fix yang BENAR-BENAR diterima aplikasi
    // (Location.isMock). getLastKnownLocation saja tidak cukup: fix mock bisa
    // masuk setelah snapshot diambil, dan provider bisa mengembalikan fix lama.
    private static volatile boolean fixMocked = false;
    private static volatile boolean fixListenerStarted = false;
    // Ada minimal satu provider yang benar-benar mendengarkan fix. Tanpa ini
    // fixMocked selalu false — "tidak terdeteksi" bukan berarti "aman".
    private static volatile boolean listenerActive = false;
    private static Location lastLocation;
    // Kapan terakhir fix mock terlihat. Dipertahankan sesaat sesudah stream
    // mati (Samsung mematikan service mock ±5 dtk setelah app-nya di-background)
    // supaya detect() yang dipanggil tepat setelah pindah app tetap melihat
    // jejaknya. Kedaluwarsa sendiri (MOCK_MEMORY_MS) agar user yang sudah
    // mematikan mock tidak terblokir selamanya.
    private static volatile long fixMockedAt = 0L;
    private static final long MOCK_MEMORY_MS = 2L * 60 * 1000;

    @PluginMethod
    public void detect(PluginCall call) {
        // Native TIDAK BOLEH pernah diam: LocationManager (binder ke system
        // server) bisa menahan panggilan lama di sebagian HP Android 11, dan
        // call yang menggantung membuat absen macet di "Memeriksa lokasi
        // palsu...". Deteksi dijalankan di thread pekerja, dan ada jaminan
        // jawaban 5 detik apa pun yang terjadi.
        final PluginCall c = call;
        final java.util.concurrent.atomic.AtomicBoolean done =
                new java.util.concurrent.atomic.AtomicBoolean(false);

        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            if (done.compareAndSet(false, true)) {
                JSObject fallback = new JSObject();
                fallback.put("timedOut", true);
                // Binder macet bukan alasan membuang bukti yang sudah ada:
                // flag listener + fix terakhir yang masih segar ikut diperiksa.
                boolean lastMock = lastLocation != null
                        && System.currentTimeMillis() - lastLocation.getTime() <= MAX_FIX_AGE_MS
                        && isMock(lastLocation);
                boolean recentlyMocked = fixMockedAt > 0
                        && System.currentTimeMillis() - fixMockedAt <= MOCK_MEMORY_MS;
                fallback.put("isMock", fixMocked || lastMock || recentlyMocked);
                fallback.put("emulator", false);
                fallback.put("rooted", false);
                c.resolve(fallback);
            }
        }, 5000);

        worker.execute(() -> {
            JSObject result = new JSObject();
            try {
                boolean granted = getPermissionState("mockLocation") == PermissionState.GRANTED;
                if (granted) startFixListener();
                java.util.Map<String, Object> det = runDetection();
                for (java.util.Map.Entry<String, Object> e : det.entrySet()) {
                    result.put(e.getKey(), e.getValue());
                }
                result.put("locationPermissionGranted", granted);
            } catch (Throwable t) {
                result.put("timedOut", true);
                result.put("isMock", fixMocked);
                result.put("error", String.valueOf(t.getMessage()));
            }
            if (done.compareAndSet(false, true)) c.resolve(result);
        });
    }

    // Satu thread pekerja untuk semua panggilan: binder lokasi tidak boleh
    // menyentuh thread utama.
    private static final java.util.concurrent.ExecutorService worker =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    @SuppressLint({"MissingPermission", "InlinedApi"})
    private void startFixListener() {
        if (fixListenerStarted) return;
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) return;
        // Di thread utama: requestLocationUpdates bisa menyentuh binder lokasi
        // yang lambat di sebagian HP, dan itu menahan jawaban detect().
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return;
            // Tiap provider didaftarkan terpisah: satu provider gagal tidak
            // boleh membatalkan yang lain (provider mati beda-beda per HP).
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    lm.requestLocationUpdates(p, 1000L, 0f, locationListener);
                    listenerActive = true;
                } catch (Exception ignored) {
                }
            }
            // API 31+: sebagian HP mengalirkan lokasi palsu lewat provider fused.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    lm.requestLocationUpdates(LocationManager.FUSED_PROVIDER, 1000L, 0f, locationListener);
                    listenerActive = true;
                } catch (Exception ignored) {
                }
            }
            // Hanya tandai selesai bila ada provider yang benar-benar terdaftar,
            // supaya percobaan berikutnya (izin baru diberikan) bisa mengulang.
            fixListenerStarted = listenerActive;
        });
    }

    private final android.location.LocationListener locationListener =
        new android.location.LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                if (location == null) return;
                lastLocation = location;
                if (isMock(location)) {
                    fixMocked = true;
                    fixMockedAt = System.currentTimeMillis();
                }
            }
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
            @Override public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}
        };

    @SuppressLint("InlinedApi")
    private java.util.Map<String, Object> runDetection() {
        Context ctx = getContext();
        boolean lastFixMocked = false;
        boolean hasRecentFix = false;
        boolean legacyMockSetting = false;

        // 1) AppOps antar-paket dihapus: tanpa izin sistem (GET_APP_OPS_STATS)
        //    hasilnya selalu kosong, jadi hanya memberi rasa aman palsu.
        //    Deteksi utamanya flag mock pada fix yang benar-benar diterima
        //    (listener di startFixListener) + fix terakhir di bawah.
        // 2) Flag mock: dari listener (semua fix yang diterima sejak halaman
        //    dibuka) atau fix terakhir yang masih segar.
        lastFixMocked = fixMocked;
        if (!lastFixMocked && fixMockedAt > 0
                && System.currentTimeMillis() - fixMockedAt <= MOCK_MEMORY_MS) {
            // Stream mock sudah mati (Samsung membunuh service app-nya saat
            // di-background) tapi baru saja terlihat → masih jejaknya.
            lastFixMocked = true;
        }
        if (!lastFixMocked && lastLocation != null
                && System.currentTimeMillis() - lastLocation.getTime() <= MAX_FIX_AGE_MS
                && isMock(lastLocation)) {
            lastFixMocked = true;
        }
        try {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED) {
                LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
                if (lm != null) {
                    String[] providers = {
                        LocationManager.GPS_PROVIDER,
                        LocationManager.NETWORK_PROVIDER,
                        LocationManager.FUSED_PROVIDER,
                        LocationManager.PASSIVE_PROVIDER
                    };
                    long now = System.currentTimeMillis();
                    for (String provider : providers) {
                        try {
                            Location loc = lm.getLastKnownLocation(provider);
                            if (loc == null) continue;
                            if (now - loc.getTime() > MAX_FIX_AGE_MS) continue;
                            hasRecentFix = true;
                            if (isMock(loc)) {
                                lastFixMocked = true;
                                break;
                            }
                        } catch (SecurityException | IllegalArgumentException ignored) {
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }

        // 3) Setting mock location gaya lama.
        try {
            String allow = Settings.Secure.getString(
                ctx.getContentResolver(), Settings.Secure.ALLOW_MOCK_LOCATION);
            legacyMockSetting = "1".equals(allow);
        } catch (Exception ignored) {
        }

        // 3b) App mock yang TERDAFTAR di sistem (Settings.Secure.mock_location_app,
        //     diisi saat user memilih "Select mock location app" di Opsi
        //     pengembang). Ini sinyal yang TIDAK bergantung pada stream fix:
        //     Samsung mematikan service app mock ±2 dtk setelah app-nya
        //     di-background, jadi deteksi berbasis fix bisa kehilangan jejak
        //     padahal user jelas memakai lokasi palsu. Selama setting ini
        //     terisi, HP berada dalam kondisi lokasi bisa dipalsukan.
        String mockLocationApp = null;
        try {
            mockLocationApp = Settings.Secure.getString(
                ctx.getContentResolver(), "mock_location_app");
        } catch (Exception ignored) {
        }
        // String setting bisa tersisa walau user sudah memilih "None" di
        // Opsi pengembang. Hanya AppOps yang eksplisit menolak yang membatalkan flag.
        String mockOp = mockLocationApp == null ? null : mockOpMode(mockLocationApp);
        boolean mockAppRegistered = mockLocationApp != null && !mockLocationApp.isEmpty()
                && !"deny".equals(mockOp);

        // 4) Emulator / root (indikasi lingkungan tidak tepercaya).
        boolean emulator = isProbablyEmulator();
        boolean rooted = isProbablyRooted();

        // 5) Konsistensi fix: akurasi terlalu sempurna berulang = curiga.
        boolean suspiciousConsistency = hasSuspiciousFixConsistency(ctx);

        // 6) Probe satu-update: getLastKnownLocation TIDAK mengembalikan fix
        //    mock di Android 12+ (pembatasan sistem), jadi posisi mock statis
        //    (di-set sekali, tidak streaming) tak terlihat lewat jalur 2.
        //    requestSingleUpdate tetap mengantarkannya, dan Location.isMock()
        //    menandainya. Batas 3 dtk agar watchdog 5 dtk (di atas) masih
        //    menang bila binder lokasi macet.
        boolean singleUpdateMocked = probeSingleUpdateMock(ctx, 3000);

        JSArray appsArray = new JSArray();

        android.util.Log.w("MOCKDBG", "hasil: mockAppRegistered=" + mockAppRegistered + " mockLocationApp=" + mockLocationApp + " fixMocked=" + fixMocked + " lastFixMocked=" + lastFixMocked + " singleUpdate=" + singleUpdateMocked);
        boolean isMock = lastFixMocked || legacyMockSetting
                || emulator || suspiciousConsistency || singleUpdateMocked
                || mockAppRegistered;

        // Map biasa, bukan JSObject: JSObject di Capacitor 8 bisa thenable dan
        // memicu error ".then() is not implemented" saat di-await di JS.
        java.util.Map<String, Object> result = new java.util.HashMap<>();
        result.put("mockAppDetected", mockAppRegistered);
        result.put("mockAppPackage", mockLocationApp);
        result.put("mockApps", new org.json.JSONArray());
        result.put("lastFixMocked", lastFixMocked);
        result.put("hasRecentFix", hasRecentFix);
        result.put("legacyMockSetting", legacyMockSetting);
        result.put("emulator", emulator);
        result.put("rooted", rooted);
        result.put("suspiciousConsistency", suspiciousConsistency);
        result.put("singleUpdateMocked", singleUpdateMocked);
        result.put("isMock", isMock);
        return result;
    }

    // Dipanggil klien saat aplikasi dibuka / setelah user menutup app lalu
    // membukanya lagi — menghapus "ingatan" mock supaya user yang sudah
    // mematikan Mock Locations tidak terblokir selamanya.
    @PluginMethod
    public void reset(PluginCall call) {
        fixMocked = false;
        fixMockedAt = 0L;
        lastLocation = null;
        call.resolve();
    }

    /**
     * Deteksi cepat tanpa LocationManager (detect() bisa menggantung di
     * sebagian HP). Dua sinyal:
     *  - mockAppRegistered: setting `mock_location_app`; AppOps hanya veto
     *    bila eksplisit menolak (string setting bisa tersisa setelah user
     *    memilih "None", mode ambiguous/unknown tidak membatalkan).
     *  - fixMocked: listener menerima fix dengan Location.isMock() — lokasi
     *    palsu BENAR-BENAR sedang dipancarkan. Ini yang dipakai guard untuk
     *    memblokir; app mock yang cuma terpilih belum membuktikan apa-apa.
     * Mengembalikan {mockAppRegistered, mockLocationApp, mockOpMode, fixMocked}.
     */
    @PluginMethod
    public void readMockFlag(PluginCall call) {
        JSObject ret = new JSObject();
        String app = null;
        boolean registered = false;
        String opMode = null;
        try {
            app = Settings.Secure.getString(
                getContext().getContentResolver(), "mock_location_app");
            if (app != null && !app.isEmpty()) {
                opMode = mockOpMode(app);
                registered = !"deny".equals(opMode);
            }
        } catch (Throwable ignored) { }
        boolean fixMockedNow = fixMocked || (fixMockedAt > 0
                && System.currentTimeMillis() - fixMockedAt <= MOCK_MEMORY_MS);
        // Mulai listener fix supaya fixMocked bisa terisi walau detect()
        // menggantung. Aman dipanggil berulang (guard: start + foreground).
        boolean permissionGranted = getPermissionState("mockLocation") == PermissionState.GRANTED;
        if (permissionGranted) startFixListener();
        ret.put("mockAppRegistered", registered);
        ret.put("mockLocationApp", app);
        ret.put("mockOpMode", opMode);
        ret.put("fixMocked", fixMockedNow);
        // Dipakai JS membedakan "sudah diperiksa dan bersih" dari "tidak bisa
        // diperiksa" (izin ditolak / tidak ada provider). Keduanya bukan aman.
        ret.put("listenerActive", listenerActive);
        ret.put("locationPermissionGranted", permissionGranted);
        ret.put("androidSdk", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    /**
     * Mode AppOps MOCK_LOCATION untuk paket `app`: "allowed" | "deny" |
     * "default" | "unknown". unsafeCheckOpNoThrow baru ada di API 29 —
     * di bawahnya kembalikan "unknown" agar setting tetap dipakai.
     */
    private String mockOpMode(String app) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return "unknown";
        try {
            android.content.pm.PackageManager pm = getContext().getPackageManager();
            int uid = pm.getApplicationInfo(app, 0).uid;
            android.app.AppOpsManager aom = (android.app.AppOpsManager)
                    getContext().getSystemService(Context.APP_OPS_SERVICE);
            if (aom == null) return "unknown";
            int mode = aom.unsafeCheckOpNoThrow(
                    android.app.AppOpsManager.OPSTR_MOCK_LOCATION, uid, app);
            if (mode == android.app.AppOpsManager.MODE_ALLOWED) return "allowed";
            if (mode == android.app.AppOpsManager.MODE_IGNORED) return "deny";
            if (mode == android.app.AppOpsManager.MODE_ERRORED) return "deny";
            return "default";
        } catch (Throwable e) {
            return "unknown";
        }
    }

    /**
     * Deteksi emulator lewat properti build & QEMU. Tidak sempurna, tetapi
     * menaikkan biaya serangan (fake GPS paling mudah di emulator).
     */
    @SuppressLint("HardwareIds")
    private boolean isProbablyEmulator() {
        try {
            String fingerprint = Build.FINGERPRINT == null ? "" : Build.FINGERPRINT.toLowerCase();
            String model = Build.MODEL == null ? "" : Build.MODEL.toLowerCase();
            String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
            String brand = Build.BRAND == null ? "" : Build.BRAND.toLowerCase();
            String product = Build.PRODUCT == null ? "" : Build.PRODUCT.toLowerCase();
            String hardware = Build.HARDWARE == null ? "" : Build.HARDWARE.toLowerCase();
            String device = Build.DEVICE == null ? "" : Build.DEVICE.toLowerCase();

            if (fingerprint.contains("generic") || fingerprint.startsWith("unknown")
                    || fingerprint.contains("vbox") || fingerprint.contains("test-keys")
                    || fingerprint.contains("sdk_gphone")) {
                return true;
            }
            if (model.contains("google_sdk") || model.contains("emulator")
                    || model.contains("android sdk built for") || model.contains("sdk_gphone")) {
                return true;
            }
            if (manufacturer.contains("genymotion")
                    || (brand.startsWith("generic") && device.startsWith("generic"))) {
                return true;
            }
            if (product.contains("sdk") || product.contains("google_sdk")
                    || product.contains("emulator") || product.contains("simulator")) {
                return true;
            }
            if (hardware.contains("goldfish") || hardware.contains("ranchu")
                    || hardware.contains("vbox") || hardware.contains("qemu")) {
                return true;
            }
            // QEMU: hanya ada di emulator.
            String qemu = getSystemProperty("ro.kernel.qemu");
            if ("1".equals(qemu)) return true;
        } catch (Exception ignored) {
        }
        return false;
    }

    /** Deteksi root sederhana (binary su umum + tag build test-keys). */
    private boolean isProbablyRooted() {
        try {
            String tags = Build.TAGS;
            if (tags != null && tags.contains("test-keys")) return true;
            String[] paths = {
                "/system/app/Superuser.apk", "/sbin/su", "/system/bin/su",
                "/system/xbin/su", "/data/local/xbin/su", "/data/local/bin/su",
                "/system/sd/xbin/su", "/system/bin/failsafe/su",
                "/data/local/su", "/su/bin/su", "/system/xbin/daemonsu",
                "/magisk/.core/bin/su"
            };
            for (String p : paths) {
                if (new java.io.File(p).exists()) return true;
            }
            String dbg = getSystemProperty("ro.debuggable");
            if ("1".equals(dbg)) return true;
        } catch (Exception ignored) {
        }
        return false;
    }

    /**
     * Akurasi fix yang sangat sempurna (<=1 m) berulang merupakan pola khas
     * lokasi sintetis. Diperiksa dari beberapa provider sekaligus.
     */
    private boolean hasSuspiciousFixConsistency(Context ctx) {
        try {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return false;
            String[] providers = {
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.FUSED_PROVIDER
            };
            int perfect = 0;
            int total = 0;
            for (String provider : providers) {
                try {
                    Location loc = lm.getLastKnownLocation(provider);
                    if (loc == null) continue;
                    total++;
                    if (loc.hasAccuracy() && loc.getAccuracy() <= 1.0f) perfect++;
                } catch (SecurityException | IllegalArgumentException ignored) {
                }
            }
            return total >= 2 && perfect == total;
        } catch (Exception ignored) {
        }
        return false;
    }

    /**
     * Probe satu update untuk menangkap mock statis (lihat komentar titik
     * pemanggilan di runDetection). Jalankan di thread pekerja, bukan
     * main-thread: callback LocationListener dipanggil sistem di main-thread,
     * dan kami hanya menunggu dengan latch.
     */
    private boolean probeSingleUpdateMock(Context ctx, long waitMs) {
        try {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            final java.util.concurrent.CountDownLatch latch =
                    new java.util.concurrent.CountDownLatch(1);
            final boolean[] mocked = { false };
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return false;
            android.location.LocationListener probe = new android.location.LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    if (location != null && isMock(location)) mocked[0] = true;
                    latch.countDown();
                }
                @Override public void onProviderEnabled(String provider) {}
                @Override public void onProviderDisabled(String provider) {}
                @Override public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}
            };
            for (String provider : new String[]{
                    LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                try {
                    lm.requestSingleUpdate(provider, probe,
                            android.os.Looper.getMainLooper());
                } catch (Exception ignored) {}
            }
            latch.await(waitMs, java.util.concurrent.TimeUnit.MILLISECONDS);
            try {
                lm.removeUpdates(probe);
            } catch (Exception ignored) {}
            return mocked[0];
        } catch (Exception ignored) {
            return false;
        }
    }

    /** Baca system property via refleksi (aman-aman saja). */
    private String getSystemProperty(String key) {
        try {
            Class<?> sp = Class.forName("android.os.SystemProperties");
            java.lang.reflect.Method get = sp.getMethod("get", String.class);
            Object v = get.invoke(null, key);
            return v == null ? null : v.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isMock(Location loc) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return loc.isMock();
        }
        @SuppressWarnings("deprecation")
        boolean mocked = loc.isFromMockProvider();
        return mocked;
    }
}
