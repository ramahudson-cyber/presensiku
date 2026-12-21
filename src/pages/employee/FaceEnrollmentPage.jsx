import { useRef, useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Loader2, Camera, CheckCircle2, RotateCcw } from "lucide-react";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { getMyFaceEnrollment, saveFaceEnrollment } from "../../services/faceService";
import { useAuth } from "../../context/AuthContext";
import FaceCameraView from "../../components/FaceCameraView";
import {
  captureDescriptor,
  averageDescriptors,
  checkPassiveLiveness,
  MODEL_VERSION,
} from "../../lib/faceRecognition";

// Light-mode only — per DESIGN.md
const T = {
  bg: "#F4F2FB",
  surface: "#FFFFFF",
  border: "rgba(31,41,55,0.08)",
  text: "#0F172A",
  textSec: "#475569",
  textMuted: "#94A3B8",
  blue: "#2F8BF8",
  blueDeep: "#1F74E0",
  ok: "#10B981",
  hairline: "#E2E8F0",
};

const SAMPLES = 3;

// Petunjuk berganti supaya ketiga sampel tidak identik (hasil lebih tahan
// perbedaan cahaya dan sudut wajah).
const HINTS = [
  "Hadap lurus ke kamera",
  "Sedikit menoleh ke kiri",
  "Sedikit menoleh ke kanan",
];

// Header kamera fullscreen: back mengikuti pola EmployeeAppBar (riwayat
// internal → kembali; deep link → beranda pegawai, bukan keluar aplikasi).
function CameraHeader({ onBack }) {
  return (
    <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-3"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}>
      <button type="button" onClick={onBack} aria-label="Kembali"
        className="grid place-items-center rounded-full w-10 h-10 active:scale-95 transition-transform"
        style={{ background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.18)", color: "#fff" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 19l-7-7 7-7" /></svg>
      </button>
      <span className="text-[16px] font-bold tracking-tight" style={{ color: "#fff", fontFamily: "'Urbanist', sans-serif" }}>Daftar Wajah</span>
      <span style={{ width: 40 }} aria-hidden="true" />
    </div>
  );
}

// Panel bawah: progres sampel + aksi.
function SampleSheet({ count, saving, onCapture, onSave, onRetry, note }) {
  const complete = count >= SAMPLES;
  return (
    <div className="absolute left-0 right-0 bottom-0 z-20 rounded-t-[28px] bg-white"
      style={{ padding: "10px 20px calc(20px + env(safe-area-inset-bottom, 0px))", boxShadow: "0 -12px 40px -12px rgba(15,23,42,0.35)" }}>
      <div className="mx-auto mb-3.5 h-1 w-9 rounded-full" style={{ background: T.hairline }} />
      <div className="flex items-baseline justify-between">
        <p className="text-[14px] font-bold" style={{ color: T.text, fontFamily: "'Urbanist', sans-serif" }}>Sampel wajah</p>
        <p className="text-[13px] font-bold tabular-nums" style={{ color: complete ? T.ok : T.textMuted, fontFamily: "'Urbanist', sans-serif" }}>
          {count} / {SAMPLES}
        </p>
      </div>
      <div className="flex gap-1.5 mt-2.5">
        {Array.from({ length: SAMPLES }).map((_, i) => (
          <span key={i} className="flex-1 h-1 rounded-full transition-colors duration-300"
            style={{ background: i < count ? (complete ? T.ok : T.blue) : T.hairline }} />
        ))}
      </div>

      {complete ? (
        <>
          <button type="button" onClick={onSave} disabled={saving}
            className="mt-4 w-full min-h-[48px] rounded-2xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.985] transition disabled:opacity-50"
            style={{ background: T.blueDeep }}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {saving ? "Menyimpan..." : "Simpan wajah"}
          </button>
          <button type="button" onClick={onRetry} disabled={saving}
            className="mt-2 w-full min-h-[44px] rounded-2xl text-[13px] font-medium inline-flex items-center justify-center gap-2 active:bg-slate-100 transition disabled:opacity-50"
            style={{ border: `1px solid ${T.hairline}`, color: T.textSec, background: T.surface }}>
            <RotateCcw size={14} /> Ulangi pengambilan
          </button>
        </>
      ) : (
        <button type="button" onClick={onCapture} disabled={saving}
          className="mt-4 w-full min-h-[48px] rounded-2xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.985] transition disabled:opacity-50"
          style={{ background: T.blue }}>
          <Camera size={16} /> Ambil sampel {count + 1}
        </button>
      )}
      <p className="mt-2.5 text-center text-[11.5px] leading-relaxed" style={{ color: T.textMuted }}>{note}</p>
    </div>
  );
}

export default function FaceEnrollmentPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const videoRef = useRef(null);

  const [samples, setSamples] = useState([]);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [existing, setExisting] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const data = await getMyFaceEnrollment(user.id);
      if (!cancelled) setExisting(!!data);
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Pola kembali sama dengan EmployeeAppBar.
  const handleBack = () => {
    if (location.key && location.key !== "default") return navigate(-1);
    navigate("/employee");
  };

  const handleCapture = async () => {
    if (capturing || samples.length >= SAMPLES) return;
    setCapturing(true);
    try {
      // Liveness dulu: wajah asli selalu bergerak sedikit; foto diam tidak.
      // Tanpa ini siapa pun bisa mendaftarkan foto orang lain.
      const live = await checkPassiveLiveness(videoRef.current);
      if (!live.ok) {
        toast.warning(
          live.reason === "none"
            ? "Wajah tidak terdeteksi. Dekatkan wajah ke kamera."
            : live.reason === "static"
              ? "Wajah terdeteksi tapi tidak ada gerakan. Pastikan Anda yang di depan kamera, bukan foto."
              : "Pemeriksaan wajah gagal. Coba lagi.",
          { position: "bottom-center" }
        );
        return;
      }
      const res = await captureDescriptor(videoRef.current);
      if (!res.ok) {
        toast.warning(
          res.reason === "multiple"
            ? "Lebih dari satu wajah terlihat. Pastikan hanya Anda."
            : "Wajah tidak terdeteksi. Dekatkan wajah ke kamera.",
          { position: "bottom-center" }
        );
        return;
      }
      setSamples((prev) => [...prev, res.descriptor]);
    } catch {
      toast.error("Gagal mengambil wajah. Coba lagi.", { position: "bottom-center" });
    } finally {
      setCapturing(false);
    }
  };

  const handleSave = async () => {
    if (!user?.id) return;
    const descriptor = averageDescriptors(samples);
    if (!descriptor) {
      toast.error("Sampel wajah belum cukup.", { position: "bottom-center" });
      return;
    }
    setSaving(true);
    try {
      // organization_id diisi trigger set_org_from_user(); tidak dikirim manual.
      try {
        await saveFaceEnrollment(user.id, descriptor, MODEL_VERSION);
      } catch (error) {
        // Pesan SQL mentah tidak berguna bagi pegawai; akar masalahnya hampir
        // selalu profil tanpa instansi (trigger tidak bisa mengisi NULL).
        const msg = /organization_id/i.test(error.message || "")
          ? "Akun Anda belum terhubung ke instansi. Hubungi admin instansi."
          : error.message || "coba lagi";
        throw new Error(msg);
      }
      setDone(true);
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menyimpan wajah"), { position: "bottom-center" });
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0" style={{ background: T.bg }}>
        <div className="max-w-md mx-auto px-4 pt-24 text-center">
          <div className="w-16 h-16 rounded-full grid place-items-center mx-auto mb-4"
            style={{ background: "rgba(16,185,129,0.12)" }}>
            <CheckCircle2 size={32} style={{ color: T.ok }} />
          </div>
          <h2 className="text-lg font-extrabold" style={{ color: T.text, fontFamily: "'Urbanist', sans-serif" }}>Wajah berhasil didaftarkan</h2>
          <p className="text-sm mt-2" style={{ color: T.textSec, lineHeight: 1.6 }}>
            Mulai sekarang absen Anda diverifikasi dengan wajah.
          </p>
          <button
            onClick={() => navigate("/employee/profile", { replace: true })}
            className="mt-6 w-full min-h-[48px] rounded-2xl text-white text-sm font-semibold active:scale-[0.98] transition"
            style={{ background: T.blue }}
          >
            Selesai
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-slate-950">
      <FaceCameraView
        videoRef={videoRef}
        busy={capturing}
        layout="fullscreen"
        scanBottom={250}
        hint={samples.length >= SAMPLES ? "Tekan Simpan wajah" : (HINTS[samples.length] || HINTS[HINTS.length - 1])}
      />
      <CameraHeader onBack={handleBack} />
      <SampleSheet
        count={samples.length}
        saving={saving || capturing}
        onCapture={handleCapture}
        onSave={handleSave}
        onRetry={() => setSamples([])}
        note={existing
          ? "Wajah sudah terdaftar. Menyimpan ulang menggantikan data sebelumnya."
          : "Tiga sampel membuat pengenalan lebih akurat."}
      />
    </div>
  );
}
