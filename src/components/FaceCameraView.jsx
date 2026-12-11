import { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { loadFaceModels, countFaces } from "../lib/faceRecognition";

// Light-mode only — per DESIGN.md
const T = {
  surface: "#FFFFFF",
  border: "rgba(31,41,55,0.08)",
  text: "#0F172A",
  textSec: "#475569",
  textMuted: "#94A3B8",
  blue: "#2F8BF8",
  ok: "#10B981",
  warn: "#B45309",
};

/**
 * Pratinjau kamera depan + indikator wajah.
 * Dipakai bersama oleh halaman pendaftaran wajah dan sheet verifikasi absen
 * (satu komponen untuk dua pemakaian, bukan dua yang mirip).
 *
 * Kamera selalu dimatikan saat unmount — kalau tidak, lampu kamera HP
 * menyala terus setelah pengguna menutup layar.
 */
export default function FaceCameraView({ onReady, hint, busy = false, videoRef: outerVideoRef }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const [state, setState] = useState("loading"); // loading | ready | none | multiple | error
  const [errMsg, setErrMsg] = useState("");

  // Elemen video dipakai pemanggil untuk menghitung descriptor. Satu ref
  // dipakai bersama supaya tidak perlu mencari DOM.
  const setVideo = (el) => {
    videoRef.current = el;
    if (outerVideoRef) outerVideoRef.current = el;
  };

  useEffect(() => {
    let cancelled = false;

    const stop = () => {
      clearInterval(timerRef.current);
      const s = streamRef.current;
      if (s) {
        s.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    (async () => {
      // Kamera dulu: tampilkan preview secepat mungkin. Model wajah (~7 MB)
      // di iPhone lama + LTE bisa makan puluhan detik; kalau kamera menunggu
      // model, pengguna hanya melihat spinner "Menyiapkan kamera...".
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false,
        });
      } catch (err) {
        if (cancelled) return;
        const msg = String(err?.name);
        setErrMsg(
          msg === "NotAllowedError"
            ? "Izin kamera ditolak. Aktifkan izin kamera untuk aplikasi ini di pengaturan HP."
            : msg === "NotFoundError"
              ? "Kamera tidak ditemukan di perangkat ini."
              : "Kamera tidak dapat dibuka. Coba lagi."
        );
        setState("error");
        onReady?.(false);
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      if (cancelled) return;
      setState("none");
      onReady?.(true);

      // Model dimuat di latar belakang setelah kamera tampil. Indikator
      // wajah (countFaces) baru jalan setelah model siap; verifikasi
      // (checkPassiveLiveness/captureDescriptor) menunggu model bila perlu.
      try {
        await loadFaceModels();
      } catch {
        if (cancelled) return;
        setErrMsg("Model wajah gagal dimuat. Periksa koneksi lalu coba lagi.");
        setState("error");
        onReady?.(false);
        return;
      }
      if (cancelled) return;

      // Indikator live: hanya menghitung wajah, tidak menghitung descriptor.
      timerRef.current = setInterval(async () => {
        if (!videoRef.current || cancelled) return;
        try {
          const n = await countFaces(videoRef.current);
          if (cancelled) return;
          setState(n === 0 ? "none" : n === 1 ? "ready" : "multiple");
        } catch { /* frame sesekali gagal dihitung — abaikan */ }
      }, 400);
    })();

    return () => {
      cancelled = true;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ringColor = state === "ready" ? T.blue : "rgba(148,163,184,0.5)";

  const statusText = (() => {
    if (state === "loading") return "Menyiapkan kamera...";
    if (state === "error") return errMsg;
    if (state === "multiple") return "Lebih dari satu wajah terlihat. Pastikan hanya Anda di depan kamera.";
    if (state === "ready") return "Wajah terdeteksi";
    return "Wajah tidak terdeteksi";
  })();

  const statusColor =
    state === "ready" ? T.ok : state === "error" ? "#DC2626" : state === "loading" ? T.textMuted : T.warn;

  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 14 }}>
      <div
        style={{
          position: "relative",
          width: 240,
          height: 240,
          borderRadius: "50%",
          overflow: "hidden",
          background: "#0F172A",
          border: `3px solid ${ringColor}`,
          transition: "border-color .2s",
          boxShadow: "0 4px 16px rgba(15,23,42,0.06)",
        }}
      >
        <video
          ref={setVideo}
          muted
          playsInline
          style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
        />
        {state === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#FFFFFF" }}>
            <Loader2 size={28} className="animate-spin" />
          </div>
        )}
        {state === "error" && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#94A3B8" }}>
            <Camera size={28} />
          </div>
        )}
      </div>

      <p style={{ fontSize: 14, color: T.textSec, textAlign: "center", margin: 0, maxWidth: 260, lineHeight: 1.5 }}>
        {hint || "Posisikan wajah di dalam lingkaran"}
      </p>

      <p style={{ fontSize: 13, color: statusColor, fontWeight: 600, textAlign: "center", margin: 0, maxWidth: 280, lineHeight: 1.45 }}>
        {busy ? "Memproses..." : statusText}
      </p>
    </div>
  );
}
