import { useRef, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Camera, CheckCircle2, RotateCcw } from "lucide-react";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { getMyFaceEnrollment, saveFaceEnrollment } from "../../services/faceService";
import { useAuth } from "../../context/AuthContext";
import EmployeeAppBar from "../../components/EmployeeAppBar";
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
};

const SAMPLES = 3;

// Petunjuk berganti supaya ketiga sampel tidak identik (hasil lebih tahan
// perbedaan cahaya dan sudut wajah).
const HINTS = [
  "Hadap lurus ke kamera",
  "Sedikit menoleh ke kiri",
  "Sedikit menoleh ke kanan",
];

export default function FaceEnrollmentPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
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
        <EmployeeAppBar title="Daftar Wajah" size="compact" />
        <div className="max-w-md mx-auto px-4 py-16 text-center">
          <div className="w-16 h-16 rounded-full grid place-items-center mx-auto mb-4"
            style={{ background: "rgba(16,185,129,0.12)" }}>
            <CheckCircle2 size={32} style={{ color: T.ok }} />
          </div>
          <h2 className="text-lg font-extrabold" style={{ color: T.text }}>Wajah berhasil didaftarkan</h2>
          <p className="text-sm mt-2" style={{ color: T.textSec, lineHeight: 1.6 }}>
            Mulai sekarang absen Anda diverifikasi dengan wajah.
          </p>
          <button
            onClick={() => navigate("/employee/profile", { replace: true })}
            className="mt-6 w-full py-3 rounded-full text-white text-sm font-semibold active:scale-[0.98] transition"
            style={{ background: T.blue }}
          >
            Selesai
          </button>
        </div>
      </div>
    );
  }

  const remaining = SAMPLES - samples.length;

  return (
    <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-8" style={{ background: T.bg }}>
      <EmployeeAppBar title="Daftar Wajah" size="compact" />

      <div className="max-w-md mx-auto px-4 pt-4">
        <div className="rounded-3xl bg-white p-5" style={{ border: `1px solid ${T.border}` }}>
          <FaceCameraView
            videoRef={videoRef}
            busy={capturing}
            hint={
              done
                ? ""
                : remaining > 0
                  ? HINTS[samples.length] || HINTS[HINTS.length - 1]
                  : "Semua sampel lengkap. Tekan Simpan wajah."
            }
          />

          {/* Progres sampel */}
          <div className="flex items-center justify-center gap-2 mt-5">
            {Array.from({ length: SAMPLES }).map((_, i) => (
              <span
                key={i}
                className="rounded-full transition-all"
                style={{
                  width: i < samples.length ? 18 : 8,
                  height: 8,
                  background: i < samples.length ? T.blue : "rgba(148,163,184,0.35)",
                }}
              />
            ))}
          </div>
          <p className="text-center text-xs mt-2" style={{ color: T.textMuted }}>
            Sampel {samples.length} dari {SAMPLES}
          </p>

          {/* Ambil sampel */}
          {samples.length < SAMPLES ? (
            <button
              onClick={handleCapture}
              disabled={capturing}
              className="mt-5 w-full py-3 rounded-2xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
              style={{ background: T.blue }}
            >
              {capturing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
              {capturing ? "Mengambil..." : `Ambil sampel ${samples.length + 1}`}
            </button>
          ) : (
            <div className="mt-5 space-y-2">
              <button
                onClick={handleSave}
                disabled={saving}
                className="w-full py-3 rounded-2xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                style={{ background: T.blueDeep }}
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                {saving ? "Menyimpan..." : "Simpan wajah"}
              </button>
              <button
                onClick={() => setSamples([])}
                disabled={saving}
                className="w-full py-2.5 rounded-2xl text-sm inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
                style={{ border: `1px solid ${T.border}`, color: T.textSec, background: T.surface }}
              >
                <RotateCcw size={14} /> Ulangi pengambilan
              </button>
            </div>
          )}
        </div>

        <p className="text-xs mt-4 px-2" style={{ color: T.textMuted, lineHeight: 1.6 }}>
          {existing
            ? "Wajah Anda sudah terdaftar. Menyimpan ulang akan menggantikan data wajah sebelumnya."
            : "Ambil tiga sampel agar sistem lebih akurat saat mengenali Anda."}
        </p>
      </div>
    </div>
  );
}
