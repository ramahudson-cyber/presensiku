package com.presensiku.app;

import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.time.Clock;
import java.util.TimeZone;

/**
 * Sinyal waktu perangkat untuk deteksi manipulasi jam (anti-fraud absensi).
 *
 * Masalah: `System.currentTimeMillis()` (dan Date.now() di JS) BISA diubah
 * pengguna — dokumentasi Android: "can be set by the user, so the time may
 * jump backwards or forwards unpredictably". Pegawai bisa memundurkan jam HP
 * lalu absen seolah datang lebih awal.
 *
 * Plugin ini membaca dua jam yang TIDAK bisa disentuh pengguna:
 *   1. elapsedRealtime() — monotonic sejak boot, tetap jalan saat deep sleep.
 *   2. currentNetworkTimeClock() (API 33+) — disinkronkan dari sumber jaringan;
 *      dokumentasi: "cannot be adjusted by the user".
 *
 * Plugin TIDAK memutuskan apa pun. Ia hanya melaporkan angka; server yang
 * membandingkan dan menolak (lihat assert_time_integrity di migration).
 * Prinsip yang sama dipakai MockLocationPlugin & PlayIntegrityPlugin.
 *
 * Tanpa permission baru: seluruh API di sini publik.
 */
@CapacitorPlugin(name = "TimeGuardPlugin")
public class TimeGuardPlugin extends Plugin {

    @PluginMethod
    public void read(PluginCall call) {
        JSObject ret = new JSObject();

        // Jam dinding: bisa dipalsukan. Dikirim apa adanya agar server tahu
        // nilai yang dipakai perangkat saat menyusun payload absensi.
        ret.put("wallMs", System.currentTimeMillis());

        // Monotonic sejak boot, termasuk saat sleep. Tidak terpengaruh
        // perubahan jam. Dipakai server untuk mendeteksi jam mundur.
        ret.put("elapsedMs", SystemClock.elapsedRealtime());

        // Monotonic tanpa sleep. Pembanding tambahan bila elapsedMs mencurigakan.
        ret.put("uptimeMs", SystemClock.uptimeMillis());

        // Waktu dari sumber jaringan. null bila perangkat belum pernah
        // sinkron (baru boot, tanpa koneksi, atau < API 33).
        ret.put("trustedWallMs", readNetworkTime());

        // Jam otomatis aktif? 1 = otomatis (NTP), 0 = diatur manual.
        // Manual bukan pelanggaran, tapi indikator tambahan untuk admin.
        ret.put("autoTimeOn", readGlobalInt(Settings.Global.AUTO_TIME));
        ret.put("autoTimeZoneOn", readGlobalInt(Settings.Global.AUTO_TIME_ZONE));

        ret.put("timeZone", TimeZone.getDefault().getID());
        ret.put("sdkInt", Build.VERSION.SDK_INT);

        call.resolve(ret);
    }

    /**
     * currentNetworkTimeClock() tersedia sejak API 33. Nilainya berasal dari
     * sinkronisasi jaringan terakhir, jadi bisa melempar DateTimeException
     * bila perangkat belum pernah sinkron sejak boot.
     */
    private Long readNetworkTime() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return null;
        }
        try {
            Clock clock = SystemClock.currentNetworkTimeClock();
            return clock.millis();
        } catch (Exception e) {
            // Belum ada sinkronisasi jaringan — bukan pelanggaran, hanya
            // berarti lapis ini tidak tersedia.
            return null;
        }
    }

    private Integer readGlobalInt(String key) {
        try {
            return Settings.Global.getInt(getContext().getContentResolver(), key);
        } catch (Exception e) {
            return null;
        }
    }
}
