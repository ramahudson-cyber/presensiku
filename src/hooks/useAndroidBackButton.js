import { useEffect } from "react";
import { App } from "@capacitor/app";

// Tombol kembali bawaan HP (Android) harus menavigasi di dalam aplikasi,
// bukan langsung menutupnya. Di beranda (rute "/" / "/admin" / "/employee"),
// back meminimalkan aplikasi (ke belakang, task tetap hidup) — tidak keluar.
export default function useAndroidBackButton() {
  useEffect(() => {
    let handler;
    const setup = async () => {
      handler = await App.addListener("backButton", () => {
        // Modal wajib (mis. lokasi palsu terdeteksi) mengunci navigasi:
        // Back tidak boleh menutup modal atau meminimalkan aplikasi.
        if (globalThis.__mockBlocked === true) return;
        const path = window.location.hash.replace(/^#/, "") || "/";
        const isHome = path === "/" || path === "/admin" || path === "/employee";
        if (isHome) {
          // Perilaku aplikasi besar: back di beranda meminimalkan (task
          // kembali ke belakang), bukan keluar paksa (exitApp menutup).
          App.minimizeApp();
          return;
        }
        window.history.back();
      });
    };
    setup();
    return () => { handler?.remove?.(); };
  }, []);
}
