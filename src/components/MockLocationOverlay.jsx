import { useEffect } from "react";

/**
 * Overlay layar penuh saat lokasi palsu terdeteksi. Tidak bisa ditutup:
 * tidak ada tombol silang, klik di luar tidak menutup, dan tombol Back
 * Android dikunci lewat globalThis.__mockBlocked (useAndroidBackButton).
 *
 * Satu-satunya jalan keluar: mematikan Fake GPS lalu menekan "Cek Ulang
 * Lokasi" (memanggil ulang guard) atau menutup aplikasi.
 */
export default function MockLocationOverlay({ open, checking, error, onRecheck }) {
  useEffect(() => {
    globalThis.__mockBlocked = !!open;
    return () => { globalThis.__mockBlocked = false; };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-label="Lokasi palsu terdeteksi"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-5">
        <div className="flex flex-col items-center text-center gap-3 mb-5">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-rose-50 border border-rose-200">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#e11d48" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-rose-600">Lokasi Palsu Terdeteksi</h3>
          <p className="text-sm text-gray-600 leading-relaxed max-w-[320px]">
            Aplikasi <b>Fake GPS / Mock Location</b> aktif di perangkat ini.
            Absensi diblokir. Matikan aplikasi tersebut (dan pilihan
            <b> &quot;Select mock location app&quot;</b> di Opsi pengembang), lalu tekan
            <b> Cek Ulang Lokasi</b>.
          </p>
          {error && <p className="text-xs text-amber-600">{error}</p>}
        </div>
        <button
          onClick={onRecheck}
          disabled={checking}
          className="w-full py-3 rounded-full text-white text-sm font-semibold transition-all active:scale-95 bg-rose-600 hover:bg-rose-700 disabled:opacity-60"
        >
          {checking ? "Memeriksa lokasi..." : "Cek Ulang Lokasi"}
        </button>
        <button
          onClick={async () => {
            try {
              const { App } = await import("@capacitor/app");
              await App.exitApp();
            } catch { /* web: exitApp tidak tersedia */ }
          }}
          className="w-full mt-2 py-2.5 rounded-full text-rose-600 text-xs font-semibold border border-rose-200 hover:bg-rose-50"
        >
          Tutup Aplikasi
        </button>
      </div>
    </div>
  );
}
