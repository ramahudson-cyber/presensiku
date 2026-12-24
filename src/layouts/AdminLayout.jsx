import Sidebar from "../components/Sidebar";
import Header from "../components/Header";
import BottomNav from "../components/BottomNav";
import MockLocationOverlay from "../components/MockLocationOverlay";
import useMockLocationGuard from "../hooks/useMockLocationGuard";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { toast } from "react-toastify";
import { toUserMessage } from "../lib/userMessage";
import { LogOut } from "lucide-react";

function OrgSwitchBanner({ isAttendancePath }) {
  const { switchedOrg, switchBack } = useAuth();
  const navigate = useNavigate();
  if (!switchedOrg || isAttendancePath) return null;

  const handleBack = async () => {
    try {
      const result = await switchBack();
      toast.success(result?.message || "Kembali ke akses platform");
      navigate("/admin/organizations");
    } catch (err) {
      toast.error(toUserMessage(err));
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 bg-[#0F0214] text-[11px] sm:text-xs text-blue-200">
      <span className="inline-flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
        <b style={{ color: "#ffffff" }}>Mode Akses Instansi:</b> {switchedOrg.name}
      </span>
      <span className="text-blue-300/50">—</span>
      <span>semua data yang tampil & tersimpan mengarah ke instansi ini</span>
      <button
        onClick={handleBack}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors"
      >
        <LogOut size={11} /> Kembali ke Platform
      </button>
    </div>
  );
}

function AdminLayout() {
  const location = useLocation();
  const layoutRef = useRef(null);
  // Guard lokasi palsu dipasang di layout (induk /admin & /employee) supaya
  // berlaku untuk beranda pegawai DAN dashboard admin — sebelumnya hanya di
  // EmployeeDashboard, sehingga akun admin tidak pernah diperiksa.
  const { checking: mockChecking, isMocked, error: mockError, recheck: recheckMock } = useMockLocationGuard();
  // Drawer sidebar admin (di bawah xl): dibuka lewat hamburger di Header,
  // ditutup lewat tombol X / backdrop / pindah menu. Pegawai: selalu tertutup.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isEmployeePath = location.pathname === "/employee" || location.pathname.startsWith("/employee/");
  const isAttendancePath = location.pathname === "/employee/attendance" || location.pathname === "/admin/attendance";
  const isAdminPath = location.pathname.startsWith("/admin");

  // Reset scroll container ke paling atas setiap pindah halaman menu.
  // Yang di-scroll adalah div root layout ini (bukan window — lihat komentar
  // usePullToRefresh.js), dan ia tetap ter-mount antar route, sehingga tanpa
  // ini posisi scroll halaman sebelumnya "nyangkut" di halaman baru.
  useEffect(() => {
    if (layoutRef.current) layoutRef.current.scrollTop = 0;
    setSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div ref={layoutRef} className={`min-h-screen relative overflow-x-hidden transition-colors duration-500 ${isAdminPath ? "admin-light bg-[#2F8BF8]" : "bg-slate-50"}`}>
      {/* Admin = light ambient (soft violet-tinted canvas, DESIGN.md) */}
      <div className="fixed inset-0 pointer-events-none professional-ambient-bg hidden-only-admin"></div>
      <div className="fixed inset-0 pointer-events-none professional-grid-bg opacity-60 hidden-only-admin"></div>
      {/* Employee area — soft violet ambient (light) */}
      <div
        className="fixed inset-0 pointer-events-none hidden-only-employee"
        style={{
          background: "radial-gradient(circle at 22% 18%, rgba(47,139,248,0.10), transparent 34%), radial-gradient(circle at 86% 10%, rgba(57,192,223,0.06), transparent 30%), radial-gradient(circle at 70% 84%, rgba(74,124,251,0.05), transparent 34%)",
        }}
      ></div>
      <div className="fixed inset-0 professional-grid-bg opacity-45 pointer-events-none hidden-only-employee"></div>

      <Sidebar menuOpen={isAdminPath ? sidebarOpen : false} setMenuOpen={setSidebarOpen} />

      <OrgSwitchBanner isAttendancePath={isAttendancePath} />

      {/* Area konten admin: bg #F4F2FB (SAMA PERSIS dengan indikator menu
          aktif) + lekukan besar 35px di kiri atas & bawah, di atas
          background biru layout. Overlap -1px (ml 259px, bukan 260px)
          supaya area konten menempel rapat ke sidebar tanpa celah garis.
          Pegawai: tidak berubah (tetap 260px). */}
      <div className={`relative z-10 w-full min-h-screen flex flex-col min-w-0 ${isAdminPath ? "xl:w-[calc(100%-259px)] xl:ml-[259px] bg-[#F4F2FB] xl:rounded-tl-[35px] xl:rounded-bl-[35px]" : "xl:w-[calc(100%-260px)] xl:ml-[260px]"}`}>
        {!isEmployeePath && <Header onMenuClick={() => setSidebarOpen(true)} />}
        {/* Halaman pegawai mengatur layout & paddingnya sendiri (app bar biru
            wajib menempel tepi atas layar), jadi main tanpa padding.
            Halaman admin tetap memakai padding konten bawaan.
            pb admin = 68px tinggi bar bawah + 16px sela; bar admin tidak lagi
            punya FAB presensi, jadi tidak perlu 101px lagi. */}
        <main className={`flex-1 w-full min-w-0 overflow-x-hidden flex flex-col ${
          isEmployeePath
            ? "p-0"
            : "p-3 sm:p-4 md:p-5 lg:p-6 xl:p-8 pb-[calc(84px_+_env(safe-area-inset-bottom,0px))] md:pb-24"
        }`}>
          {/* Pembungkus Outlet harus relative: halaman pegawai memakai root
              `absolute top-0` (app bar biru wajib menempel tepi atas).
              Tanpa ini, top-0 mereka mengacu ke pembungkus konten layout
              (yang dimulai dari paling atas layar) sehingga di jalur /admin/*
              app bar biru tertutup Header admin yang sticky dan judul pertama
              terpotong setengah. Dengan relative di sini, top-0 = tepat di
              bawah Header (admin) atau di tepi atas konten (pegawai, tanpa
              Header dan main p-0 — tidak berubah). */}
          <div className="relative mx-auto max-w-[2000px] w-full flex-1 flex flex-col">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Bottom nav hanya di beranda pegawai (/employee). Halaman menu pegawai
          punya app bar sendiri dengan panah kembali, jadi bar bawah tidak
          diperlukan dan justru menutupi konten. */}
      <BottomNav hidden={isAttendancePath || (isEmployeePath && location.pathname !== "/employee")} />

      <MockLocationOverlay
        open={isMocked}
        checking={mockChecking}
        error={mockError}
        onRecheck={recheckMock}
      />
    </div>
  );
}

export default AdminLayout;