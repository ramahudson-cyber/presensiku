import { Bell } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

/* Topbar putih ala dashboard — mentok ke atas, tanpa lengkungan.
   Tampil di semua halaman admin (termasuk dashboard). */
const PAGES = {
  "/admin": { title: "Dashboard" },
  "/admin/employees": { title: "Pegawai" },
  "/admin/attendance-history": { title: "Riwayat Absensi" },
  "/admin/schedules": { title: "Jadwal Kerja" },
  "/admin/leave": { title: "Izin, Sakit, Cuti" },
  "/admin/announcements": { title: "Pengumuman" },
  "/admin/organizations": { title: "Kelola Instansi" },
  "/admin/settings": { title: "Pengaturan" },
  "/admin/overtime": { title: "Kelola Lembur" },
  "/admin/sanggahan": { title: "Koreksi Absensi" },
  "/admin/keamanan-absensi": { title: "Keamanan Absensi" },
  "/admin/payroll": { title: "Gaji" },
};

function Header() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const page = PAGES[location.pathname] || { title: "e-Hadir" };
  const [now, setNow] = useState(() => new Date());

  // Jam tampil saja (WITA) — tick per detik dari jam perangkat.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const witaTime = () => now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Makassar" });
  const witaDate = () => now.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Makassar" });
  const userInitial = user?.full_name?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "S";

  return (
    <div className="sticky top-0 z-20 bg-white border-b border-[rgba(31,41,55,0.08)] px-3 sm:px-4 md:px-5 lg:px-6 xl:px-8 py-4 flex items-center gap-3" style={{ paddingTop: "calc(env(safe-area-inset-top) + 1rem)" }}>
      <div className="min-w-0 flex-1">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">{page.title}</h1>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{witaDate()} &middot; {witaTime()} WITA</p>
      </div>
      <button onClick={() => navigate("/admin/announcements")} className="relative w-11 h-11 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center hover:bg-slate-100 active:scale-95 transition-all shrink-0" aria-label="Pengumuman">
        <Bell size={18} className="text-slate-700" />
      </button>
      <div className="w-11 h-11 rounded-full bg-slate-900 flex items-center justify-center text-white text-base font-bold shrink-0" aria-hidden="true">{userInitial}</div>
    </div>
  );
}

export default Header;
