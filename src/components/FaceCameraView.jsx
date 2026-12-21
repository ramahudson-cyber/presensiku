import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, XCircle } from "lucide-react";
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
export default function FaceCameraView({ onReady, hint, busy = false, videoRef: outerVideoRef, layout = "circle", error = null, scanBottom = 128 }) {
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

  // ── Full-screen (dipakai FaceVerifySheet): video memenuhi layar, overlay
  // gelap di luar lingkaran via box-shadow cutout. Logika kamera di atas
  // TIDAK berubah — hanya render yang berbeda. ──────────────────────────
  if (layout === "fullscreen") {
    return (
      <div className="absolute inset-0">
        <video
          ref={setVideo}
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-contain"
          // contain (bukan cover): feed kamera persegi ditampilkan utuh
          // tanpa crop, jadi wajah muat di lingkaran seperti desain lama.
          // cover di layar portrait memotong sisi feed (~1,8x zoom).
          style={{ transform: "scaleX(-1)" }}
        />
        {state === "loading" && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center" style={{ color: "#FFFFFF" }}>
            <Loader2 size={32} className="animate-spin" />
          </div>
        )}
        {state === "error" && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center" style={{ color: "#94A3B8" }}>
            <Camera size={32} />
          </div>
        )}

        {/* Lingkaran pemindai + pill status + instruksi (di antara header & tombol).
            scanBottom diatur pemanggil: 128 untuk absensi, lebih besar bila ada panel bawah. */}
        <div className="absolute inset-x-0 top-24 z-10 flex flex-col items-center justify-center px-6" style={{ bottom: scanBottom }}>
          <div className="relative" style={{ width: "calc(min(240px, 72vw) + 32px)", height: "calc(min(240px, 72vw) + 32px)" }}>
            {/* Lingkaran: border tegas + cutout gelap di luarnya */}
            <div
              className="absolute rounded-full"
              style={{
                width: "min(240px, 72vw)",
                height: "min(240px, 72vw)",
                left: 16,
                top: 16,
                border: `3px solid ${state === "ready" ? T.blue : "#FFFFFF"}`,
                boxShadow: "0 0 0 9999px rgba(2,6,23,0.75)",
              }}
            >
              {/* Garis putus-putus tipis di dalam lingkaran */}
              <div className="absolute rounded-full" style={{ inset: 10, border: "1.5px dashed rgba(255,255,255,0.55)" }} />
            </div>
            {/* 4 penanda sudut tipis di luar lingkaran */}
            <span className="absolute left-0 top-0 h-6 w-6" style={{ borderTop: "2px solid #FFFFFF", borderLeft: "2px solid #FFFFFF", borderTopLeftRadius: 6 }} />
            <span className="absolute right-0 top-0 h-6 w-6" style={{ borderTop: "2px solid #FFFFFF", borderRight: "2px solid #FFFFFF", borderTopRightRadius: 6 }} />
            <span className="absolute bottom-0 left-0 h-6 w-6" style={{ borderBottom: "2px solid #FFFFFF", borderLeft: "2px solid #FFFFFF", borderBottomLeftRadius: 6 }} />
            <span className="absolute bottom-0 right-0 h-6 w-6" style={{ borderBottom: "2px solid #FFFFFF", borderRight: "2px solid #FFFFFF", borderBottomRightRadius: 6 }} />
          </div>

          {/* Saat gagal: kotak error MENGGANTIKAN pill status (bukan di
              bawah tombol) — di layar pendek, kotak error di bawah tombol
              menumpuk dengan pill/instruksi sehingga tidak terbaca. */}
          {error ? (
            <div className="relative mt-5 flex w-full max-w-sm items-start gap-2 rounded-xl p-3"
              style={{ background: "rgba(127,29,29,0.92)", border: "1px solid rgba(248,113,113,0.45)" }}>
              <XCircle size={15} className="mt-0.5 shrink-0" style={{ color: "#FCA5A5" }} />
              <p className="text-xs leading-relaxed" style={{ color: "#FECACA", margin: 0 }}>
                {error}
              </p>
            </div>
          ) : (
            <div className="relative mt-5 flex items-center gap-2 rounded-full px-4 py-2"
              style={{ background: "rgba(15,23,42,0.9)", border: "1px solid rgba(255,255,255,0.15)" }}>
              {state === "loading" ? (
                <Loader2 size={13} className="animate-spin" style={{ color: "#94A3B8" }} />
              ) : (
                <span className="h-2 w-2 rounded-full" style={{ background: statusColor }} />
              )}
              <span className="text-[13px] font-semibold" style={{ color: "#FFFFFF" }}>
                {busy ? "Memproses..." : statusText}
              </span>
            </div>
          )}

          {/* Instruksi — relative agar tidak tertutup box-shadow cutout lingkaran */}
          <p className="relative mt-3 text-center text-[13px]" style={{ color: "rgba(255,255,255,0.75)", margin: 0 }}>
            {hint || "Pastikan wajah Anda berada di dalam lingkaran"}
          </p>
        </div>
      </div>
    );
  }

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
