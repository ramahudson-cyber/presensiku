import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { getMySchedules, getShiftScheduleByCode } from "../../services/attendanceService";
import { isFaceEnrolled } from "../../services/faceService";
import { getSetting } from "../../lib/settings";
import { getCurrentVersion } from "../../services/updateService";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { Camera } from "lucide-react";
import BottomSheet from "../../components/BottomSheet";
import {
  Info, MapPin, FileText, Users, Database, Eye,
  Pencil, MessageCircle, Smartphone,
} from "lucide-react";

// Sumber: public/version.json — ubah konstanta ini saat rilis agar footer,
// dialog "Tentang Aplikasi", dan versi live selalu sinkron.
const APP = {
  nama: "e-Hadir",
  tagline: "Aplikasi Absensi Digital",
  versi: "1.6.11",
  build: 22,
  web: "https://presensiku-beige.vercel.app",
};

// Light-mode tokens — per DESIGN.md
const T = {
  bg: '#F4F2FB',
  surface: '#FFFFFF',
  border: 'rgba(31,41,55,0.08)',
  div: '#F1F5F9',
  text: '#0F172A',
  textSec: '#475569',
  textMuted: '#94A3B8',
  sub: '#6B7280',
  shadow: '0 2px 4px rgba(0,0,0,0.04)',
  rowBg: 'rgba(15,23,42,0.02)',
  rowShadow: '0 1px 2px rgba(0,0,0,0.05)',
  iconBg: '#EEF6FF',
};

// Header hero — gradasi 4 stop dari DESIGN.md (Turquoise → Bright → Blue → Indigo)

// ── Lucide-compatible inline SVGs (stroke #2F8BF8) ──
const icons = {
  user:       <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
  atSign:     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 .6 2.2l1.6 1.6a4 4 0 0 1-2.8 1.2H17"/></svg>,
  idCard:     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>,
  building:   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>,
  edit:       <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5m-1.414-9.414a2 2 0 1 1 2.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>,
  shield:     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  bell:       <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>,
  globe:      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>,
  info:       <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
  logOut:     <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
  chevron:    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>,
  face:       <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8V5a2 2 0 0 1 2-2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M9.5 14.5a3.5 3.5 0 0 0 5 0"/></svg>,
};


// ── Card Header ──
const CardHeader = ({ title, subtitle }) => (
  <div className="flex items-center justify-between px-5 pt-5 pb-1">
    <div className="flex items-center gap-2.5">
      <span className="text-xs font-bold tracking-wide" style={{ color: T.text }}>{title}</span>
    </div>
    <span className="text-[10px] font-medium" style={{ color: T.sub }}>{subtitle}</span>
  </div>
);

// ── Info Row ──
// Layout vertikal: label + keterangan di atas, DATA di bawahnya — nilai
// panjang (mis. nama lengkap) melipat bebas tanpa menabrak label/terpotong.
const InfoRow = ({ icon, label, value, active = true }) => (
  <div
    className="flex items-start gap-3 rounded-xl px-4 py-3.5 transition-all duration-300 hover:translate-x-1"
    style={{
      background: active ? `linear-gradient(90deg, #2F8BF810, transparent)` : "transparent",
      borderLeft: `2px solid ${active ? "transparent" : "#2F8BF833"}`,
      opacity: active ? 1 : 0.5,
      boxShadow: T.rowShadow,
    }}
  >
    <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: T.iconBg }}>
      <div style={{ color: '#2F8BF8' }}>{icon}</div>
    </div>
    <div className="flex-1 min-w-0">
      <div className="text-sm font-semibold leading-tight" style={{ color: T.text }}>{label}</div>
      <div className="text-sm font-bold mt-1 break-words leading-snug" style={{ color: T.text }}>{value}</div>
    </div>
  </div>
);

// ── Menu Row ──
const MenuRow = ({ icon, title, desc, right, onClick }) => (
  <div
    className="flex items-center gap-3 rounded-xl px-4 py-3.5 transition-all duration-300 hover:translate-x-1 cursor-pointer"
    style={{ boxShadow: T.rowShadow }}
    onClick={onClick}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => e.key === 'Enter' && onClick?.()}
  >
    <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: T.iconBg }}>
      <div style={{ color: '#2F8BF8' }}>{icon}</div>
    </div>
    <div className="flex-1 min-w-0">
      <div className="text-sm font-semibold" style={{ color: T.text }}>{title}</div>
      <div className="text-[9px]" style={{ color: T.sub }}>{desc}</div>
    </div>
    {right || (
      <div className="shrink-0" style={{ color: T.textMuted }}>
        {icons.chevron}
      </div>
    )}
  </div>
);

// ── Card container ──
const Card = ({ children }) => (
  <div className="rounded-3xl relative overflow-hidden"
    style={{ background: T.surface, border: `1px solid ${T.border}`, boxShadow: T.shadow }}>
    {children}
  </div>
);

// ── Privacy sheet: seksi dengan ikon + judul + isi ──
const PrivacySection = ({ icon: Icon, title, children }) => (
  <div className="flex gap-3">
    <div className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ background: T.iconBg }}>
      <Icon size={15} strokeWidth={2} color="#2F8BF8" />
    </div>
    <div className="min-w-0 flex-1 pb-5">
      <div className="text-[12px] font-bold leading-snug mb-1" style={{ color: T.text }}>{title}</div>
      <div className="text-[11px] leading-relaxed" style={{ color: T.textSec }}>{children}</div>
    </div>
  </div>
);

// ── Kotak data terkumpul (dipakai di Kebijakan Privasi) ──
const DataItem = ({ icon: Icon, nama, isi }) => (
  <div className="flex items-start gap-2.5 py-2">
    <Icon size={14} strokeWidth={2} className="shrink-0 mt-0.5" color="#2F8BF8" />
    <div className="min-w-0">
      <span className="text-[11px] font-bold" style={{ color: T.text }}>{nama}</span>
      <p className="text-[11px] leading-relaxed" style={{ color: T.textSec }}>{isi}</p>
    </div>
  </div>
);

// ==============================
// EMPLOYEE PROFILE PAGE
// ==============================
export default function EmployeeProfile() {
  const { user } = useAuth();
  const isPegawai = user?.role === 'pegawai';
  const navigate = useNavigate();
  const location = useLocation();
  const [loggingOut, setLoggingOut] = useState(false);
  const [sheet, setSheet] = useState(null); // 'about' | 'privacy' | null
  // Shift hari ini dibaca dari jadwal di DB (bukan teks statis).
  const [todayShift, setTodayShift] = useState(null);
  // Face recognition: menu hanya tampil bila instansi mengaktifkannya.
  const [faceEnabled, setFaceEnabled] = useState(false);
  const [faceEnrolled, setFaceEnrolled] = useState(false);

  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    (async () => {
      const on = (await getSetting("face_recognition_enabled", "false")) === "true";
      if (cancelled) return;
      setFaceEnabled(on);
      if (!on) return;
      if (!cancelled) setFaceEnrolled(await isFaceEnrolled(user.id));
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Pola kembali yang sama dengan EmployeeAppBar: deep link / refresh
  // tidak punya riwayat internal → beranda pegawai, bukan keluar aplikasi.
  const handleBack = () => {
    if (location.key && location.key !== "default") return navigate(-1);
    navigate("/employee");
  };

  useEffect(() => {
    if (!user?.id) return undefined;
    const kick = setTimeout(async () => {
      try {
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
        const sched = (await getMySchedules(user.id, today, today))[0];
        if (!sched?.shift_code) return;
        const def = await getShiftScheduleByCode(sched.shift_code);
        setTodayShift(def ? { code: sched.shift_code, start: String(def.start_time).slice(0, 5), end: String(def.end_time).slice(0, 5) } : { code: sched.shift_code });
      } catch { /* shift opsional di header */ }
    }, 0);
    return () => clearTimeout(kick);
  }, [user?.id]);

  const avatarUrl = user?.avatar_url || user?.user_metadata?.avatar_url || null;
  const initial = user?.full_name?.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase() || '--';
  const unitKerja = user?.organization?.name || user?.department || '-';

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await supabase.auth.signOut();
      navigate('/login', { replace: true });
    } catch (err) {
      setLoggingOut(false);
      toast.error(toUserMessage(err, "Gagal keluar"));
    }
  };

  return (
    <div
      className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 flex flex-col"
      style={{ background: 'linear-gradient(180deg, #EEF1FB 0%, #F4F2FB 34%)', color: T.text }}
    >
      {/* Di jalur admin, main punya padding (p-3 / sm:p-4) sehingga halaman
          profil HP menjorok ke dalam; margin negatif ini membuatnya mentok
          ke tepi layar seperti di jalur pegawai (main p-0). */}
      <div className="md:hidden flex flex-col flex-1 -mx-3 sm:-mx-4">
      {/* ── HEADER FULL-BLEED — banner biru (DESIGN.md) + avatar menumpuk ── */}
      <div className="w-full">
        <div className="relative overflow-visible bg-white">

          {/* App bar di atas banner */}
          <div className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-3"
            style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}>
            <button type="button" onClick={handleBack} aria-label="Kembali"
              className="grid place-items-center rounded-full transition-transform active:scale-95"
              style={{ width: 36, height: 36, background: isPegawai ? 'none' : 'rgba(255,255,255,0.18)', border: isPegawai ? 'none' : '1px solid rgba(255,255,255,0.3)', color: '#fff' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 19l-7-7 7-7" /></svg>
            </button>
            <span className="text-[16px] font-bold tracking-tight" style={{ color: '#fff' }}>Profil</span>
            <span style={{ width: 36 }} aria-hidden="true" />
          </div>

          {/* Banner navy bergelombang */}
          <div className="relative overflow-hidden" style={{ height: 118 + 0 }}>
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg,#39C0DF 0%,#32ACFB 34%,#3F93FD 68%,#4A7CFB 100%)' }} />
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 392 118" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 96C60 60 120 40 196 46c76 6 130 30 196 8v64H0Z" fill="#2F8BF8" opacity=".28" />
              <path d="M0 112c70-30 140-44 208-34 68 10 122 22 184 6v34H0Z" fill="#39C0DF" opacity=".22" />
              <path d="M-20 40C50 8 120 -6 196 4c76 10 130 34 216 12" stroke="rgba(255,255,255,.18)" strokeWidth="2" fill="none" />
            </svg>
          </div>

          {/* Avatar menumpuk tepi banner */}
          <div className="absolute left-5 z-10" style={{ top: 72 }}>
            <div className="relative" style={{ width: 94, height: 94 }}>
              <div className="w-full h-full rounded-full overflow-hidden grid place-items-center bg-[#DCE3EC]"
                style={{ border: '4px solid #fff', boxShadow: '0 4px 14px -8px rgba(11,42,74,0.45)' }}>
                {avatarUrl ? (
                  <img src={avatarUrl} alt={`Foto profil ${user?.full_name || 'pengguna'}`} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[30px] font-bold" style={{ color: '#48586B', letterSpacing: '.02em' }}>{initial}</span>
                )}
              </div>
              <button type="button" onClick={() => navigate('/employee/profile/edit')}
                aria-label="Ubah foto profil"
                className="absolute grid place-items-center rounded-full active:scale-95 transition-transform"
                style={{ right: -2, bottom: 2, width: 32, height: 32, background: '#1976D2', border: '3px solid #fff' }}>
                <Camera size={14} color="#fff" />
              </button>
            </div>
          </div>

          {/* Identitas — baris jabatan/unit disembunyikan bila kosong atau
              sama dengan nama (mis. jabatan kosong tampil "-" sendirian dan
              nama instansi yang sama dengan nama tampil dua kali). */}
          <div className="px-5 pb-14" style={{ paddingTop: 58 }}>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-[22px] font-bold tracking-tight leading-tight" style={{ color: '#0F172A' }}>
                {user?.full_name || '-'}
              </h2>
            </div>

            {(user?.position || (unitKerja !== '-' && unitKerja !== user?.full_name)) && (
              <div className="mt-2">
                {user?.position && (
                  <p className="text-[13.5px] leading-relaxed">
                    <span className="font-semibold" style={{ color: '#1976D2' }}>{user.position}</span>
                  </p>
                )}

                {unitKerja !== '-' && unitKerja !== user?.full_name && (
                  <p className="text-[13.5px] leading-relaxed" style={{ color: '#475569' }}>{unitKerja}</p>
                )}
              </div>
            )}

            <p className="mt-1.5 text-[13px]" style={{ color: '#475569' }}>
              {todayShift
                ? <>Shift {todayShift.code}{todayShift.start ? ` (${todayShift.start} – ${todayShift.end})` : ''}</>
                : 'Tidak ada shift hari ini'}
            </p>
          </div>
        </div>
      </div>

      {/* ── BOTTOM SHEET — seluruh menu terbungkus panel putih menindih header ──
          Tindihan 46px menutup zona lengkungan sudut header (32px) agar tidak
          ada celah latar di kiri-kanan sudut sheet. */}
      <div className="relative z-10 w-full -mt-[46px] flex-1 flex flex-col">
        <div
          className="rounded-t-[28px] bg-white pt-2 pb-2 flex-1"
          style={{ boxShadow: '0 -1px 2px rgba(15,23,42,0.05), inset 0 1px 0 rgba(255,255,255,0.06)' }}
        >
          <div className="space-y-3.5 pt-1 pb-3">

        {/* ─── INFORMASI AKUN ─── */}
        <Card>
          <CardHeader title="Informasi Akun" subtitle={user?.role || 'Pegawai'} />
          <div className="px-1 pb-2 pt-0.5">
            <InfoRow icon={icons.user} label="Nama Lengkap"
              value={user?.full_name || '-'} active />
            <InfoRow icon={icons.atSign} label="Username"
              value={user?.username || user?.email?.split('@')[0] || '-'} active />
            <InfoRow icon={icons.idCard} label="Jabatan"
              value={user?.position || '-'} active />
            <InfoRow icon={icons.building} label="Unit Kerja"
              value={unitKerja} active={unitKerja !== '-'} />
          </div>
        </Card>

        {/* ─── PENGATURAN ─── */}
        <Card>
          <CardHeader title="Pengaturan" subtitle="Akun" />
          <div className="px-1 pb-2 pt-0.5">
            <MenuRow icon={icons.edit} title="Edit Profil"
              desc="Ubah foto, nama, dan informasi pribadi"
              onClick={() => navigate(user?.role === 'pegawai' ? '/employee/profile/edit' : '/admin/profile/edit')} />
            {/* Baris Notifikasi hanya untuk pegawai — halaman pengaturan
                notifikasi tidak ada untuk admin. */}
            {user?.role === 'pegawai' && (
              <MenuRow icon={icons.bell} title="Notifikasi"
                desc="Pengingat absen, pengumuman & lainnya"
                onClick={() => navigate('/employee/notification-settings')} />
            )}
            {faceEnabled && (
              <MenuRow icon={icons.face} title="Daftar Wajah"
                desc={faceEnrolled ? "Terdaftar — absen diverifikasi wajah" : "Belum terdaftar"}
                onClick={() => navigate("/employee/face-enrollment")} />
            )}
          </div>
        </Card>

        {/* ─── LAINNYA ─── */}
        <Card>
          <CardHeader title="Lainnya" subtitle="Sistem" />
          <div className="px-1 pb-2 pt-0.5">
            <MenuRow icon={icons.globe} title="Bahasa"
              desc="Bahasa tampilan aplikasi"
              right={<span className="text-[12px] font-medium" style={{ color: T.sub }}>Indonesia</span>} />
            <MenuRow icon={icons.info} title="Tentang Aplikasi"
              desc="Versi, syarat & ketentuan"
              onClick={() => setSheet('about')} />
            <MenuRow icon={icons.shield} title="Kebijakan Privasi"
              desc="Perlindungan data pribadi"
              onClick={() => setSheet('privacy')} />
          </div>
        </Card>

        {/* ─── LOGOUT ─── */}
        <Card>
          <div className="p-4">
            <button
              onClick={handleLogout}
              disabled={loggingOut}
              className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl text-sm font-semibold transition-all duration-200 hover:translate-x-1 active:scale-[0.98]"
              style={{
                background: 'rgba(251,113,133,0.08)',
                border: '1px solid rgba(251,113,133,0.15)',
                color: '#fb7185',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(251,113,133,0.15)';
                e.currentTarget.style.borderColor = 'rgba(251,113,133,0.3)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(251,113,133,0.08)';
                e.currentTarget.style.borderColor = 'rgba(251,113,133,0.15)';
              }}
            >
              {loggingOut ? (
                <div className="w-4 h-4 border-2 border-rose-300 border-t-transparent rounded-full animate-spin" />
              ) : (
                icons.logOut
              )}
              {loggingOut ? 'Keluar...' : 'Keluar dari Akun'}
            </button>
          </div>

          {/* Footer */}
          <button
            type="button"
            onClick={() => setSheet('about')}
            className="w-full border-t flex items-center justify-between px-5 py-3 transition-colors hover:bg-[rgba(47,139,248,0.03)]"
            style={{ borderColor: T.div }}
          >
            <span className="text-[9px] font-medium" style={{ color: T.sub }}>{APP.nama} v{APP.versi}</span>
            <span className="text-[9px] font-medium" style={{ color: T.sub }}>Build {APP.build}</span>
          </button>
        </Card>

          </div>
        </div>
      </div>
      </div>

      {/* ── DESKTOP: identitas searis + dua kolom konten ──
          Bagian ponsel di atas sengaja dibiarkan apa adanya. */}
      <div className="hidden md:block">
        <div className="mx-auto max-w-[1400px] px-6 lg:px-10 py-8">
          <div className="flex items-center gap-3 mb-6">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Kembali"
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 transition ${isPegawai ? '' : 'bg-white border hover:bg-[#EEF6FF]'} active:translate-y-px`}
              style={isPegawai ? undefined : { borderColor: T.border }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 19l-7-7 7-7" /></svg>
            </button>
            <div>
              <h2 className="text-[22px] font-extrabold tracking-tight" style={{ color: T.text }}>Profil saya</h2>
              <p className="text-sm" style={{ color: T.textSec }}>Informasi akun dan preferensi aplikasi</p>
            </div>
          </div>

          <section
            className="rounded-3xl bg-white border p-6 lg:p-7 flex flex-wrap items-center gap-6"
            style={{ borderColor: T.border, boxShadow: T.shadow }}
            aria-label="Identitas akun"
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt={`Foto profil ${user?.full_name || 'pengguna'}`} width="80" height="80"
                className="w-20 h-20 rounded-2xl object-cover" />
            ) : (
              <div className="w-20 h-20 rounded-2xl grid place-items-center text-[26px] font-extrabold"
                style={{ background: T.iconBg, color: '#154E9C' }} aria-hidden="true">
                {initial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[22px] font-extrabold tracking-tight truncate" style={{ color: T.text }}>
                {user?.full_name || '-'}
              </div>
              <div className="mt-2 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold"
                style={{ background: T.iconBg, color: '#154E9C' }}>
                {user?.role === 'pegawai' ? 'Pegawai' : user?.role || '-'}
              </div>
              <div className="mt-2 text-sm" style={{ color: T.textSec }}>Unit kerja {unitKerja}</div>
            </div>
            <button
              type="button"
              onClick={() => navigate(user?.role === 'pegawai' ? '/employee/profile/edit' : '/admin/profile/edit')}
              className="rounded-xl px-5 py-3 text-sm font-bold text-white transition hover:brightness-95 active:translate-y-px"
              style={{ background: '#1F74E0' }}
            >
              Edit profil
            </button>
          </section>

          <div className="grid gap-5 mt-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <section className="rounded-3xl bg-white border p-6" style={{ borderColor: T.border, boxShadow: T.shadow }}>
              <h3 className="text-base font-extrabold" style={{ color: T.text }}>Informasi akun</h3>
              <p className="text-sm mt-1" style={{ color: T.textSec }}>Data akun yang digunakan di seluruh aplikasi</p>
              <div className="mt-4">
                {[
                  [icons.user, 'Nama lengkap', user?.full_name || '-'],
                  [icons.atSign, 'Username', user?.username || user?.email?.split('@')[0] || '-'],
                  [icons.idCard, 'Jabatan', user?.position || '-'],
                  [icons.building, 'Unit kerja', unitKerja],
                ].map(([icon, label, value], index) => (
                  <div key={label} className="grid grid-cols-[40px_minmax(0,1fr)] gap-3.5 py-3.5"
                    style={{ borderTop: index === 0 ? 'none' : `1px solid ${T.div}` }}>
                    <div className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: T.iconBg, color: '#1F74E0' }}>
                      {icon}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold" style={{ color: T.textSec }}>{label}</div>
                      <div className="mt-1 text-[15px] font-bold break-words" style={{ color: T.text }}>{value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <div className="grid gap-5 content-start">
              <section className="rounded-3xl bg-white border p-6" style={{ borderColor: T.border, boxShadow: T.shadow }}>
                <h3 className="text-base font-extrabold" style={{ color: T.text }}>Pengaturan</h3>
                <div className="mt-3">
                  <button type="button" onClick={() => navigate(user?.role === 'pegawai' ? '/employee/profile/edit' : '/admin/profile/edit')}
                    className="w-full flex items-center gap-3.5 py-3.5 text-left rounded-xl hover:bg-[rgba(15,23,42,0.02)] active:translate-y-px transition">
                    <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: T.iconBg, color: '#1F74E0' }}>{icons.edit}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold" style={{ color: T.text }}>Edit profil</span>
                      <span className="block mt-0.5 text-xs" style={{ color: T.textSec }}>Ubah foto, nama, dan informasi pribadi</span>
                    </span>
                    <span style={{ color: T.textMuted }}>{icons.chevron}</span>
                  </button>
                  {/* Baris Notifikasi hanya untuk pegawai — halaman pengaturan
                      notifikasi tidak ada untuk admin. */}
                  {user?.role === 'pegawai' && (
                    <button type="button" onClick={() => navigate('/employee/notification-settings')}
                      className="w-full flex items-center gap-3.5 py-3.5 text-left rounded-xl hover:bg-[rgba(15,23,42,0.02)] active:translate-y-px transition"
                      style={{ borderTop: `1px solid ${T.div}` }}>
                      <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: T.iconBg, color: '#1F74E0' }}>{icons.bell}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold" style={{ color: T.text }}>Notifikasi</span>
                        <span className="block mt-0.5 text-xs" style={{ color: T.textSec }}>Pengingat absen, pengumuman & lainnya</span>
                      </span>
                      <span style={{ color: T.textMuted }}>{icons.chevron}</span>
                    </button>
                  )}
                </div>
              </section>

              <section className="rounded-3xl bg-white border p-6" style={{ borderColor: T.border, boxShadow: T.shadow }}>
                <h3 className="text-base font-extrabold" style={{ color: T.text }}>Lainnya</h3>
                <div className="mt-3">
                  <div className="flex items-center gap-3.5 py-3.5" aria-hidden="true">
                    <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: T.iconBg, color: '#1F74E0' }}>{icons.globe}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold" style={{ color: T.text }}>Bahasa</span>
                      <span className="block mt-0.5 text-xs" style={{ color: T.textSec }}>Bahasa tampilan aplikasi: Indonesia</span>
                    </span>
                    <span style={{ color: T.textMuted }}>{icons.chevron}</span>
                  </div>
                  <button type="button" onClick={() => setSheet('about')}
                    className="w-full flex items-center gap-3.5 py-3.5 text-left rounded-xl hover:bg-[rgba(15,23,42,0.02)] active:translate-y-px transition"
                    style={{ borderTop: `1px solid ${T.div}` }}>
                    <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: T.iconBg, color: '#1F74E0' }}>{icons.info}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold" style={{ color: T.text }}>Tentang aplikasi</span>
                      <span className="block mt-0.5 text-xs" style={{ color: T.textSec }}>Versi, syarat dan ketentuan</span>
                    </span>
                    <span style={{ color: T.textMuted }}>{icons.chevron}</span>
                  </button>
                  <button type="button" onClick={() => setSheet('privacy')}
                    className="w-full flex items-center gap-3.5 py-3.5 text-left rounded-xl hover:bg-[rgba(15,23,42,0.02)] active:translate-y-px transition"
                    style={{ borderTop: `1px solid ${T.div}` }}>
                    <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: T.iconBg, color: '#1F74E0' }}>{icons.shield}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold" style={{ color: T.text }}>Kebijakan privasi</span>
                      <span className="block mt-0.5 text-xs" style={{ color: T.textSec }}>Perlindungan data pribadi</span>
                    </span>
                    <span style={{ color: T.textMuted }}>{icons.chevron}</span>
                  </button>
                </div>
              </section>
              <p className="text-xs" style={{ color: T.textSec }}>{APP.nama} v{getCurrentVersion().version}</p>
            </div>
          </div>
        </div>
      </div>

      {/* ═══ SHEET: TENTANG APLIKASI ═══ */}
      <BottomSheet open={sheet === 'about'} onClose={() => setSheet(null)}
        title="Tentang Aplikasi" subtitle={`${APP.nama} — ${APP.tagline}`}
        bottomPad="calc(1rem + env(safe-area-inset-bottom, 0px))">
        <div className="pb-2">
          {/* Brand */}
          <div className="pb-4">
            <div className="text-[15px] font-extrabold tracking-tight" style={{ color: T.text }}>{APP.nama}</div>
            <div className="text-[10px]" style={{ color: T.sub }}>{APP.tagline} · Universal</div>
          </div>

          <p className="text-[11px] leading-relaxed pb-4" style={{ color: T.textSec }}>
            {APP.nama} membantu pencatatan kehadiran secara digital untuk instansi, kantor, dan
            organisasi apa pun: absensi mengikuti jadwal yang diatur admin, riwayat presensi
            tersimpan rapi, serta pengajuan izin, sakit, dan cuti tanpa kertas.
          </p>

          {/* Fitur */}
          <div className="text-[10px] font-bold uppercase tracking-wide pb-2" style={{ color: T.textMuted }}>
            Fitur utama
          </div>
          <div className="space-y-1.5 pb-4">
            {[
              ["Absensi sesuai jadwal shift", "Deteksi terlambat otomatis, toleransi diatur admin per instansi"],
              ["Riwayat & rekap kehadiran", "Semua presensi tercatat dan bisa dicek kapan saja"],
              ["Pengajuan izin, sakit & cuti", "Diajukan lewat aplikasi, divalidasi admin"],
            ].map(([judul, ket]) => (
              <div key={judul} className="flex items-start gap-2.5">
                <span className="mt-1 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: '#2F8BF8' }} />
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold" style={{ color: T.text }}>{judul}</span>
                  <p className="text-[10px] leading-snug" style={{ color: T.sub }}>{ket}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Syarat & Ketentuan */}
          <div className="text-[10px] font-bold uppercase tracking-wide pb-1.5" style={{ color: T.textMuted }}>
            Syarat & Ketentuan
          </div>
          <ol className="text-[11px] leading-relaxed list-decimal list-inside space-y-1.5 pb-4" style={{ color: T.textSec }}>
            <li>Absensi hanya dilakukan oleh pengguna yang bersangkutan, tidak boleh diwakilkan.</li>
            <li>Data kehadiran yang sudah terekam menjadi milik instansi masing-masing dan dapat diverifikasi admin.</li>
            <li>Perubahan jadwal shift dilakukan melalui admin sesuai kebijakan instansi masing-masing.</li>
            <li>Kegagalan sistem atau gangguan koneksi dilaporkan ke admin untuk dikoreksi manual.</li>
          </ol>

          <div className="rounded-2xl px-4 py-3 mb-2" style={{ background: T.iconBg }}>
            <p className="text-[10px] leading-relaxed" style={{ color: T.textSec }}>
              Versi terbaru tersedia lewat pembaruan aplikasi. Saran atau kendala teknis? Sampaikan melalui
              admin instansi Anda.
            </p>
            <a href={APP.web} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 mt-2 text-[11px] font-bold" style={{ color: '#2F8BF8' }}>
              {APP.web.replace('https://', '')}
            </a>
          </div>
          <p className="text-[9px] text-center pb-1" style={{ color: T.textMuted }}>
            © {new Date().getFullYear()} {APP.nama}. Dapat digunakan oleh instansi dan kantor mana pun.
          </p>
        </div>
      </BottomSheet>

      {/* ═══ SHEET: KEBIJAKAN PRIVASI ═══ */}
      <BottomSheet open={sheet === 'privacy'} onClose={() => setSheet(null)}
        title="Kebijakan Privasi" subtitle="Diperbarui September 2026"
        bottomPad="calc(1rem + env(safe-area-inset-bottom, 0px))">
        <div className="pb-2">
          <p className="text-[11px] leading-relaxed pb-4" style={{ color: T.textSec }}>
            {APP.nama} menghormati privasi setiap pengguna. Kebijakan ini menjelaskan data apa yang
            dikumpulkan aplikasi, bagaimana data digunakan, dan hak Anda atas data tersebut,
            sejalan dengan UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.
          </p>

          <PrivacySection icon={FileText} title="Data yang dikumpulkan">
            <DataItem icon={Users} nama="Identitas pengguna"
              isi="Nama, username, jabatan, dan instansi/unit kerja, untuk mengenali akun Anda." />
            <DataItem icon={Info} nama="Data kehadiran"
              isi="Waktu masuk/pulang, shift yang dijalankan, status tepat waktu/terlambat, serta pengajuan izin, sakit, dan cuti beserta lampirannya." />
            <DataItem icon={MapPin} nama="Lokasi perangkat"
              isi="Koordinat singkat saat absen, hanya untuk membuktikan Anda berada di lingkungan kerja. Lokasi tidak dilacak terus-menerus." />
            <DataItem icon={Smartphone} nama="Data perangkat"
              isi="Versi aplikasi dan tipe perangkat, untuk memperbaiki gangguan dan menghadirkan pembaruan." />
          </PrivacySection>

          <PrivacySection icon={Eye} title="Cara data digunakan">
            Data digunakan semata-mata untuk pencatatan kehadiran resmi, rekap kepegawaian,
            pengawasan jadwal shift oleh instansi masing-masing, dan peningkatan kualitas aplikasi.
            Data tidak dijual dan tidak dibagikan ke pihak ketiga di luar kebutuhan tersebut.
          </PrivacySection>

          <PrivacySection icon={Database} title="Penyimpanan & keamanan">
            Data disimpan pada basis data terenkripsi dengan akses terbatas: hanya admin dan
            pengelola unit di instansi Anda yang berwenang melihatnya. Zona waktu pencatatan
            mengikuti pengaturan instansi agar rekap kehadiran konsisten.
          </PrivacySection>

          <PrivacySection icon={Pencil} title="Hak Anda">
            Anda dapat melihat dan memperbaiki data profil melalui menu Edit Profil, serta meminta
            koreksi data kehadiran ke admin. Anda juga berhak meminta salinan atau penghapusan data
            pribadi sesuai ketentuan yang berlaku di instansi Anda.
          </PrivacySection>

          <PrivacySection icon={MessageCircle} title="Pertanyaan tentang privasi">
            Hubungi admin instansi Anda melalui kantor, atau kirim pesan lewat kanal pengaduan
            internal. Keluhan terkait penyalahgunaan data ditindaklanjuti sesuai prosedur yang berlaku.
          </PrivacySection>

          <div className="rounded-2xl px-4 py-3 mt-1 mb-2" style={{ background: T.iconBg }}>
            <p className="text-[10px] leading-relaxed" style={{ color: T.textSec }}>
              Dengan menggunakan {APP.nama}, Anda menyetujui kebijakan ini. Perubahan kebijakan akan
              diumumkan melalui aplikasi sebelum berlaku.
            </p>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
