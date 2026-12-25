import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";

// Batas aman pengecekan: plugin native bisa menggantung (binder lokasi macet
// di sebagian HP), dan tanpa batas ini tombol absen bisa berputar selamanya.
const CHECK_TIMEOUT_MS = 8000;
// Ulang otomatis saat jembatan plugin belum siap (detect menggantung di
// panggilan pertama setelah aplikasi dibuka).
const MAX_RETRY = 3;
const RETRY_DELAY_MS = 1500;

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
  const retryRef = useRef(0);
  const checkRef = useRef(null);

  const check = useCallback(() => {
    if (runningRef.current) return runningRef.current;
    runningRef.current = (async () => {
      if (mountedRef.current) { setChecking(true); setError(null); }
      // Jejak diagnostik ke berkas internal app (dibaca lewat adb shell) —
      // logcat HP uji tidak menampilkan log proses aplikasi.
      const dbg = async (stage, extra = "") => {
        try {
          const { registerPlugin } = await import("@capacitor/core");
          await registerPlugin("MockLocationPlugin").writeDebug({
            data: `${new Date().toISOString()} | ${stage} | ${extra}`,
          });
        } catch { /* web / plugin tidak ada */ }
      };
      await dbg("check-start");
      try {
        // Baca flag mock langsung dari plugin lewat method ringan readMockFlag
        // (hanya membaca Settings.Secure.mock_location_app, tanpa
        // LocationManager). detect() yang berat bisa menggantung pada
        // panggilan pertama setelah aplikasi dibuka.
        const { registerPlugin } = await import("@capacitor/core");
        const plugin = registerPlugin("MockLocationPlugin");
        const flag = await withTimeout(plugin.readMockFlag(), CHECK_TIMEOUT_MS);
        if (!mountedRef.current) return flag;
        await dbg("readMockFlag-done",
          `registered=${!!flag?.mockAppRegistered} app=${flag?.mockLocationApp || "-"}`);
        const res = {
          isMock: !!flag?.mockAppRegistered,
          mockAppDetected: !!flag?.mockAppRegistered,
          mockAppPackage: flag?.mockLocationApp || null,
          runtime: "native",
          platform: "android",
        };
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
          retryRef.current = 0;
          setIsMocked(!!res?.isMock);
        }
        return res;
      } catch (err) {
        await dbg("check-error", String(err?.message || err).slice(0, 200));
        if (mountedRef.current) {
          setError(err?.message || "Pemeriksaan lokasi gagal");
          setIsMocked(false);
        }
        // Jembatan plugin belum siap (umum di panggilan pertama saat aplikasi
        // baru dibuka): detect() menggantung tanpa sampai ke native. Ulangi
        // otomatis setelah jeda — maksimal beberapa kali, bukan tanpa batas.
        if (retryRef.current < MAX_RETRY) {
          retryRef.current += 1;
          setTimeout(() => { if (mountedRef.current) checkRef.current?.(); }, RETRY_DELAY_MS);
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
    checkRef.current = check;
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
