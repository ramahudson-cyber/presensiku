import { useRef, useState } from "react";
import { Loader2, CheckCircle2, XCircle } from "lucide-react";
import BottomSheet from "./BottomSheet";
import FaceCameraView from "./FaceCameraView";
import { captureDescriptor, evaluateMatch, checkPassiveLiveness } from "../lib/faceRecognition";

// Light-mode only — per DESIGN.md
const T = {
  border: "rgba(31,41,55,0.08)",
  text: "#0F172A",
  textSec: "#475569",
  textMuted: "#94A3B8",
  blue: "#2F8BF8",
  blueDeep: "#1F74E0",
  ok: "#10B981",
  bad: "#EF4444",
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

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={mode === "checkout" ? "Verifikasi wajah — absen pulang" : "Verifikasi wajah — absen masuk"}
      subtitle="Pastikan yang absen benar-benar Anda"
      dismissible
    >
      <div className="pb-2">
        {phase === "pass" ? (
          <div className="text-center py-8">
            <div className="w-16 h-16 rounded-full grid place-items-center mx-auto mb-3"
              style={{ background: "rgba(16,185,129,0.12)" }}>
              <CheckCircle2 size={32} style={{ color: T.ok }} />
            </div>
            <p className="text-base font-bold" style={{ color: T.text }}>Wajah cocok</p>
            {result?.distance != null && (
              <p className="text-xs mt-1" style={{ color: T.textMuted }}>
                Jarak kemiripan {result.distance}
              </p>
            )}
            <button
              onClick={handleClose}
              className="mt-6 w-full py-3 rounded-2xl text-white text-sm font-semibold active:scale-[0.98] transition"
              style={{ background: T.blueDeep }}
            >
              Lanjutkan absen
            </button>
          </div>
        ) : (
          <>
            <FaceCameraView
              videoRef={videoRef}
              busy={active}
              hint={
                active
                  ? "Tatap kamera dan tahan sebentar"
                  : phase === "fail"
                    ? undefined
                    : "Posisikan wajah di dalam lingkaran lalu tekan tombol"
              }
            />

            {phase === "fail" && result?.reason && (
              <div className="mt-4 flex items-start gap-2 rounded-xl p-3"
                style={{ background: "rgba(239,68,68,0.08)", border: `1px solid rgba(239,68,68,0.2)` }}>
                <XCircle size={15} className="shrink-0 mt-0.5" style={{ color: T.bad }} />
                <p className="text-xs leading-relaxed" style={{ color: "#B91C1C" }}>{result.reason}</p>
              </div>
            )}

            <button
              onClick={phase === "fail" ? handleVerify : handleVerify}
              disabled={active}
              className="mt-4 w-full py-3 rounded-2xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
              style={{ background: T.blue }}
            >
              {active ? <Loader2 size={16} className="animate-spin" /> : null}
              {active ? "Memeriksa wajah..." : phase === "fail" ? "Coba lagi" : "Verifikasi wajah"}
            </button>

            <button
              onClick={handleClose}
              className="mt-2 w-full py-2.5 rounded-2xl text-sm transition"
              style={{ border: `1px solid ${T.border}`, color: T.textSec, background: "#FFFFFF" }}
            >
              Batal
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
