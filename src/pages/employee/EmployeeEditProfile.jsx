import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import { toast } from "react-toastify";
import EmployeeAppBar from "../../components/EmployeeAppBar";

// Light-mode tokens — per DESIGN.md
const T = {
  bg: '#F4F2FB',
  surface: '#FFFFFF',
  border: 'rgba(31,41,55,0.08)',
  text: '#0F172A',
  textSec: '#475569',
  textMuted: '#94A3B8',
  sub: '#6B7280',
  shadow: '0 1px 2px rgba(0,0,0,0.05)',
  iconBg: '#F7FFE0',
};

export default function EmployeeEditProfile() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    full_name: user?.full_name || "",
    email: user?.email || "",
  });
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || null);
  const [avatarFile, setAvatarFile] = useState(null);
  const [preview, setPreview] = useState(user?.avatar_url || null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Sinkron ulang saat user tiba (misal refresh langsung di halaman edit)
  useEffect(() => {
    if (!user) return;
    setForm({ full_name: user.full_name || "", email: user.email || "" });
    setAvatarUrl(user.avatar_url || null);
    setPreview((prev) => (avatarFile ? prev : (user.avatar_url || null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.avatar_url]);

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

// SELALU kompres ke 256px sebelum upload. Avatar tampil kecil di UI,
    // jadi file besar (ratusan KB) hanya membebani kuota egress Supabase:
    // setiap perangkat mengunduhnya ulang. 256px JPEG q0.82 ≈ 10–25 KB.
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const MAX = 256;
        // Rasio tunggal: perkecil ke maks 256px; gambar kecil tidak diperbesar.
        const scale = Math.min(1, MAX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          if (!blob) { setAvatarFile(file); setPreview(ev.target.result); return; }
          const compressed = new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
          setAvatarFile(compressed);
          setPreview(ev.target.result);
        }, "image/jpeg", 0.82);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  const uploadAvatar = async (file) => {
    const fileExt = file.name.split(".").pop() || "jpg";
    const fileName = `${user.id}/${Date.now()}.${fileExt}`;

    // cacheControl 1 tahun: nama file unik (timestamp) sehingga isinya tidak
    // pernah berubah. Tanpa ini setiap perangkat mengunduh ulang avatar tiap
    // jam — penyumbang terbesar kuota egress Supabase.
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(fileName, file, {
        upsert: true,
        cacheControl: "31536000",
        contentType: file.type || "image/jpeg",
      });

    if (uploadError) {
      if (uploadError.message?.includes("exceeded") || uploadError.message?.includes("size")) {
        throw new Error("Ukuran foto terlalu besar. Silakan pilih foto yang lebih kecil (max 500KB).");
      }
      if (uploadError.message?.includes("mime") || uploadError.message?.includes("type") || uploadError.message?.includes("format")) {
        throw new Error("Format foto tidak didukung. Gunakan JPG, PNG, GIF, atau WebP.");
      }
      throw new Error("Gagal mengunggah foto. Coba lagi.");
    }

    const { data: { publicUrl } } = supabase.storage
      .from("avatars")
      .getPublicUrl(fileName);

    // Hapus avatar LAMA milik user ini: nama file unik bertimestamp berarti
    // setiap ganti foto meninggalkan objek yatim yang menumpuk di kuota 1 GB.
    // Best-effort: kegagalan hapus tidak boleh menggagalkan penyimpanan.
    const oldPrefix = `${user.id}/`;
    try {
      const { data: existing } = await supabase.storage
        .from("avatars")
        .list(user.id, { limit: 100 });
      const stale = (existing || [])
        .filter((f) => f.id && f.name !== fileName.split("/").pop())
        .map((f) => `${oldPrefix}${f.name}`);
      if (stale.length) await supabase.storage.from("avatars").remove(stale);
    } catch { /* diabaikan — cron retensi avatar jadi jaring pengaman */ }

    return publicUrl;
  };

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.full_name.trim()) {
      toast.error("Nama lengkap tidak boleh kosong");
      return;
    }
    setSaving(true);
    try {
      let finalAvatarUrl = avatarUrl;

      // Upload file ke storage dulu (kalau ada file baru)
      if (avatarFile) {
        setUploading(true);
        finalAvatarUrl = await uploadAvatar(avatarFile);
        setUploading(false);
      }

      const updateData = { full_name: form.full_name.trim() };
      if (finalAvatarUrl) {
        updateData.avatar_url = finalAvatarUrl;
      }

      const { error } = await supabase
        .from("profiles")
        .update(updateData)
        .eq("id", user.id);

      if (error) throw error;

      await refreshUser();
      toast.success("Profil berhasil diperbarui");
      navigate(user?.role === "pegawai" ? "/employee/profile" : "/admin/profile");
    } catch (err) {
      toast.error("Gagal menyimpan: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const initials = user?.full_name?.charAt(0)?.toUpperCase() || "P";

  return (
    <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-24" style={{ background: T.bg, color: T.text }}>
      {/* ── HEADER — app bar biru ── */}
      <EmployeeAppBar title="Edit Profil" />

      {/* Form */}
      <div className="max-w-md mx-auto px-4 mt-6">
        {/* Avatar */}
        <div className="text-center mb-8">
          <div
            className="relative w-24 h-24 mx-auto rounded-full p-[3px]"
            style={{ background: "linear-gradient(135deg, #D6FF00, #B8E000)",
                color: "#0F172A", color: "#0F172A" }}
          >
            <div
              className="w-full h-full rounded-full flex items-center justify-center text-3xl font-extrabold overflow-hidden"
              style={{ background: preview ? 'transparent' : T.iconBg }}
            >
              {preview ? (
                <img src={preview} alt="Avatar" className="w-full h-full object-cover" />
              ) : (
                <span style={{ color: '#3F6212' }}>{initials}</span>
              )}
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="avatar-upload" className="text-[11px] font-semibold cursor-pointer px-4 py-1.5 rounded-full inline-flex items-center gap-1.5"
              style={{ background: T.iconBg, color: '#3F6212', border: "1px solid rgba(214,255,0,0.2)" }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
              Ganti Foto
            </label>
            <input
              id="avatar-upload"
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="hidden"
            />
            <p className="text-[9px] mt-1.5" style={{ color: T.sub }}>
              Upload foto dari galeri atau kamera
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Nama Lengkap */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.5px] mb-2" style={{ color: T.textSec }}>
              Nama Lengkap
            </label>
            <input
              type="text"
              name="full_name"
              value={form.full_name}
              onChange={handleChange}
              placeholder="Nama lengkap Anda"
              className="w-full px-4 py-3.5 rounded-2xl text-sm font-medium outline-none transition-all duration-200 focus:ring-2 focus:ring-[#D9F99D]/30"
              style={{
                background: T.surface,
                border: `1px solid ${T.border}`,
                color: T.text,
                boxShadow: T.shadow,
              }}
            />
          </div>

          {/* Email (readonly) */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.5px] mb-2" style={{ color: T.textSec }}>
              Email
            </label>
            <input
              type="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              placeholder="Email"
              className="w-full px-4 py-3.5 rounded-2xl text-sm font-medium outline-none"
              style={{
                background: T.rowBg,
                border: `1px solid ${T.border}`,
                color: T.sub,
                cursor: "not-allowed",
              }}
              disabled
            />
            <p className="text-[9px] mt-1.5" style={{ color: T.sub }}>
              Email tidak dapat diubah. Hubungi admin untuk perubahan.
            </p>
          </div>

          {/* Username (readonly) */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.5px] mb-2" style={{ color: T.textSec }}>
              Username
            </label>
            <input
              type="text"
              value={user?.username || "-"}
              className="w-full px-4 py-3.5 rounded-2xl text-sm font-medium outline-none"
              style={{
                background: T.rowBg,
                border: `1px solid ${T.border}`,
                color: T.sub,
                cursor: "not-allowed",
              }}
              disabled
            />
          </div>

          {/* Save Button */}
          <div className="pt-4">
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3.5 rounded-2xl text-sm font-semibold text-pure-white transition-all duration-200 active:scale-[0.98]"
              style={{
                background: "linear-gradient(135deg, #D6FF00, #B8E000)",
                color: "#0F172A",
                color: "#ffffff",
                boxShadow: "0 1px 2px rgba(214,255,0,0.12)",
                opacity: saving ? 0.7 : 1,
              }}
            >
              {saving ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  {uploading ? "Mengunggah..." : "Menyimpan..."}
                </span>
              ) : (
                "Simpan Perubahan"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
