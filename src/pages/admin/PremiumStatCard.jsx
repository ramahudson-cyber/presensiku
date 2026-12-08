import { ArrowUp, ArrowDown } from "lucide-react";
import Skeleton from "../../components/Skeleton";

const PhotoStack = ({ users = [], max = 4 }) => {
  if (!users || users.length === 0) {
    return <div className="flex flex-row-reverse items-center flex-shrink-0"></div>;
  }

  const visibleUsers = users.slice(0, max);
  const remainingCount = users.length - max;

  const colors = ["rose", "emerald", "amber", "sky", "violet", "pink", "teal", "orange", "indigo", "lime"];
  const getColor = (char) => `p-${colors[((char?.charCodeAt(0) || 0) - 65) % colors.length]}`;

  return (
    <div className="flex flex-row-reverse items-center flex-shrink-0">
      {visibleUsers.map((u, i) => (
        <div key={u.id || i} className={`item w-8 h-8 rounded-full flex items-center justify-center font-semibold text-xs text-white border-2 border-white -ml-2 shadow-[0_1px_2px_rgba(0,0,0,0.08)] flex-shrink-0 overflow-hidden ${u.avatar_url ? "bg-white/10" : getColor(u.full_name?.charAt(0))}`}>
          {u.avatar_url ? (
            <img src={u.avatar_url} alt={u.full_name || "Pegawai"} className="w-full h-full object-cover" />
          ) : (
            u.full_name?.charAt(0)?.toUpperCase() || 'P'
          )}
        </div>
      ))}
      {remainingCount > 0 && (
        <div className="more w-8 h-8 rounded-full flex items-center justify-center font-semibold text-xs text-slate-500 bg-slate-100 border-2 border-white -ml-2 flex-shrink-0">
          +{remainingCount}
        </div>
      )}
    </div>
  );
};

// Kartu statistik dashboard admin — clean, sesuai DESIGN.md & preview v5:
// label sentence case + titik warna, angka besar, tanpa chip gradien.
export function PremiumStatCard({ title, sub, value, users, trendValue, trendDirection, loading, onClick }) {
  const meta = {
    "Total pegawai": { dot: "#2F8BF8", note: `${value || 0} akun terdaftar` },
    "Hadir hari ini": { dot: "#10B981", note: value > 0 ? `${value} sudah check-in` : "Menunggu presensi pertama" },
    "Terlambat": { dot: "#EA580C", note: value > 0 ? `${value} terlambat` : "Tidak ada yang terlambat" },
    "Izin / Sakit": { dot: "#F59E0B", note: value > 0 ? `${value} perlu dipantau` : "Semua aman" },
    "Alpha": { dot: "#EF4444", note: value > 0 ? `${value} tanpa keterangan` : "Tidak ada alpha" },
  }[title] || { dot: "#2F8BF8", note: sub };
  let trendIcon = null;
  let trendClass = 'bg-slate-100 text-slate-500 border-slate-200';
  if (trendDirection === 'up') {
    trendIcon = <ArrowUp size={10} />;
    trendClass = 'bg-emerald-50 text-emerald-600 border-emerald-200';
  } else if (trendDirection === 'down') {
    trendIcon = <ArrowDown size={10} />;
    trendClass = 'bg-rose-50 text-rose-600 border-rose-200';
  }

  if (loading) {
    return <div className="min-h-[178px] rounded-[24px] border border-[rgba(31,41,55,0.08)] bg-white p-5 shadow-[0_4px_16px_rgba(15,23,42,0.06)]">
      <Skeleton width={120} height={12} />
      <Skeleton width={64} height={12} style={{ marginTop: 8 }} />
      <Skeleton width={64} height={44} style={{ marginTop: 20 }} />
      <Skeleton width="100%" height={16} style={{ marginTop: 16 }} />
    </div>;
  }

  const clickable = typeof onClick === "function";
  const handleKeyDown = (e) => {
    if (!clickable) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); }
  };

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Lihat daftar ${title.toLowerCase()}` : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={handleKeyDown}
      className={`relative min-h-[178px] rounded-[24px] border border-[rgba(31,41,55,0.08)] bg-white p-5 shadow-[0_4px_16px_rgba(15,23,42,0.06)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#2F8BF8]/30 hover:shadow-[0_10px_24px_rgba(15,23,42,0.10)] font-['Inter',ui-sans-serif,system-ui] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F8BF8] focus-visible:ring-offset-2 ${clickable ? "cursor-pointer" : ""}`}
    >
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.dot }} aria-hidden="true" />
        <div className="text-xs font-bold text-slate-900">{title}</div>
      </div>
      <div className="text-xs text-slate-500 mt-1 font-semibold">{sub}</div>
      <div className="mt-5 flex items-end gap-2">
        <div className="text-5xl font-black leading-none tracking-tight text-slate-900">{value}</div>
        <div className="text-xs text-slate-500 mb-1.5 font-bold">{title === "Total pegawai" ? "pegawai" : "hari ini"}</div>
      </div>
      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
        {users?.length > 0 ? <PhotoStack users={users} /> : <span className="text-xs font-medium text-slate-500">{meta.note}</span>}
        {users?.length > 0
          ? <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 whitespace-nowrap">{meta.note}</span>
          : (trendValue && <div className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border ${trendClass}`}>{trendIcon}{trendValue}</div>)}
      </div>
    </div>
  );
}
