import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";

// Batas aman pengecekan: plugin native bisa menggantung (binder lokasi macet
// di sebagian HP), dan tanpa batas ini tombol absen bisa berputar selamanya.
const CHECK_TIMEOUT_MS = 8000;
// Ulang otomatis bila jembatan plugin belum siap / gagal sesaat.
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
        const flag = await withTimeout(plugin.readMockFlag(), CHECK_TIMEOUT_MS);
        if (!mountedRef.current) return flag;
        retryRef.current = 0;
        const mocked = !!flag?.mockAppRegistered;
        setIsMocked(mocked);
        // Jejak audit: catat hasil pemeriksaan Dashboard (best-effort).
        import("../services/integrityService")
          .then(({ logSecurityEvent }) => logSecurityEvent("MOCK_DASHBOARD_CHECK", {
            severity: mocked ? "warning" : "info",
            violations: [
              mocked ? "mock_location" : "clean",
              `mockApp=${flag?.mockLocationApp || "-"}`,
              `opMode=${flag?.mockOpMode || "-"}`,
            ],
          }))
          .catch(() => {});
        return { isMock: mocked, mockAppPackage: flag?.mockLocationApp || null };
      } catch (err) {
        if (mountedRef.current) {
          setError(err?.message || "Pemeriksaan lokasi gagal");
          setIsMocked(false);
        }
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
