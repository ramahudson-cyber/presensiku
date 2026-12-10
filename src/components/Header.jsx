import { Bell, ChevronDown, LogOut, Menu, Settings, User } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { signOut } from "../services/authService";

/* Topbar putih ala dashboard — mentok ke atas, tanpa lengkungan.
   Tampil di semua halaman admin (termasuk dashboard). Foto admin di
   kanan dengan panah bawah membuka menu akun ala dashboard production:
   Profil, Pengaturan, Keluar. */
const PAGES = {
  "/admin": { title: "Dashboard" },
  "/admin/employees": { title: "Pegawai" },
  "/admin/attendance-history": { title: "Riwayat Absensi" },
  "/admin/field-attendance": { title: "Absensi Luar" },
  "/admin/schedules": { title: "Jadwal Kerja" },
  "/admin/leave": { title: "Izin, Sakit, Cuti" },
  "/admin/announcements": { title: "Pengumuman" },
  "/admin/organizations": { title: "Kelola Instansi" },
  "/admin/settings": { title: "Pengaturan" },
  "/admin/overtime": { title: "Kelola Lembur" },
  "/admin/sanggahan": { title: "Koreksi Absensi" },
  "/admin/keamanan-absensi": { title: "Keamanan Absensi" },
  "/admin/payroll": { title: "Gaji" },
  "/admin/profile": { title: "Profil Saya" },
  "/admin/profile/edit": { title: "Edit Profil" },
};

function Header({ onMenuClick }) {
  const { user } = useAuth();
  const userRole = user?.role || "pegawai";
  const navigate = useNavigate();
  const location = useLocation();
  const page = PAGES[location.pathname] || { title: "e-Hadir" };
  const [now, setNow] = useState(() => new Date());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Jam tampil saja (WITA) — tick per detik dari jam perangkat.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Tutup menu akun saat klik di luar atau tekan Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  const witaTime = () => now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Makassar" });
  const witaDate = () => now.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Makassar" });
  // Tanggal pendek untuk layar HP — format panjang meluber ke 2 baris.
  const witaDateShort = () => now.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Makassar" });
  const userInitial = user?.full_name?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "S";
  const avatarUrl = user?.avatar_url || user?.user_metadata?.avatar_url;
  const displayName = user?.full_name || user?.username || "User";
  const displayRole = userRole === "admin_puskesmas" ? "admin" : userRole.replace("_", " ");

  const go = (to) => { setMenuOpen(false); navigate(to); };
  const handleLogout = async () => {
    setMenuOpen(false);
    await signOut();
    navigate("/");
  };

  return (
    <div className="sticky top-0 z-20 bg-white border-b border-[rgba(31,41,55,0.08)] px-3 sm:px-4 md:px-5 lg:px-6 xl:px-8 py-4 flex items-center gap-3 xl:rounded-tl-[35px]" style={{ paddingTop: "calc(env(safe-area-inset-top) + 1rem)" }}>
      {/* Hamburger (di bawah xl): membuka sidebar sebagai drawer. */}
      {onMenuClick && (
        <button onClick={onMenuClick} className="xl:hidden w-11 h-11 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center hover:bg-slate-100 active:scale-95 transition-all shrink-0" aria-label="Buka menu">
          <Menu size={18} className="text-slate-700" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">{page.title}</h1>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums whitespace-nowrap truncate">
          <span className="hidden sm:inline">{witaDate()} &middot; {witaTime()} WITA</span>
          <span className="sm:hidden">{witaDateShort()} &middot; {witaTime()} WITA</span>
        </p>
      </div>
      {/* Lonceng admin membuka halaman Pengumuman (kelola), bukan kotak masuk —
          kotak masuk pengumuman hanya untuk pegawai, jadi tidak ada badge
          belum-dibaca di sini. */}
      <button onClick={() => navigate("/admin/announcements")} className="relative w-11 h-11 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center hover:bg-slate-100 active:scale-95 transition-all shrink-0" aria-label="Pengumuman">
        <Bell size={18} className="text-slate-700" />
      </button>
      {/* Foto admin + panah bawah: menu akun */}
      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Buka menu akun"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="flex items-center gap-1 rounded-full p-1 hover:bg-slate-100 active:scale-95 transition-all outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
        >
          <span className="w-11 h-11 rounded-full bg-slate-900 flex items-center justify-center text-white text-base font-bold overflow-hidden shrink-0" aria-hidden="true">
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              userInitial
            )}
          </span>
          <ChevronDown size={16} className={`text-slate-500 transition-transform duration-200 ${menuOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {menuOpen && (
          <div role="menu" aria-label="Menu akun" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-200 bg-white py-1.5 shadow-xl">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
              <span className="w-10 h-10 rounded-full bg-slate-900 flex items-center justify-center text-white text-sm font-bold overflow-hidden shrink-0" aria-hidden="true">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  userInitial
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900 truncate">{displayName}</span>
                <span className="block text-xs text-slate-500 truncate capitalize">{displayRole}</span>
              </span>
            </div>
            <button role="menuitem" type="button" onClick={() => go("/admin/profile")} className="flex w-full items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 text-left">
              <User size={16} className="text-slate-500" /> Profil Saya
            </button>
            <button role="menuitem" type="button" onClick={() => go("/admin/settings")} className="flex w-full items-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 text-left">
              <Settings size={16} className="text-slate-500" /> Pengaturan
            </button>
            <div className="my-1.5 border-t border-slate-100" />
            <button role="menuitem" type="button" onClick={handleLogout} className="flex w-full items-center gap-3 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 text-left">
              <LogOut size={16} /> Keluar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default Header;
