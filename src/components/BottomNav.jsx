import { NavLink } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getSetting } from "../lib/settings";
import {
  LayoutDashboard, CalendarDays,
  Users, History, FileText, Megaphone, Settings, MoreHorizontal,
  MessageSquareWarning, Wallet, ShieldAlert, Clock, MessageCircle,
  FingerprintPattern,
} from "lucide-react";
import { useState, useEffect } from "react";
import BottomSheet from "./BottomSheet";

export default function BottomNav({ hidden = false }) {
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const [payrollOn, setPayrollOn] = useState(false);
  const userRole = user?.role || "pegawai";

  // Modul Gaji (opsional per instansi) — selaras dengan Sidebar desktop:
  // menu hanya tampil bila payroll_enabled aktif untuk instansi ini.
  useEffect(() => {
    if (userRole === "pegawai") return;
    let cancelled = false;
    getSetting("payroll_enabled", "false").then((v) => {
      if (!cancelled) setPayrollOn(v === "true");
    });
    return () => { cancelled = true; };
  }, [userRole]);

  if (hidden) return null;

  // Pegawai: bar sederhana — Home · [Presensi FAB] · Jadwal.
  // Izin/Sakit, Riwayat, Profil, Slip Gaji, Notifikasi pindah ke grid menu
  // premium di EmployeeDashboard (di bawah card "Status hari ini").
  const pegawaiMenus = [
    { path: "/employee", label: "Home", icon: LayoutDashboard, end: true },
    { path: "/employee/schedule", label: "Jadwal", icon: CalendarDays },
  ];

  const pegawaiMore = [];

  const adminMain = [
    { path: "/admin", label: "Home", icon: LayoutDashboard, end: true },
    { path: "/admin/employees", label: "Pegawai", icon: Users },
    { path: "/admin/attendance-history", label: "Riwayat", icon: History },
  ];

  // Menu khusus admin instansi & platform (sama dengan guard route & Sidebar:
  // kepala_unit tidak diberi akses lembur/keamanan absensi).
  const canManageOvertime = ["super_admin", "admin", "admin_puskesmas"].includes(userRole);

  const adminMore = [
    { path: "/admin/schedules", label: "Jadwal Kerja", icon: CalendarDays },
    { path: "/admin/leave", label: "Izin, Sakit, Cuti", icon: FileText },
    { path: "/admin/sanggahan", label: "Koreksi Absensi", icon: MessageSquareWarning },
    ...(canManageOvertime
      ? [
          { path: "/admin/overtime", label: "Lembur", icon: Clock },
          { path: "/admin/keamanan-absensi", label: "Keamanan Absensi", icon: ShieldAlert },
        ]
      : []),
    ...(payrollOn ? [{ path: "/admin/payroll", label: "Gaji", icon: Wallet }] : []),
    { path: "/admin/announcements", label: "Pengumuman", icon: Megaphone },
    { path: "/admin/settings", label: "Pengaturan", icon: Settings },
  ];

  const mainMenus = userRole === "pegawai" ? pegawaiMenus : adminMain;
  const moreMenus = userRole === "pegawai" ? pegawaiMore : adminMore;
  // Admin tidak melakukan presensi — tidak ada tombol Presensi mengambang di
  // sisi admin (halaman /admin/attendance sudah tidak diakses dari menu).
  const centerPath = userRole === "pegawai" ? "/employee/attendance" : null;

  // The center action gets a real grid column. This keeps it centered even when
  // the left and right groups contain a different number of items.
  const moreLabel = userRole === "pegawai" ? "Menu" : "Lainnya";
  const navItems = moreMenus.length > 0
    ? [...mainMenus, { key: "more", label: moreLabel, icon: MoreHorizontal }]
    : mainMenus;
  const midIndex = Math.ceil(navItems.length / 2);
  const leftMenus = navItems.slice(0, midIndex);
  const rightMenus = navItems.slice(midIndex);

  const renderMenuItem = (item) => {
    const Icon = item.icon;

    if (item.key === "more") {
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-label="Buka menu lainnya"
          className="flex min-w-0 w-full h-full flex-col items-center justify-center gap-0.5 px-0.5 pt-2 text-slate-500 transition hover:text-[#3F6212] active:scale-[0.98]"
        >
          <span className="rounded-xl p-1">
            <Icon size={22} strokeWidth={2} />
          </span>
          <span className="max-w-full px-0.5 text-center text-[10px] font-medium leading-[1.1] break-words">
            {item.label}
          </span>
        </button>
      );
    }

    return (
      <NavLink
        key={item.path}
        to={item.path}
        end={item.end}
        className={({ isActive }) =>
          `flex min-w-0 w-full h-full flex-col items-center justify-center gap-0.5 px-0.5 pt-2 text-center transition active:scale-[0.98] ${
            isActive ? "text-[#3F6212]" : "text-slate-500"
          }`
        }
      >
        {({ isActive }) => (
          <>
            <span className={`rounded-xl p-1 transition-all relative ${isActive ? "bg-[#D6FF00]/15 scale-110" : ""}`}>
              <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
            </span>
            <span
              className={`max-w-full px-0.5 text-center text-[10px] leading-[1.1] break-words ${
                isActive ? "font-semibold" : "font-medium"
              }`}
            >
              {item.label}
            </span>
          </>
        )}
      </NavLink>
    );
  };

  // FAB presensi hanya untuk pegawai. Admin memakai bar tanpa kolom tengah.
  const hasCenter = !!centerPath;

  return (
    <>
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        {/* The middle column is reserved in flow; the floating action never steals a menu slot. */}
        {hasCenter && (
          <>
            <div className="absolute -top-5 left-1/2 z-20 -translate-x-1/2 text-center">
              <NavLink
                to={centerPath}
                aria-label="Buka presensi"
                className="hero-card-bg flex h-16 w-16 items-center justify-center rounded-full border-4 border-white text-3xl shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                style={{ background: "linear-gradient(135deg, #D6FF00, #B8E000)", color: "#0F172A" }}
              >
                <FingerprintPattern size={28} className="text-white" />
              </NavLink>
              <p className="mt-[5px] text-[10px] font-bold uppercase leading-none tracking-tight text-slate-600">
                Presensi
              </p>
            </div>

            <div className="absolute left-1/2 top-0 z-10 h-8 w-24 -translate-x-1/2 rounded-b-2xl bg-white/95" />
          </>
        )}

        <div
          className={`grid w-full items-stretch rounded-t-3xl border-t border-gray-100 px-2 shadow-[0_2px_4px_rgba(0,0,0,0.08)] sm:px-4 ${
            hasCenter
              ? "h-[85px] grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)]"
              : "h-[68px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          }`}
          style={{
            background: "linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(248, 250, 252, 0.99))",
            backdropFilter: "blur(20px)",
          }}
        >
          <div
            className="grid min-w-0"
            style={{ gridTemplateColumns: `repeat(${leftMenus.length}, minmax(0, 1fr))` }}
          >
            {leftMenus.map(renderMenuItem)}
          </div>

          {hasCenter && <div aria-hidden="true" />}

          <div
            className="grid min-w-0"
            style={{ gridTemplateColumns: `repeat(${rightMenus.length}, minmax(0, 1fr))` }}
          >
            {rightMenus.map(renderMenuItem)}
          </div>
        </div>
      </nav>

      <BottomSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Menu Lainnya">
        <div className="grid grid-cols-3 gap-3">
          {moreMenus.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-2 rounded-3xl p-4 text-center transition-all ${
                    isActive
                      ? "bg-[#D6FF00]/10 text-[#3F6212]"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`
                }
              >
                <span className="relative">
                  <Icon size={24} />
                </span>
                <span className="text-[10px] font-medium leading-tight">{item.label}</span>
              </NavLink>
            );
          })}

          {userRole !== "pegawai" && (
            <a
              href="https://wa.me/6287840407924"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMoreOpen(false)}
              aria-label="Hubungi kami via WhatsApp"
              className="flex flex-col items-center gap-2 rounded-3xl p-4 text-center transition-all bg-gray-100 text-gray-700 hover:bg-gray-200"
            >
              <MessageCircle size={24} />
              <span className="text-[10px] font-medium leading-tight">Hubungi kami</span>
            </a>
          )}
        </div>
      </BottomSheet>
    </>
  );
}
