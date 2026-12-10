import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import EmployeeAppBar from "../../components/EmployeeAppBar";
import { updateMyProfile } from "../../services/employeeService";
import { compressImage } from "../../lib/imageCompress";
import AvatarCropEditor from "../../components/AvatarCropEditor";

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
  iconBg: '#EEF6FF',
  // Latar input read-only (email/username tidak bisa diubah di sini).
  rowBg: 'rgba(15,23,42,0.02)',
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
  // Sedang mengompres foto — menahan tombol Simpan agar tidak ditekan sebelum
  // avatarFile siap (penyebab lain foto "hilang" tanpa error).
  const [preparing, setPreparing] = useState(false);
  // Detail kegagalan foto (nama/tipe/ukuran/pesan) — ditampilkan di layar
  // karena toast terlalu cepat hilang untuk dibaca/dilaporkan.
  const [avatarError, setAvatarError] = useState(null);
  // Editor atur posisi foto: URL gambar (JPEG ≤1024px hasil normalisasi)
  // yang sedang diatur, atau null bila editor tertutup. Info file disimpan
  // terpisah agar diagnostik gagal decode tetap bisa menyebut file aslinya.
  const [cropSrc, setCropSrc] = useState(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropFileInfo, setCropFileInfo] = useState(null);

  // Layout desktop KHUSUS admin (md+): kartu putih dua kolom + bar biru
  // disembunyikan karena judul sudah ada di topbar. String ekstra kosong
  // untuk pegawai & HP, jadi tampilan mereka tidak berubah sama sekali.
  const isPegawai = user?.role === "pegawai";
  const appBarWrap = isPegawai ? "" : "md:hidden";
  const formWrapExtra = isPegawai ? "" : " md:max-w-3xl";
  const cardExtra = isPegawai
    ? ""
    : " md:bg-white md:rounded-3xl md:border md:border-[rgba(31,41,55,0.08)] md:shadow-[0_1px_2px_rgba(0,0,0,0.05)] md:p-8 md:grid md:grid-cols-[200px_1fr] md:gap-10";
  const avatarExtra = isPegawai ? "" : " md:mb-0";
  const saveWrapExtra = isPegawai ? "" : " md:flex md:justify-end";
  const saveBtnExtra = isPegawai ? "" : " md:w-auto md:px-12";

  // Sinkron ulang saat user tiba (misal refresh langsung di halaman edit)
  useEffect(() => {
    if (!user) return;
    setForm({ full_name: user.full_name || "", email: user.email || "" });
    setAvatarUrl(user.avatar_url || null);
    setPreview((prev) => (avatarFile ? prev : (user.avatar_url || null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.avatar_url]);

  // Satu tempat untuk kegagalan foto: kotak diagnostik + toast yang sama.
  // (Toast biasa terlalu cepat hilang untuk dilaporkan, jadi detail teknis
  // ini juga disimpan di state agar terlihat di layar sampai ditutup.)
  const reportAvatarFailure = (info, err) => {
    setAvatarFile(null);
    setAvatarError({ ...info, pesan: err?.message || String(err) });
    toast.error(
      err?.message || "Foto tidak dapat dibaca. Coba pilih foto JPG/PNG lain."
    );
  };
  // Pakai helper kompresi bersama (src/lib/imageCompress.js), bukan rantai
  // FileReader → Image → toBlob sendiri. Versi lama tidak punya img.onerror:
  // bila gambar gagal di-decode (mis. HEIC iPhone di Chrome) rantainya berhenti
  // diam-diam, avatarFile tetap null, lalu simpan menampilkan "berhasil"
  // padahal foto tidak pernah terunggah.
  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // pilih file yang sama lagi harus tetap memicu onChange
    if (!file) return;

    if (!file.type?.startsWith("image/")) {
      toast.error("File harus berupa gambar (JPG, PNG, WebP, atau HEIC).");
      return;
    }
    // HEIC (foto iPhone) didukung lewat compressImage: iOS Safari mengonversi
    // sendiri, Chrome/Android memakai heic2any yang diunduh saat dibutuhkan.
    // Semua hasilnya JPEG kecil, jadi kuota Supabase tetap hemat.

    setPreparing(true);
    setAvatarError(null);
    try {
      // Normalisasi dulu (HEIC → JPEG, sisi terpanjang 1024px) agar editor
      // selalu mendapat gambar yang bisa di-decode browser; posisi & zoom
      // diatur pengguna di editor, hasil crop diolah di handleCropApply.
      // maxBytes selaras dengan batas bucket avatars (2 MB).
      const normalized = await compressImage(file, {
        maxSize: 1024,
        quality: 0.85,
        maxBytes: 2 * 1024 * 1024,
      });
      setCropFileInfo({
        nama: file.name,
        tipe: file.type || "(kosong)",
        ukuran: Math.round(file.size / 1024) + " KB",
      });
      setCropSrc(URL.createObjectURL(normalized));
      setCropOpen(true);
    } catch (err) {
      reportAvatarFailure({
        nama: file.name,
        tipe: file.type || "(kosong)",
        ukuran: Math.round(file.size / 1024) + " KB",
      }, err);
    } finally {
      setPreparing(false);
    }
  };

  // Hasil crop editor (JPEG 512×512) → kompres ke 256px seperti sebelumnya,
  // lalu masuk alur simpan yang lama (upload saat Simpan Perubahan ditekan).
  const handleCropApply = async (croppedFile) => {
    setCropOpen(false);
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    setPreparing(true);
    setAvatarError(null);
    try {
      const compressed = await compressImage(croppedFile, {
        maxSize: 256,
        quality: 0.82,
        maxBytes: 2 * 1024 * 1024,
      });
      setAvatarFile(compressed);
      setPreview(URL.createObjectURL(compressed));
    } catch (err) {
      reportAvatarFailure({
        nama: croppedFile.name,
        tipe: croppedFile.type || "(kosong)",
        ukuran: Math.round(croppedFile.size / 1024) + " KB",
      }, err);
    } finally {
      setPreparing(false);
    }
  };

  const handleCropClose = () => {
    setCropOpen(false);
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  };

  // Gambar gagal di-decode di editor (mis. file rusak): tutup editor,
  // tampilkan diagnostik seperti kegagalan kompresi sebelumnya.
  const handleCropImageError = () => {
    setCropOpen(false);
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    reportAvatarFailure(
      cropFileInfo || { nama: "(foto pilihan)", tipe: "(tidak dapat dibaca)", ukuran: "-" },
      new Error("Gambar tidak dapat dibuka di perangkat ini. Coba pilih foto JPG/PNG lain.")
    );
  };

  const uploadAvatar = async (file) => {
    // Validasi batas: bucket avatars hanya menerima JPEG/PNG/GIF/WebP.
    // Jangan kirim MIME HEIC/octet-stream mentah ke Storage.
    if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)) {
      throw new Error(`Format hasil foto (${file.type || "tidak diketahui"}) tidak didukung. Pilih JPEG/PNG atau coba konversi ulang.`);
    }
    // compressImage selalu menghasilkan JPEG, jadi ekstensi tetap "jpg"
    // apa pun nama aslinya (nama tanpa titik dulu menghasilkan ekstensi aneh).
    const fileName = `${user.id}/${Date.now()}.jpg`;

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
    // Jangan menampilkan "berhasil" bila foto yang dipilih belum selesai
    // diolah — itu yang membuat foto tampak tersimpan padahal tidak.
    if (preparing) {
      toast.warning("Foto masih diproses. Tunggu sebentar lalu simpan.");
      return;
    }
    setSaving(true);
    try {
      let finalAvatarUrl = avatarUrl;

      // Upload file ke storage dulu (kalau ada file baru)
      if (avatarFile) {
        setUploading(true);
        try {
          finalAvatarUrl = await uploadAvatar(avatarFile);
        } catch (upErr) {
          // Diagnostik upload: bedakan dari kegagalan kompresi.
          setAvatarError({
            nama: avatarFile.name,
            tipe: avatarFile.type || "(kosong)",
            ukuran: Math.round(avatarFile.size / 1024) + " KB",
            pesan: "Upload: " + (upErr?.message || String(upErr)),
          });
          throw upErr;
        } finally {
          setUploading(false);
        }
      }

      const updateData = { full_name: form.full_name.trim() };
      if (finalAvatarUrl) {
        updateData.avatar_url = finalAvatarUrl;
      }

      await updateMyProfile(user.id, updateData);

      await refreshUser();
      toast.success("Profil berhasil diperbarui");
      navigate(user?.role === "pegawai" ? "/employee/profile" : "/admin/profile");
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };

  const initials = user?.full_name?.charAt(0)?.toUpperCase() || "P";

  return (
    <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-24" style={{ background: T.bg, color: T.text }}>
      {/* ── HEADER — app bar biru ──
          Desktop admin: disembunyikan, judul "Edit Profil" sudah ada di topbar. */}
      <div className={appBarWrap}>
        <EmployeeAppBar title="Edit Profil" />
      </div>

      {/* Form */}
      <div className={"max-w-md mx-auto px-4 mt-6" + formWrapExtra}>
        <div className={cardExtra}>
        {/* Avatar */}
        <div className={"text-center mb-8" + avatarExtra}>
          <div
            className="relative w-24 h-24 mx-auto rounded-full p-[3px]"
            style={{ background: "linear-gradient(135deg, #2F8BF8, #1F74E0)" }}
          >
            <div
              className="w-full h-full rounded-full flex items-center justify-center text-3xl font-extrabold overflow-hidden"
              style={{ background: preview ? 'transparent' : T.iconBg }}
            >
              {preview ? (
                <img src={preview} alt="Avatar" className="w-full h-full object-cover" />
              ) : (
                <span style={{ color: '#2F8BF8' }}>{initials}</span>
              )}
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="avatar-upload" className="text-[11px] font-semibold cursor-pointer px-4 py-1.5 rounded-full inline-flex items-center gap-1.5"
              style={{ background: T.iconBg, color: '#2F8BF8', border: "1px solid rgba(47,139,248,0.2)" }}>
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
            <AvatarCropEditor
              open={cropOpen}
              imageUrl={cropSrc}
              onApply={handleCropApply}
              onClose={handleCropClose}
              onImageError={handleCropImageError}
            />
            <p className="text-[9px] mt-1.5" style={{ color: T.sub }}>
              Upload foto dari galeri atau kamera
            </p>

            {/* Diagnostik kegagalan foto — sengaja permanen di layar agar
                detailnya bisa dibaca & dilaporkan, bukan toast yang hilang. */}
            {avatarError && (
              <div className="mt-3 text-left rounded-xl p-3"
                style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)' }}>
                <p className="text-[10px] font-bold mb-1" style={{ color: '#B91C1C' }}>
                  Foto gagal diproses
                </p>
                <p className="text-[10px] leading-relaxed" style={{ color: '#7F1D1D' }}>
                  Nama: {avatarError.nama}<br />
                  Tipe: {avatarError.tipe}<br />
                  Ukuran: {avatarError.ukuran}<br />
                  Pesan: {avatarError.pesan}
                </p>
                <button type="button" onClick={() => setAvatarError(null)}
                  className="text-[10px] font-semibold mt-2 underline" style={{ color: '#B91C1C' }}>
                  Tutup
                </button>
              </div>
            )}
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
              className="w-full px-4 py-3.5 rounded-2xl text-sm font-medium outline-none transition-all duration-200 focus:ring-2 focus:ring-[#2F8BF8]/30"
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
          <div className={"pt-4" + saveWrapExtra}>
            <button
              type="submit"
              disabled={saving || preparing}
              className={"w-full py-3.5 rounded-2xl text-sm font-semibold text-pure-white transition-all duration-200 active:scale-[0.98]" + saveBtnExtra}
              style={{
                background: "linear-gradient(135deg, #2F8BF8, #1F74E0)",
                color: "#ffffff",
                boxShadow: "0 1px 2px rgba(47,139,248,0.12)",
                opacity: (saving || preparing) ? 0.7 : 1,
              }}
            >
              {(saving || preparing) ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  {preparing ? "Memproses foto..." : uploading ? "Mengunggah..." : "Menyimpan..."}
                </span>
              ) : (
                "Simpan Perubahan"
              )}
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>
  );
}
