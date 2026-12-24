import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";

// Batas aman pengecekan: plugin native bisa menggantung (binder lokasi macet
// di sebagian HP), dan tanpa batas ini tombol absen bisa berputar selamanya.
const CHECK_TIMEOUT_MS = 7000;

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(
    () => reject(new Error("Pemeriksaan lokasi melebihi batas waktu")),
    ms
  )),
]);

/**
 * Guard lokasi palsu untuk Dashboard.
 *
 * Menjalankan deteksi mock location saat dashboard dibuka dan setiap kali
 * aplikasi kembali ke foreground (App appStateChange / visibilitychange),
 * dengan timeout agar tidak pernah menggantung. `recheck()` memaksa
 * pengecekan ulang tanpa logout.
 *
 * Hasil tidak diambil dari cache: setiap panggilan memanggil detektor native.
 */
export default function useMockLocationGuard() {
  const [checking, setChecking] = useState(true);
  const [isMocked, setIsMocked] = useState(false);
  const [error, setError] = useState(null);
  const runningRef = useRef(null);
  const mountedRef = useRef(true);

  const check = useCallback(() => {
    if (runningRef.current) return runningRef.current;
    runningRef.current = (async () => {
      if (mountedRef.current) { setChecking(true); setError(null); }
      // Jejak diagnostik ke penyimpanan native (Preferences) — bisa dibaca
      // lewat adb, tidak bergantung console/logcat yang tidak tampil di HP.
      const dbg = async (stage, extra = "") => {
        try {
          const { Preferences } = await import("@capacitor/preferences");
          await Preferences.set({
            key: "mockdbg",
            value: `${new Date().toISOString()} | ${stage} | ${extra}`,
          });
        } catch { /* web / plugin tidak ada */ }
      };
      await dbg("check-start");
      try {
        const [{ detectMockLocation }, { getCurrentPosition }] = await Promise.all([
          import("../services/mockLocationService"),
          import("../services/geoService"),
        ]);
        // Samakan urutan dengan tombol Absen (jalur yang terbukti mendeteksi):
        // ambil fix dulu — ini memicu permintaan izin lokasi & membuat provider
        // menyajikan fix, sehingga plugin punya data untuk diperiksa. Gagal
        // ambil fix (izin ditolak/GPS mati) tidak boleh memblokir dashboard;
        // deteksi tetap dijalankan.
        try {
          await withTimeout(getCurrentPosition(), CHECK_TIMEOUT_MS);
        } catch { /* lanjut ke deteksi */ }
        const res = await withTimeout(detectMockLocation(), CHECK_TIMEOUT_MS);
        if (!mountedRef.current) return res;
        await dbg("detect-done",
          `isMock=${!!res?.isMock} mockApp=${res?.mockAppPackage || "-"}`
          + ` checkFailed=${!!res?.checkFailed} timedOut=${!!res?.timedOut}`
          + ` lastFixMocked=${!!res?.lastFixMocked} mockAppDetected=${!!res?.mockAppDetected}`
          + ` runtime=${res?.runtime || "-"}`);
        // Jejak audit: catat hasil pemeriksaan Dashboard supaya admin (dan
        // pengembang) bisa melihat apakah guard berjalan dan apa hasilnya.
        // Best-effort — kegagalan logging tidak mengubah alur.
        import("../services/integrityService")
          .then(({ logSecurityEvent }) => logSecurityEvent("MOCK_DASHBOARD_CHECK", {
            severity: res?.isMock ? "warning" : "info",
            violations: [
              res?.isMock ? "mock_location" : "clean",
              `isMock=${!!res?.isMock}`,
              `mockApp=${res?.mockAppPackage || "-"}`,
              `checkFailed=${!!res?.checkFailed}`,
            ],
            location: res?.signal || null,
          }))
          .catch(() => {});
        // Gagal-cek bukan bukti aman, tapi juga bukan bukti palsu → jangan
        // mengunci dashboard karena timeout semata.
        if (res?.checkFailed || res?.timedOut) {
          setError("Pemeriksaan lokasi tidak selesai. Coba lagi.");
          setIsMocked(false);
        } else {
          setIsMocked(!!res?.isMock);
        }
        return res;
      } catch (err) {
        await dbg("check-error", String(err?.message || err).slice(0, 200));
        if (mountedRef.current) {
          setError(err?.message || "Pemeriksaan lokasi gagal");
          setIsMocked(false);
        }
        return null;
      } finally {
        if (mountedRef.current) setChecking(false);
        runningRef.current = null;
      }
    })();
    return runningRef.current;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    check();

    // Kembali ke foreground: Android resume + WebView visibility.
    let sub;
    (async () => {
      try {
        sub = await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) check();
        });
      } catch { /* web: plugin tidak tersedia */ }
    })();
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      sub?.remove?.();
    };
  }, [check]);

  return { checking, isMocked, error, recheck: check };
}
