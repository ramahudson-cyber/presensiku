import { createPortal } from "react-dom";
import { WifiOff } from "lucide-react";

// Popup kecil di tengah layar saat halaman presensi dibuka tanpa internet.
// Tujuannya cuma satu: pegawai tahu aplikasi tidak rusak dan absen tetap bisa.
// Sengaja bahasa sehari-hari, bukan istilah teknis.
export default function OfflineNoticeDialog({ open, onClose, hasQueued, canQueue }) {
  if (!open) return null;

  const title = "Tidak Ada Internet";
  const text = hasQueued
    ? "Absen Anda sudah tersimpan. Nanti terkirim sendiri kalau internet kembali."
    : canQueue
      ? "Absen masuk masih bisa. Datanya disimpan dulu, nanti terkirim sendiri kalau internet kembali."
      : "Absen tanpa internet belum bisa. Buka aplikasi sekali saat ada internet, setelah itu bisa.";

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-6 animate-fade-in"
      style={{ background: "rgba(15,23,42,0.35)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-dialog-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[300px] bg-white rounded-[22px] px-5 py-5 text-center animate-fade-in"
        style={{ boxShadow: "0 12px 32px -8px rgba(15,23,42,0.28)" }}
      >
        <div
          className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center mb-3"
          style={{
            background: "linear-gradient(135deg, rgba(245,158,11,0.16), rgba(217,119,6,0.10))",
            border: "1px solid rgba(245,158,11,0.28)",
          }}
        >
          <WifiOff size={22} className="text-[#B45309]" />
        </div>

        <h3 id="offline-dialog-title" className="m-0 text-[15px] font-extrabold" style={{ color: "#0F172A", letterSpacing: "-0.01em" }}>
          {title}
        </h3>

        <p className="mt-2 mb-0 text-[12.5px] leading-relaxed" style={{ color: "#475569" }}>
          {text}
        </p>

        {hasQueued && (
          <p className="mt-2 mb-0 text-[11.5px] font-semibold" style={{ color: "#059669" }}>
            Tidak perlu absen ulang.
          </p>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-full text-white text-[13px] font-bold transition-all active:scale-[0.98]"
          style={{ background: "#2F8BF8", border: "none", fontFamily: "inherit" }}
        >
          Mengerti
        </button>
      </div>
    </div>,
    document.body
  );
}
