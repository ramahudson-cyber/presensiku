import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { getServerTime, getProfilesBasic, getAttendanceForDates, getSchedulesInRange, getShiftSchedules, getWeeklyAttendance } from "../../services/attendanceService";
import { getActiveAnnouncements } from "../../services/announcementService";
import { useAuth } from "../../context/AuthContext";
import { PremiumStatCard } from "./PremiumStatCard";
import { isShiftEnded, getMondayFirstDayOfWeek } from "../../lib/shiftTime";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import BottomSheet from "../../components/BottomSheet";
import Skeleton from "../../components/Skeleton";
import {
  TrendingUp, Bell, RefreshCw, BellOff,
} from "lucide-react";

const DAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

const getWitaDateString = (date = new Date()) => {
  const witaMs = date.getTime() + (8 * 60 * 60 * 1000);
  return new Date(witaMs).toISOString().split("T")[0];
};

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ totalPegawai: 0, hadirHariIni: 0, izinSakit: 0, alpha: 0, terlambat: 0 });
  const [userGroups, setUserGroups] = useState({ all: [], present: [], absent: [], alpha: [], late: [] });
  const [listModal, setListModal] = useState(null); // { title, tag, users } — daftar pegawai per kartu
  const [weeklyData, setWeeklyData] = useState([0, 0, 0, 0, 0, 0, 0]);
  const [announcements, setAnnouncements] = useState([]);
  const [serverNow, setServerNow] = useState(new Date());

  useEffect(() => {
    const syncServer = async () => {
      try {
        setServerNow(await getServerTime());
      } catch (err) { console.error("Server time sync failed:", err); }
    };
    syncServer();
    // Sinkron jam server tiap 5 menit (dulu 1 menit). Drift jam ditangani
    // tick per detik, jadi interval lebih panjang tidak memengaruhi akurasi.
    const t = setInterval(syncServer, 300000);
    // Tick per detik antara sync — jam topbar berjalan real-time
    const tick = setInterval(() => setServerNow(prev => new Date(prev.getTime() + 1000)), 1000);
    return () => { clearInterval(t); clearInterval(tick); };
  }, []);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      const serverDate = new Date();
      const today = getWitaDateString(serverDate);
      const yesterday = getWitaDateString(new Date(serverDate.getTime() - 24 * 60 * 60 * 1000));

      // Parallel: all profiles, attendance (kemarin+hari ini untuk alpha shift malam), announcements, jadwal & aturan shift
      const [allProfiles, attendanceRows, announceData, schedRows, shiftRules] = await Promise.all([
        getProfilesBasic(),
        getAttendanceForDates([yesterday, today]),
        getActiveAnnouncements(3),
        getSchedulesInRange(yesterday, today),
        getShiftSchedules(),
      ]);

      const attendanceToday = attendanceRows.filter(a => a.date === today);

      const presentIds = new Set(attendanceToday.filter(a => a.attendance_status === "hadir" || a.attendance_status === "terlambat").map(a => a.user_id));
      const absentIds = new Set(attendanceToday.filter(a => a.attendance_status === "izin" || a.attendance_status === "sakit").map(a => a.user_id));
      const lateIds = new Set(attendanceToday.filter(a => a.attendance_status === "terlambat").map(a => a.user_id));

      // Alpha: jadwal kerja yang shift-nya sudah berakhir tanpa record absen apa pun.
      // Jadwal kemarin dihitung hanya untuk shift Malam lintas tengah malam yang berakhir hari ini.
      const attendedKeys = new Set(attendanceRows.map(a => `${a.user_id}|${a.date}`));
      const profileIds = new Set(allProfiles.map(p => p.id));
      const shiftRuleMap = new Map((shiftRules || []).map(s => [`${s.shift_code}|${s.day_of_week}`, s]));
      const now = new Date();
      const alphaIds = new Set();
      (schedRows || []).forEach(s => {
        const isToday = s.date === today;
        const isYesterday = s.date === yesterday;
        if (!isToday && !isYesterday) return;
        const def = shiftRuleMap.get(`${s.shift_code}|${getMondayFirstDayOfWeek(s.date)}`);
        if (!def) return;
        if (isYesterday && !def.crosses_midnight) return;
        if (attendedKeys.has(`${s.user_id}|${s.date}`)) return;
        if (!isShiftEnded(s.date, def, now)) return;
        if (!profileIds.has(s.user_id)) return;
        alphaIds.add(s.user_id);
      });

      setUserGroups({
        all: allProfiles,
        present: allProfiles.filter(p => presentIds.has(p.id)),
        absent: allProfiles.filter(p => absentIds.has(p.id)),
        alpha: allProfiles.filter(p => alphaIds.has(p.id)),
        late: allProfiles.filter(p => lateIds.has(p.id)),
      });

      const hadir = presentIds.size;
      const izinSakit = absentIds.size;
      const alpha = alphaIds.size;
      const terlambat = lateIds.size;

      const weekDates = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(serverDate);
        d.setDate(d.getDate() - (6 - i));
        return getWitaDateString(d);
      });
      const weekAttendance = await getWeeklyAttendance(weekDates);
      const weeklyMap = {};
      weekDates.forEach(d => weeklyMap[d] = 0);
      weekAttendance?.forEach(a => { if (weeklyMap[a.date] !== undefined) weeklyMap[a.date]++; });
      const weekly = weekDates.map(d => weeklyMap[d]);

      setStats({
        totalPegawai: allProfiles.length,
        hadirHariIni: hadir,
        izinSakit,
        alpha,
        terlambat,
      });
      setWeeklyData(weekly);
      setAnnouncements(announceData);
    } catch (err) { console.error("Dashboard error:", err); } finally { setLoading(false); }
  };

  useEffect(() => { fetchDashboardData(); }, []);

  const { pullDistance, isRefreshing } = usePullToRefresh(fetchDashboardData);

  const maxWeekly = Math.max(...weeklyData, 1);
  const witaTime = () => serverNow.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Makassar" });
  const witaDate = () => serverNow.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Makassar" });
  const userInitial = user?.full_name?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "S";

  return (
    <div className="flex-1">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      {/* Topbar — putih, mentok ke atas layar, tanpa lengkungan (preview v6) */}
      <div className="-mx-3 -mt-3 sm:-mx-4 sm:-mt-4 md:-mx-5 md:-mt-5 lg:-mx-6 lg:-mt-6 xl:-mx-8 xl:-mt-8 bg-white border-b border-[rgba(31,41,55,0.08)] px-4 sm:px-6 lg:px-8 py-4 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">Dashboard</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{witaDate()} &middot; {witaTime()} WITA</p>
        </div>
        <button onClick={() => navigate("/admin/announcements")} className="relative w-11 h-11 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center hover:bg-slate-100 active:scale-95 transition-all shrink-0" aria-label="Pengumuman">
          <Bell size={18} className="text-slate-700" />
        </button>
        <div className="w-11 h-11 rounded-full bg-slate-900 flex items-center justify-center text-white text-base font-bold shrink-0" aria-hidden="true">{userInitial}</div>
      </div>

      {/* Content Section — light canvas */}
      <div className="px-4 sm:px-6 lg:px-8 py-6 flex-1">
        <div className="flex items-end justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900">Ringkasan kehadiran hari ini</h2>
            <p className="text-xs text-slate-500 mt-0.5">Data diperbarui otomatis</p>
          </div>
          <button onClick={fetchDashboardData} className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200/80 text-slate-600 rounded-full text-xs shadow-sm hover:bg-slate-50 transition-all duration-200 shrink-0">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />Refresh
          </button>
        </div>

        {/* Premium Stat Cards — klik kartu untuk melihat daftar pegawai */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 md:gap-4 lg:gap-5">
          <PremiumStatCard title="Total pegawai" sub="Seluruh status" value={stats.totalPegawai} users={userGroups.all} loading={loading} onClick={() => setListModal({ title: "Total pegawai", tag: "Terdaftar", users: userGroups.all })} />
          <PremiumStatCard title="Hadir hari ini" sub="Sudah check-in" value={stats.hadirHariIni} users={userGroups.present} loading={loading} onClick={() => setListModal({ title: "Hadir hari ini", tag: "Hadir", users: userGroups.present })} />
          <PremiumStatCard title="Terlambat" sub="Check-in lewat jadwal" value={stats.terlambat} users={userGroups.late} loading={loading} onClick={() => setListModal({ title: "Pegawai terlambat", tag: "Terlambat", users: userGroups.late })} />
          <PremiumStatCard title="Izin / Sakit" sub="Hari ini" value={stats.izinSakit} users={userGroups.absent} loading={loading} onClick={() => setListModal({ title: "Izin / Sakit", tag: "Izin", users: userGroups.absent })} />
          <PremiumStatCard title="Alpha" sub="Hari ini" value={stats.alpha} users={userGroups.alpha} loading={loading} onClick={() => setListModal({ title: "Alpha", tag: "Alpha", users: userGroups.alpha })} />
        </div>

        {/* Grafik + Pengumuman */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4 lg:gap-5 mt-3 sm:mt-4 md:mt-6">
          <div className="design-card p-4 sm:p-5 md:p-6 lg:col-span-2" style={{ borderRadius: 0 }}>
            <div className="flex items-center justify-between mb-3 md:mb-6"><h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900">Grafik presensi 7 hari</h2><div className="flex items-center gap-2 text-xs text-slate-500"><TrendingUp size={14} /> Kehadiran harian</div></div>
            {loading ? (
              <div className="flex items-end gap-[3px] sm:gap-1 md:gap-2 h-32 sm:h-40 md:h-48">
                {[38, 62, 46, 84, 56, 72, 44].map((h, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center justify-end gap-2">
                    <Skeleton width="55%" height={9} />
                    <Skeleton width="100%" height={h} radius={10} />
                    <Skeleton width="60%" height={8} />
                  </div>
                ))}
              </div>
            ) : (
            <div className="flex items-end gap-[3px] sm:gap-1 md:gap-2 h-32 sm:h-40 md:h-48">
              {weeklyData.map((val, i) => {
                const d = new Date(serverNow); d.setDate(d.getDate() - (6 - i));
                const isToday = i === 6;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1 sm:gap-1.5 group">
                    <span className="text-[10px] sm:text-xs text-slate-700 font-semibold tabular-nums">{val}</span>
                    <div className={`w-full rounded-t-lg md:rounded-t-xl transition-all duration-300 group-hover:scale-105 ${isToday ? "bg-slate-900 shadow-lg" : "bg-slate-200 group-hover:bg-slate-300"}`} style={{ height: `${(val / maxWeekly) * 100}%`, minHeight: val > 0 ? "6px" : "0" }} />
                    <span className={`text-[10px] sm:text-xs ${isToday ? "font-bold text-slate-900" : "text-slate-400"}`}>{DAYS[d.getDay()]}</span>
                  </div>
                );
              })}
            </div>
            )}
          </div>
          <div className="design-card p-4 sm:p-5 md:p-6" style={{ borderRadius: 0 }}>
            <div className="flex items-center justify-between mb-3 md:mb-4"><h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900">Pengumuman</h2><div className="p-1.5 rounded-lg bg-[#EEF6FF]"><Bell size={16} className="text-[#2F8BF8]" /></div></div>
            {loading ? <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="p-3 bg-slate-50/80 border border-slate-100 rounded-2xl" style={{ display: "grid", gap: 8 }}><Skeleton width="58%" height={12} /><Skeleton width="92%" height={9} /><Skeleton width="40%" height={8} /></div>)}</div>
            : announcements.length === 0 ? <div className="text-center py-6 sm:py-8 flex flex-col items-center gap-1.5 sm:gap-2"><div className="p-2 sm:p-3 rounded-2xl bg-slate-50"><BellOff size={18} className="sm:w-6 sm:h-6 text-slate-400" /></div><p className="text-slate-400 text-xs sm:text-sm">Belum ada pengumuman</p></div>
            : <div className="space-y-3">{announcements.map((a) => <div key={a.id} className="p-3 bg-slate-50/80 border border-slate-100 rounded-2xl hover:scale-[1.02] transition-all"><p className="text-sm font-semibold text-slate-900 line-clamp-1">{a.title}</p><p className="text-xs text-slate-600 mt-1 line-clamp-2">{a.content}</p><p className="text-xs text-[#7032c4] mt-1.5 font-medium">{new Date(a.created_at).toLocaleDateString("id-ID")}</p></div>)}</div>}
          </div>
        </div>
      </div>

      {/* Popup daftar pegawai per kartu — pakai BottomSheet yang sudah ada */}
      {listModal && (
        <BottomSheet open={!!listModal} onClose={() => setListModal(null)} title={listModal.title} subtitle={`${listModal.users.length} pegawai`} bottomPad="24px">
          {listModal.users.length === 0 ? (
            <p className="text-center text-slate-400 text-sm py-8">Belum ada pegawai.</p>
          ) : (
            <div>
              {listModal.users.map((u) => (
                <div key={u.id} className="flex items-center gap-3 py-3 border-b border-slate-100 last:border-0">
                  <div className="w-10 h-10 rounded-full bg-[#EEF6FF] text-[#2F8BF8] flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
                    {u.avatar_url ? <img src={u.avatar_url} alt={u.full_name || "Pegawai"} className="w-full h-full object-cover" /> : (u.full_name?.charAt(0)?.toUpperCase() || "P")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 truncate">{u.full_name || "Tanpa nama"}</p>
                    <p className="text-xs text-slate-500 truncate">{u.position || "Pegawai"}</p>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 shrink-0">{listModal.tag}</span>
                </div>
              ))}
            </div>
          )}
        </BottomSheet>
      )}
    </div>
  );
}