import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import { getCurrentVersion } from "../services/updateService";
import { getUnreadAnnouncementCount } from "../services/announcementService";
import {
  LayoutDashboard, Users, CalendarCheck, CalendarDays,
  FileText, Megaphone, Settings,
  History, X, ClipboardList, Building2, Wallet, Bell, MessageSquareWarning, ShieldAlert, Clock, MessageCircle, MapPin
} from "lucide-react";
import { useState, useEffect, useRef } from "react";

export default function Sidebar({ menuOpen = false, setMenuOpen = () => {} }) {
  const { user, switchedOrg } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [payrollOn, setPayrollOn] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const userRole = user?.role || "pegawai";
  const isAdminSidebar = userRole !== "pegawai";

  // Indikator menu aktif (admin): satu pil + lengkungan cekung yang
  // meluncur mulus ke menu yang dipilih (transform, bukan top). Menu
  // sendiri transparan — yang bergerak hanya indikator ini.
  const navRef = useRef(null);
  const indicatorRef = useRef(null);
  const rafRef = useRef(null);
  const lastPathRef = useRef(null);

  const positionIndicator = (animate) => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator) return false;
    const link = nav.querySelector('a[aria-current="page"]');
    if (!link) { indicator.style.opacity = "0"; return false; }
    const wasHidden = indicator.style.opacity === "0";
    const doAnimate = animate && !wasHidden;
    if (!doAnimate) indicator.style.transition = "none";
    indicator.style.transform = `translateY(${link.offsetTop}px)`;
    indicator.style.height = `${link.offsetHeight}px`;
    indicator.style.opacity = "1";
    if (!doAnimate) {
      void indicator.offsetWidth;
      indicator.style.transition = "";
    }
    return doAnimate;
  };

  // Selama pil meluncur, teks menu yang sedang dilewati ikut jadi gelap
  // supaya tidak "hilang" (putih di atas pil terang).
  const startPassingTracker = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const step = () => {
      const indicator = indicatorRef.current;
      const nav = navRef.current;
      if (!indicator || !nav) return;
      const r = indicator.getBoundingClientRect();
      const midY = r.top + r.height / 2;
      nav.querySelectorAll("a").forEach((el) => {
        const er = el.getBoundingClientRect();
        el.classList.toggle("passing", midY >= er.top && midY < er.bottom && el.getAttribute("aria-current") !== "page");
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  // Berhenti melacak saat luncuran selesai.
  useEffect(() => {
    if (!isAdminSidebar) return;
    const indicator = indicatorRef.current;
    if (!indicator) return;
    const onEnd = (e) => {
      if (e.propertyName !== "transform") return;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      navRef.current?.querySelectorAll("a.passing").forEach((el) => el.classList.remove("passing"));
    };
    indicator.addEventListener("transitionend", onEnd);
    return () => indicator.removeEventListener("transitionend", onEnd);
  }, [isAdminSidebar]);

  // Pindah halaman (atau menu bertambah/berkurang) → posisikan ulang
  // indikator. Luncur hanya saat ganti halaman; saat buka pertama /
  // resize / menu berubah, langsung pasang tanpa animasi.
  useEffect(() => {
    if (!isAdminSidebar) return;
    const animate = lastPathRef.current !== null && lastPathRef.current !== location.pathname;
    lastPathRef.current = location.pathname;
    if (positionIndicator(animate)) startPassingTracker();
  }, [location.pathname, payrollOn, userRole, isAdminSidebar]);

  useEffect(() => {
    if (!isAdminSidebar) return;
    const onResize = () => positionIndicator(false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isAdminSidebar]);

  // Modul Gaji (opsional per instansi) — menu admin hanya bila aktif
  useEffect(() => {
    (async () => {
      try {
        setPayrollOn((await getSetting("payroll_enabled", "false")) === "true");
      } catch { /* default off */ }
    })();
  }, [userRole]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/");
  };

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event) => {
      if (accountRef.current && !accountRef.current.contains(event.target)) setAccountOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen]);

  const pegawaiMenus = [
    { path: "/employee/notifications", label: "Pengumuman", icon: Bell },
    { path: "/employee", label: "Dashboard", icon: LayoutDashboard, end: true },
    { path: "/employee/attendance", label: "Absensi", icon: CalendarCheck },
    { path: "/employee/schedule", label: "Jadwal Shift", icon: CalendarDays },
    { path: "/employee/leave", label: "Izin, Sakit, Cuti", icon: ClipboardList },
    { path: "/employee/sanggah", label: "Koreksi", icon: MessageSquareWarning },
    { path: "/employee/overtime", label: "Lembur", icon: Clock },
  ];

  // Menu khusus platform super_admin (Kelola Instansi)
  const superAdminMenus = [
    { path: "/admin/organizations", label: "Kelola Instansi", icon: Building2 },
  ];

  const adminMenus = [
    { path: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
    { path: "/admin/employees", label: "Pegawai", icon: Users },
    // Tidak ada menu "Absensi" di sisi admin: admin mengelola, bukan
    // melakukan presensi. Pemantauan kehadiran lewat Riwayat Absensi.
    { path: "/admin/attendance-history", label: "Riwayat Absensi", icon: History },
    { path: "/admin/field-attendance", label: "Absensi Luar", icon: MapPin },
    // Pantauan kecurangan: hanya admin instansi & platform admin (sesuai RLS
    // attendance_security_events — kepala_unit tidak diberi akses).
    ...(["super_admin", "admin", "admin_puskesmas"].includes(userRole)
      ? [{ path: "/admin/keamanan-absensi", label: "Keamanan Absensi", icon: ShieldAlert }]
      : []),
    { path: "/admin/schedules", label: "Jadwal Kerja", icon: CalendarDays },
    { path: "/admin/leave", label: "Izin, Sakit, Cuti", icon: FileText },
    { path: "/admin/sanggahan", label: "Koreksi Absensi", icon: MessageSquareWarning },
    { path: "/admin/overtime", label: "Lembur", icon: Clock },
    ...(payrollOn ? [{ path: "/admin/payroll", label: "Gaji", icon: Wallet }] : []),
    { path: "/admin/announcements", label: "Pengumuman", icon: Megaphone },
    ...(userRole === "super_admin" ? superAdminMenus : []),
    { path: "/admin/settings", label: "Pengaturan", icon: Settings },
  ];

  const menus = userRole === "pegawai" ? pegawaiMenus : adminMenus;

  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (user?.role !== "pegawai") return;
    let cancelled = false;
    const fetchUnread = async () => {
      try {
        const unread = await getUnreadAnnouncementCount(user.id);
        if (!cancelled) setUnreadCount(unread);
      } catch { /* silent */ }
    };
    fetchUnread();
    // 5 menit (dulu 1 menit). Realtime pengumuman sudah menangani pembaruan
    // instan, jadi polling ini hanya jaring pengaman.
    const id = setInterval(fetchUnread, 300000);
    window.addEventListener("ehadir:unread-changed", fetchUnread);
    return () => { cancelled = true; clearInterval(id); window.removeEventListener("ehadir:unread-changed", fetchUnread); };
  }, [user?.id, user?.role]);

  return (
    <>
      {/* Backdrop drawer (admin, di bawah xl): ketuk untuk menutup. */}
      {menuOpen && isAdminSidebar && (
        <div className="fixed inset-0 bg-black/50 z-30 xl:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}
      <aside
        className={`fixed top-0 left-0 h-full w-[260px] sidebar-gradient flex flex-col z-40 shadow-2xl shadow-blue-950/20 transition-transform duration-300
        ${isAdminSidebar ? "overflow-y-auto overflow-x-hidden" : ""}
        ${menuOpen ? "translate-x-0" : "-translate-x-full xl:translate-x-0"}`}
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        {/* Close button (mobile only) */}
        <div className="flex justify-end px-4 pt-3 xl:hidden">
          <button onClick={() => setMenuOpen(false)} className="border-gradient bg-transparent text-pure-white rounded-lg transition">
            <X size={18} />
          </button>
        </div>

        {/* Brand — admin: logo pin e-Hadir utuh versi putih (pin "e" +
            "-Hadir" + centang) di atas sidebar biru. Pegawai: tetap
            seperti sebelumnya. */}
        {userRole === "pegawai" ? (
          <div className="flex items-center gap-2.5 px-4 pt-4 pb-1">
            <div className="w-8 h-8 rounded-[9px] bg-white grid place-items-center text-[#2F8BF8] font-extrabold text-sm shrink-0 shadow-sm ring-1 ring-black/5">e</div>
            <div className="text-[18px] font-extrabold text-pure-white tracking-tight leading-none">e-Hadir</div>
          </div>
        ) : (
          <div className="flex items-center px-4 pt-4 pb-1">
            <svg className="block w-[150px] h-auto shrink-0" viewBox="0 0 820 260" role="img" aria-label="e-Hadir" xmlns="http://www.w3.org/2000/svg">
              <g fill="#ffffff">
                <path fillRule="evenodd" d="M 102 68 C 60 68, 30 98, 30 139 C 30 176, 61 213, 102 246 C 138 217, 167 183, 173 149 L 124 149 C 120 156, 112 160, 102 160 C 86 160, 74 150, 73 136 L 174 136 C 173 96, 143 68, 102 68 Z M 74 119 C 77 104, 88 95, 102 95 C 116 95, 127 104, 130 119 Z" />
                <rect x="193" y="139" width="44" height="21" rx="1.5" />
                <path d="M 260 72 H 294 V 122 H 346 V 72 H 380 V 194 H 346 V 150 H 294 V 194 H 260 Z" />
                <path fillRule="evenodd" d="M 442 99 C 472 99, 491 116, 491 146 V 194 H 460 V 182 C 453 191, 442 196, 428 196 C 405 196, 391 182, 391 163 C 391 142, 408 131, 439 131 H 459 V 128 C 459 119, 452 114, 439 114 C 427 114, 417 118, 409 124 L 397 107 C 409 101, 424 99, 442 99 Z M 437 175 C 450 175, 459 168, 459 158 V 150 H 441 C 427 150, 421 154, 421 162 C 421 170, 427 175, 437 175 Z" />
                <path fillRule="evenodd" d="M 573 66 H 605 V 194 H 574 V 182 C 567 191, 556 196, 543 196 C 517 196, 500 176, 500 147 C 500 118, 517 99, 543 99 C 556 99, 566 104, 573 112 Z M 553 171 C 566 171, 574 161, 574 147 C 574 133, 566 124, 553 124 C 540 124, 532 133, 532 147 C 532 161, 540 171, 553 171 Z" />
                <rect x="625" y="101" width="32" height="93" rx="1" />
                <path d="M 677 101 H 708 V 117 C 714 105, 725 99, 739 99 C 744 99, 748 100, 751 101 V 129 C 747 128, 742 127, 736 127 C 718 127, 709 137, 709 156 V 194 H 677 Z" />
                <path d="M 615 70 C 619 66, 625 66, 629 70 L 641 81 C 654 64, 672 49, 691 41 C 695 39, 699 42, 697 46 C 679 60, 661 78, 646 97 C 643 101, 638 101, 635 97 L 615 77 C 612 74, 612 72, 615 70 Z" />
              </g>
              <g fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round">
                <path d="M 617 44 C 629 33, 648 33, 660 44" />
                <path d="M 626 54 C 633 48, 644 48, 651 54" />
              </g>
            </svg>
          </div>
        )}

        {/* User Info: avatar membuka menu Profil / Logout */}
        <div className="relative mx-3 mt-2 mb-3 px-3 py-2.5" ref={accountRef}>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setAccountOpen((open) => !open)} aria-label="Buka menu akun" aria-haspopup="menu" aria-expanded={accountOpen}
              className="shrink-0 cursor-pointer rounded-full outline-none transition-all duration-200 active:scale-95 hover:ring-2 hover:ring-white/30 focus-visible:ring-2 focus-visible:ring-white/40">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-electric-violet to-deep-indigo flex items-center justify-center text-xs font-bold shrink-0 text-pure-white overflow-hidden">
                {user?.avatar_url || user?.user_metadata?.avatar_url ? (
                  <img src={user?.avatar_url || user?.user_metadata?.avatar_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  user?.full_name?.charAt(0) || user?.username?.charAt(0) || "U"
                )}
              </div>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate text-pure-white">{user?.full_name || user?.username || "User"}</p>
              <p className="text-[10px] text-slate-mist capitalize">{userRole === "admin_puskesmas" ? "admin" : userRole.replace("_", " ")}</p>
              {switchedOrg && (
                <p className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-green-300 bg-green-400/10 border border-green-400/30 rounded-full px-2 py-0.5 max-w-full">
                  <span className="w-1 h-1 rounded-full bg-green-400 animate-pulse shrink-0" />
                  <span className="truncate">MODE: {switchedOrg.name}</span>
                </p>
              )}
            </div>
          </div>
          {accountOpen && (
            <div role="menu" aria-label="Menu akun" className="absolute left-5 right-5 top-full z-50 mt-2 rounded-2xl border border-slate-200 bg-white py-1.5 shadow-xl">
              <NavLink
                role="menuitem"
                to={userRole === "pegawai" ? "/employee/profile" : "/admin/profile"}
                onClick={() => { setAccountOpen(false); setMenuOpen(false); }}
                className="block px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Profil
              </NavLink>
              <button
                role="menuitem"
                type="button"
                onClick={() => { setAccountOpen(false); handleLogout(); }}
                className="block w-full px-4 py-2.5 text-left text-sm font-semibold text-rose-600 hover:bg-rose-50"
              >
                Logout
              </button>
            </div>
          )}
        </div>

        {/* Menu — admin: padding kanan 0 agar indikator aktif menempel
            ke tepi sidebar; scroll pindah ke aside supaya lengkungan
            cekung indikator tidak terpotong. Pegawai: tidak berubah. */}
        <nav ref={navRef} className={isAdminSidebar ? "flex-1 pl-3 pr-0 py-4 space-y-1 relative" : "flex-1 px-3 py-4 space-y-1 overflow-y-auto"}>
          {isAdminSidebar && (
            <div ref={indicatorRef} className="sidebar-indicator" style={{ opacity: 0 }} aria-hidden="true" />
          )}
          <p className="text-[11px] font-bold text-slate-mist/60 px-3 mb-2">Menu Utama</p>
          {menus.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.end}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isAdminSidebar
                    // Admin: tanpa background sendiri — background +
                    // lengkungan disediakan indikator yang meluncur.
                    // Teks aktif gelap diatur di CSS (aria-current).
                    ? "relative flex items-center gap-3 px-3 py-3 text-sm transition-colors"
                    : `flex items-center gap-3 px-3 py-3 rounded-xl transition-all text-sm ${
                        isActive
                          ? "border-gradient bg-transparent text-white font-semibold"
                          : "hover:bg-white/10"
                      }`
                }
              >
                <Icon size={18} className="shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.label === "Pengumuman" && unreadCount > 0 && (
                  <span className="text-[9px] font-bold bg-rose-400 text-white rounded-full px-1.5 py-0.5 min-w-[18px] text-center leading-tight">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}

          {userRole !== "pegawai" && (
            <a
              href="https://wa.me/6287840407924"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Hubungi kami via WhatsApp"
              title="Hubungi kami via WhatsApp"
              className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
            >
              <MessageCircle size={18} className="shrink-0" />
              <span className="flex-1">Hubungi kami</span>
            </a>
          )}
        </nav>

        {/* Versi aplikasi */}
        <div className="p-3 border-t border-white/10" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <p className="text-[9px] text-slate-mist/40 text-center select-none">v{getCurrentVersion().version}</p>
        </div>
      </aside>
    </>
  );
}

