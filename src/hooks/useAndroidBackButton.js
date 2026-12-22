import { useEffect } from "react";
import { App } from "@capacitor/app";

// Tombol kembali bawaan HP (Android) harus menavigasi di dalam aplikasi,
// bukan langsung menutupnya. Di beranda (/dashboard atau /admin), kembali
// sekali lagi baru keluar aplikasi.
export default function useAndroidBackButton() {
  useEffect(() => {
    let handler;
    const setup = async () => {
      handler = await App.addListener("backButton", () => {
        const path = window.location.hash.replace(/^#/, "") || "/";
        const isHome = path === "/" || path === "/admin" || path === "/employee";
        if (isHome) {
          App.exitApp();
          return;
        }
        window.history.back();
      });
    };
    setup();
    return () => { handler?.remove?.(); };
  }, []);
}
