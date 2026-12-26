import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { decideMockGuard, shouldAwaitFix } from "../lib/mockGuardDecision";

// Batas aman pengecekan: plugin native bisa menggantung (binder lokasi macet
// di sebagian HP), dan tanpa batas ini tombol absen bisa berputar selamanya.
const CHECK_TIMEOUT_MS = 8000;
// Ulang otomatis bila jembatan plugin belum siap / gagal sesaat.
const MAX_RETRY = 3;
const RETRY_DELAY_MS = 1500;
// Listener fix baru dimulai oleh readMockFlag; fake GPS mengirim fix tiap ±1 dtk,
// jadi tunggu sebentar agar fix mock benar-benar sempat masuk sebelum dinyatakan aman.
const FIX_GRACE_MS = 3500;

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
 * Menjalankan pengecekan saat dashboard dibuka dan setiap kali aplikasi
 * kembali ke foreground (App appStateChange / visibilitychange), dengan
 * timeout agar tidak pernah menggantung. `recheck()` memaksa pengecekan ulang
 * tanpa logout.
 *
 * Memakai method native ringan `readMockFlag` (membaca
 * Settings.Secure.mock_location_app) — bukan `detect()` yang berat: di HP uji
 * `detect()` menggantung sebelum masuk native, sedangkan readMockFlag menjawab.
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
      try {
        const { registerPlugin } = await import("@capacitor/core");
        const plugin = registerPlugin("MockLocationPlugin");
        let flag = null;
        let flagError = null;
        try {
          flag = await withTimeout(plugin.readMockFlag(), CHECK_TIMEOUT_MS);
        } catch (err) {
          flagError = err;
        }
        // readMockFlag memulai listener fix. Bila app mock terpilih tapi belum
        // ada fix mock yang masuk, tunggu sekali lagi: app yang cuma terpilih
        // (tidak dijalankan) memang tidak boleh memblokir pegawai.
        if (shouldAwaitFix(flag)) {
          await new Promise((r) => setTimeout(r, FIX_GRACE_MS));
          try {
            flag = await withTimeout(plugin.readMockFlag(), CHECK_TIMEOUT_MS);
          } catch (err) {
            flagError = err;
          }
        }
        if (!mountedRef.current) return flag;
        retryRef.current = 0;
        // HANYA fix mock yang benar-benar diterima (Location.isMock()) yang
        // memblokir; "tidak bisa diperiksa" dicatat terpisah, bukan "bersih".
        const { isMock: mocked, checkFailed, reason } = decideMockGuard(flag);
        const error = checkFailed
          ? reason === "permission_missing"
            ? "Izin lokasi diperlukan untuk memeriksa lokasi palsu."
            : "Pemeriksaan lokasi tidak selesai. Coba lagi."
          : null;
        setError(error);
        setIsMocked(mocked);
        // Jejak audit: catat hasil pemeriksaan Dashboard (best-effort).
        import("../services/integrityService")
          .then(({ logSecurityEvent }) => logSecurityEvent("MOCK_DASHBOARD_CHECK", {
            severity: mocked || checkFailed ? "warning" : "info",
            violations: [
              reason,
              `mockApp=${flag?.mockLocationApp || "-"}`,
              `opMode=${flag?.mockOpMode || "-"}`,
              `fixMocked=${!!flag?.fixMocked}`,
              `listener=${flag?.listenerActive ? "active" : "inactive"}`,
              `sdk=${flag?.androidSdk ?? "-"}`,
              ...(flagError ? [`fastCheckError=${flagError?.message || "unknown"}`] : []),
            ],
          }))
          .catch(() => {});
        return { isMock: mocked, mockAppPackage: flag?.mockLocationApp || null, checkFailed, reason };
      } catch (err) {
        if (mountedRef.current) {
          setError(err?.message || "Pemeriksaan lokasi gagal");
          setIsMocked(false);
        }
        import("../services/integrityService")
          .then(({ logSecurityEvent }) => logSecurityEvent("MOCK_DASHBOARD_CHECK", {
            severity: "warning",
            violations: ["check_failed", `error=${err?.message || "unknown"}`],
          }))
          .catch(() => {});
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
