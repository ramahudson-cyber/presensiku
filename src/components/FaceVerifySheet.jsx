import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, CheckCircle2, Camera } from "lucide-react";
import FaceCameraView from "./FaceCameraView";
import { captureDescriptor, evaluateMatch, checkPassiveLiveness } from "../lib/faceRecognition";

// Light-mode only — per DESIGN.md
const T = {
  blue: "#2F8BF8",
  blueDeep: "#1F74E0",
  ok: "#10B981",
};

/**
 * Verifikasi wajah sebelum absen. Hanya dipegang klien: server mempercayai
 * hasilnya (batas yang disengaja — dipilih agar absen tetap bisa offline).
 *
 * props:
 *   mode        "checkin" | "checkout"  — hanya untuk teks
 *   storedDesc  number[] descriptor terdaftar
 *   open        boolean
 *   onClose     () => void
 *   onPass      ({ distance }) => void   dipanggil saat cocok
 */
export default function FaceVerifySheet({ open, onClose, storedDesc, mode = "checkin", onPass }) {
  const videoRef = useRef(null);
  const cancelledRef = useRef(false);
  const [phase, setPhase] = useState("idle"); // idle | checking | pass | fail
  const [result, setResult] = useState(null);

  const reset = () => {
    setPhase("idle");
    setResult(null);
  };

  const handleVerify = async () => {
    if (phase === "checking") return;
    cancelledRef.current = false;
    setPhase("checking");
    try {
      // Liveness pasif: cukup tatap kamera ±1,5 detik. Wajah asli selalu
      // bergerak sedikit (napas/goyangan); foto diam tidak bergerak.
      // Wajah baru diambil setelah liveness lolos.
      const live = await checkPassiveLiveness(videoRef.current);
      if (cancelledRef.current) return; // sheet ditutup saat menunggu
      if (!live.ok) {
        setResult({
          match: false,
          distance: null,
          reason:
            live.reason === "none"
              ? "Wajah tidak terdeteksi. Dekatkan wajah ke kamera."
              : live.reason === "static"
                ? "Wajah terdeteksi tapi tidak ada gerakan. Pastikan Anda yang di depan kamera, bukan foto — lalu coba lagi."
                : "Pemeriksaan gagal. Coba lagi.",
        });
        setPhase("fail");
        return;
      }

      const res = await captureDescriptor(videoRef.current);
      if (cancelledRef.current) return;
      if (!res.ok) {
        setResult({
          match: false,
          distance: null,
          reason:
            res.reason === "multiple"
              ? "Lebih dari satu wajah terlihat. Pastikan hanya Anda di depan kamera."
              : "Wajah tidak terdeteksi. Dekatkan wajah ke kamera dan pastikan pencahayaan cukup.",
        });
        setPhase("fail");
        return;
      }
      const evalRes = evaluateMatch(res.descriptor, storedDesc);
      setResult(evalRes);
      if (evalRes.match) {
        setPhase("pass");
        onPass?.({ distance: evalRes.distance });
      } else {
        setPhase("fail");
      }
    } catch {
      if (cancelledRef.current) return;
      setResult({ match: false, distance: null, reason: "Verifikasi gagal. Coba lagi." });
      setPhase("fail");
    }
  };

  const handleClose = () => {
    cancelledRef.current = true; // hentikan loop kedipan yang masih jalan
    reset();
    onClose?.();
  };

  const active = phase === "checking";

  // Full-screen (bukan BottomSheet lagi). Kamera dimatikan saat unmount —
  // FaceCameraView tidak dirender bila open=false / phase=pass.
  if (!open) return null;

  const isCheckout = mode === "checkout";

  // Portal ke <body> + z-10000: lepas dari stacking context wrapper z-10
  // AdminLayout (yang menjebak z-index) dan di atas BottomSheet (portal
  // z-9999). Tanpa portal, sheet "Absen dari Lokasi Lain" menutupi layar
  // ini walau z-10000, karena portal body menang atas seluruh wrapper z-10.
  // (Alasan yang sama kenapa BottomSheet sendiri memakai portal.)
  if (phase === "pass") {
    return createPortal(
      <div
        className="login-dark-bg fixed inset-x-0 top-0 z-[10000] flex flex-col items-center justify-center bg-slate-950 px-6"
        style={{ height: "100dvh" }}
      >
        <div
          className="grid h-16 w-16 place-items-center rounded-full"
          style={{ background: "rgba(16,185,129,0.15)" }}
        >
          <CheckCircle2 size={32} style={{ color: T.ok }} />
        </div>
        <p className="mt-4 text-base font-bold" style={{ color: "#FFFFFF" }}>Wajah cocok</p>
        {result?.distance != null && (
          <p className="mt-1 text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>
            Jarak kemiripan {result.distance}
          </p>
        )}
        <button
          onClick={handleClose}
          className="mt-8 w-full max-w-sm rounded-2xl py-3.5 text-sm font-semibold transition active:scale-[0.98]"
          style={{ background: T.blueDeep, color: "#FFFFFF" }}
        >
          Lanjutkan absen
        </button>
      </div>
    , document.body);
  }

  return createPortal(
    <div
      className="login-dark-bg fixed inset-x-0 top-0 z-[10000] overflow-hidden bg-slate-950"
      style={{ height: "100dvh" }}
    >
      <FaceCameraView videoRef={videoRef} busy={active} layout="fullscreen" error={phase === "fail" ? result?.reason : null} />

      {/* Header minimalis: badge mode + judul (tanpa ikon pojok) */}
      <div
        className="absolute inset-x-0 top-0 z-20 flex flex-col items-center px-6"
        style={{ paddingTop: "max(24px, env(safe-area-inset-top, 0px))" }}
      >
        <span
          className="rounded-full px-4 py-1.5 text-xs font-bold"
          style={{
            background: isCheckout ? "#D97706" : "#2563EB",
            color: "#FFFFFF",
            letterSpacing: "0.04em",
          }}
        >
          {isCheckout ? "ABSEN PULANG" : "ABSEN MASUK"}
        </span>
        <h1 className="mt-2 text-[22px] font-bold" style={{ color: "#FFFFFF", margin: 0 }}>
          Verifikasi Wajah
        </h1>
      </div>

      {/* Tombol aksi bawah — pesan error tampil di area konten (FaceCameraView),
          bukan di sini, supaya tidak menumpuk dengan pill/instruksi. */}
      <div
        className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-3 px-6"
        style={{ paddingBottom: "max(28px, env(safe-area-inset-bottom, 0px))" }}
      >
        <button
          onClick={handleVerify}
          disabled={active}
          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50"
          style={{ background: T.blue, color: "#FFFFFF" }}
        >
          {active ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
          {active ? "Memeriksa wajah..." : phase === "fail" ? "Coba lagi" : "Ambil Foto & Verifikasi"}
        </button>

        <button
          onClick={handleClose}
          className="w-full rounded-2xl py-3 text-sm font-semibold transition active:scale-[0.98]"
          style={{ background: "#0F172A", border: "1px solid rgba(255,255,255,0.2)", color: "#FFFFFF" }}
        >
          Batal
        </button>
      </div>
    </div>
  , document.body);
}
