import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { getWitaDateKey } from "../../lib/shiftTime";
import { getShiftReminderInfo, getShiftEndReminderInfo, getUnreadCount, reminderToastKey, reminderToastEndKey } from "../../lib/notificationReminder";
import { Bell, CalendarCheck, CheckCheck, Clock, Search, ChevronRight, Sunset } from "lucide-react";
import { toast } from "react-toastify";
import { scheduleShiftReminders } from "../../services/pushNotificationService";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import BottomSheet from "../../components/BottomSheet";
import EmployeeAppBar from "../../components/EmployeeAppBar";
import Skeleton from "../../components/Skeleton";

// Prioritas — label teks berwarna saja, tanpa kapsul (kapsul berulang jadi hiasan).
const PRIORITY_BADGE = {
  normal:  { label: "Normal",  text: "text-slate-600" },
  penting: { label: "Penting", text: "text-amber-700" },
  urgent:  { label: "Urgent",  text: "text-rose-700" },
};
const fmtAnnDate = (iso) => iso
  ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
  : "-";

export default function EmployeeNotificationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [serverTime, setServerTime] = useState(new Date());
  const [todaySchedule, setTodaySchedule] = useState(null);
  const [shiftDefinitions, setShiftDefinitions] = useState([]);
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [ackedIds, setAckedIds] = useState(new Set());
  const [detail, setDetail] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    fetchData();
    const tick = setInterval(() => setServerTime((p) => new Date(p.getTime() + 1000)), 1000);
    return () => clearInterval(tick);
  }, []);

  // Realtime pengumuman dihapus: notifikasi instan sudah dikirim push FCM/web
  // saat admin publish (send-push). Satu WebSocket per pegawai per buka
  // halaman membebani kuota realtime tanpa manfaat — fetch saat mount cukup.

  const fetchData = async () => {
    try {
      const [timeRes, annRes, ackRes, schedRes, shiftRes, attRes] = await Promise.all([
        supabase.rpc("get_server_time"),
        // Kolom eksplisit: halaman ini dibuka semua pegawai tanpa limit —
        // select("*") ikut menarik push_sent_at/published_by/organization_id
        // yang tidak dipakai, sementara content sendiri 2 KB/baris.
        supabase.from("announcements")
          .select("id, title, content, priority, expires_at, created_at, published_at")
          .eq("is_active", true)
          .or(`expires_at.is.null,expires_at.gte.${new Date().toISOString()}`)
          .order("created_at", { ascending: false }),
        supabase.from("announcement_acks").select("announcement_id").eq("user_id", user.id),
        supabase.from("employee_schedules").select("shift_code").eq("user_id", user.id)
          .eq("date", getWitaDateKey()).maybeSingle(),
        supabase.from("shift_schedules")
          .select("shift_code, day_of_week, start_time, end_time, is_working_day"),
        supabase.from("attendance").select("clock_in_time, clock_out_time").eq("user_id", user.id)
          .eq("date", getWitaDateKey()).maybeSingle(),
      ]);

      if (timeRes.data) setServerTime(new Date(timeRes.data));
      setAnnouncements(annRes.data || []);
      setAckedIds(new Set((ackRes.data || []).map((r) => r.announcement_id)));
      setTodaySchedule(schedRes.data || null);
      setShiftDefinitions(shiftRes.data || []);
      setTodayAttendance(attRes.data || null);
      scheduleShiftReminders(
        timeRes.data ? new Date(timeRes.data) : new Date(),
        schedRes.data || null,
        shiftRes.data || [],
        attRes.data || null
      );
    } catch (err) {
      console.error("❌ Gagal memuat notifikasi:", err);
      toast.error("Gagal memuat data");
    } finally {
      setLoading(false);
    }
  };

  const reminder = getShiftReminderInfo(serverTime, todaySchedule, shiftDefinitions, todayAttendance);
  const endReminder = getShiftEndReminderInfo(serverTime, todaySchedule, shiftDefinitions, todayAttendance);
  const unreadCount = getUnreadCount(announcements, ackedIds);
  const today = getWitaDateKey(serverTime);

  const { pullDistance, isRefreshing } = usePullToRefresh(fetchData);

  const handleMarkRead = async (announcementId) => {
    if (ackedIds.has(announcementId)) return;
    try {
      const { error } = await supabase.from("announcement_acks").insert({
        user_id: user.id,
        announcement_id: announcementId,
      });
      if (error) throw error;
      setAckedIds((prev) => new Set(prev).add(announcementId));
    } catch (err) {
      toast.error("Gagal menandai: " + err.message);
    }
  };

  const handleMarkAllRead = async () => {
    const unreadIds = announcements.filter((a) => !ackedIds.has(a.id));
    if (unreadIds.length === 0) return;
    try {
      const { error } = await supabase.from("announcement_acks").insert(
        unreadIds.map((a) => ({ user_id: user.id, announcement_id: a.id }))
      );
      if (error) throw error;
      setAckedIds(new Set(announcements.map((a) => a.id)));
      toast.success("Semua pengumuman ditandai sudah dibaca");
    } catch (err) {
      toast.error("Gagal: " + err.message);
    }
  };

  // Membuka pengumuman = sudah dibaca, tanpa tombol terpisah.
  const openDetail = (a) => {
    setDetail(a);
    handleMarkRead(a.id);
  };

  // Filter mengikuti prioritas yang bisa dipilih admin (normal/penting/urgent).
  const q = query.trim().toLowerCase();
  const filteredAnn = announcements.filter((a) => {
    if (filter === "unread" && ackedIds.has(a.id)) return false;
    if (["normal", "penting", "urgent"].includes(filter) && a.priority !== filter) return false;
    if (!q) return true;
    return `${a.title} ${a.content}`.toLowerCase().includes(q);
  });

  if (loading) {
    return (
      <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-24" style={{ background: "#F4F2FB" }}>
        <EmployeeAppBar title="Pengumuman" size="compact" />
        <div className="max-w-md mx-auto px-4 pt-3">
          <Skeleton width={96} height={10} />
        </div>
        <div className="max-w-md mx-auto px-4 mt-6" style={{ display: "grid", gap: 16 }}>
          <div className="rounded-3xl bg-white p-5" style={{ border: "1px solid rgba(31,41,55,0.08)" }}>
            <div className="flex gap-3">
              <Skeleton width={40} height={40} radius={14} />
              <div className="flex-1" style={{ display: "grid", gap: 8 }}>
                <Skeleton width="55%" height={12} />
                <Skeleton width="90%" height={9} />
                <Skeleton width={96} height={26} radius={999} />
              </div>
            </div>
          </div>
          <div className="rounded-3xl bg-white overflow-hidden" style={{ border: "1px solid rgba(31,41,55,0.08)" }}>
            <div className="px-5 py-4" style={{ borderBottom: "1px solid rgba(31,41,55,0.08)" }}>
              <Skeleton width={120} height={12} />
            </div>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="px-5 py-4"
                style={{ borderTop: i ? "1px solid #F1F5F9" : "none", display: "grid", gap: 8 }}>
                <div className="flex items-center justify-between">
                  <Skeleton width="58%" height={12} />
                  <Skeleton width={44} height={8} />
                </div>
                <Skeleton width="92%" height={9} />
                <Skeleton width="70%" height={9} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const T = {
    bg: "#F4F2FB", surface: "#FFFFFF", border: "rgba(31,41,55,0.08)",
    text: "#0F172A", textSec: "#475569", textMuted: "#94A3B8",
    sub: "#6B7280", accent: "#2F8BF8",
  };

  return (
    <div className="min-h-screen w-full font-sans absolute top-0 left-0 right-0 pb-24" style={{ background: T.bg }}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      {/* HEADER — status baca di kanan app bar */}
      <EmployeeAppBar
        title="Pengumuman"
        size="compact"
        right={
          unreadCount > 0 ? (
            <button onClick={handleMarkAllRead}
              className="text-[10px] bg-white/20 hover:bg-white/30 text-white rounded-full px-2.5 py-1.5 transition-all flex items-center gap-1 font-semibold">
              <CheckCheck size={11} /> {unreadCount} baru
            </button>
          ) : (
            <span className="text-[10px] font-semibold" style={{ color: "rgba(255,255,255,0.75)" }}>
              Semua dibaca
            </span>
          )
        }
      />
      <div className="max-w-md mx-auto px-4 mt-4 space-y-4">
        {/* Pencarian — paling atas supaya langsung terjangkau */}
        <div className="flex items-center gap-2 px-3.5 h-11 rounded-[14px] bg-white"
          style={{ border: `1px solid ${T.border}` }}>
          <Search size={16} className="shrink-0" style={{ color: T.textMuted }} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari pengumuman"
            aria-label="Cari pengumuman"
            className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            style={{ color: T.text, fontFamily: "inherit" }}
          />
        </div>

        {/* Filter — rail horizontal; tanpa scroll-snap agar geseran tidak
            "ditarik balik" dan momentum sentuh tetap penuh. */}
        <div className="-mx-4 flex gap-2 overflow-x-auto no-scrollbar pb-1"
          style={{
            WebkitOverflowScrolling: "touch",
            overscrollBehaviorX: "contain",
            touchAction: "pan-x",
          }}>
          {[
            { key: "all", label: "Semua", n: announcements.length },
            { key: "unread", label: "Belum dibaca", n: unreadCount },
            { key: "normal", label: "Normal", n: announcements.filter((a) => a.priority === "normal").length },
            { key: "penting", label: "Penting", n: announcements.filter((a) => a.priority === "penting").length },
            { key: "urgent", label: "Urgent", n: announcements.filter((a) => a.priority === "urgent").length },
          ].map((f, i, arr) => {
            const on = filter === f.key;
            return (
              <button
                key={f.key} type="button"
                onClick={() => setFilter(f.key)}
                className="flex-none inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs transition-colors"
                style={{
                  fontFamily: "inherit", cursor: "pointer",
                  marginLeft: i === 0 ? 16 : 0,
                  marginRight: i === arr.length - 1 ? 16 : 0,
                  border: `1px solid ${on ? T.accent : T.border}`,
                  background: on ? T.accent : T.surface,
                  color: on ? "#FFFFFF" : T.textSec,
                  fontWeight: on ? 600 : 500,
                }}
              >
                {f.label}
                <span style={{ fontVariantNumeric: "tabular-nums", opacity: on ? 0.9 : 0.6 }}>{f.n}</span>
              </button>
            );
          })}
        </div>

        {/* Reminder Card — check-in */}
        {reminder.show && (
          <div className="rounded-3xl p-5 relative overflow-hidden border"
            style={{
              background: "linear-gradient(135deg, #ECFDF5, #D1FAE5)",
              borderColor: "rgba(16,185,129,0.2)",
            }}>
            <div className="flex gap-3 items-start">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 flex items-center justify-center shrink-0">
                <CalendarCheck size={18} className="text-emerald-600" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-emerald-800 text-sm">Pengingat Absen Masuk</h3>
                <p className="text-emerald-700 text-xs mt-1 leading-relaxed">{reminder.message}</p>
                <button onClick={() => navigate("/employee/attendance")}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full text-xs font-medium transition-all active:scale-95">
                  Absen Sekarang <ChevronRight size={12} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Reminder Card — check-out */}
        {endReminder.show && (
          <div className="rounded-3xl p-5 relative overflow-hidden border"
            style={{
              background: "linear-gradient(135deg, #FEF3C7, #FDE68A)",
              borderColor: "rgba(245,158,11,0.2)",
            }}>
            <div className="flex gap-3 items-start">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center shrink-0">
                <Sunset size={18} className="text-amber-600" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-amber-800 text-sm">Pengingat Absen Pulang</h3>
                <p className="text-amber-700 text-xs mt-1 leading-relaxed">{endReminder.message}</p>
                <button onClick={() => navigate("/employee/attendance")}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-full text-xs font-medium transition-all active:scale-95">
                  Absen Pulang <ChevronRight size={12} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Daftar pengumuman — tiap pengumuman satu card */}
        {filteredAnn.length === 0 ? (
          <div className="rounded-3xl bg-white py-12 px-6 text-center"
            style={{ border: `1px solid ${T.border}` }}>
            <Bell size={26} className="mx-auto mb-2 opacity-30" style={{ color: T.textMuted }} />
            <p className="text-xs" style={{ color: T.textSec }}>
              {query.trim()
                ? `Tidak ada hasil untuk "${query.trim()}".`
                : filter === "unread"
                  ? "Semua pengumuman sudah Anda baca."
                  : "Tidak ada pengumuman dengan label ini."}
            </p>
          </div>
        ) : (
          filteredAnn.map((a) => {
            const isRead = ackedIds.has(a.id);
            const badge = PRIORITY_BADGE[a.priority] || PRIORITY_BADGE.normal;
            return (
              <div key={a.id}
                role="button" tabIndex={0}
                onClick={() => openDetail(a)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(a); }
                }}
                className="rounded-3xl bg-white px-4 py-3.5 cursor-pointer transition-colors active:bg-slate-50"
                style={{ border: `1px solid ${isRead ? T.border : "rgba(47,139,248,0.25)"}` }}
              >
                <p className="text-[15px] font-semibold leading-snug" style={{ color: T.text }}>
                  {!isRead && <span className="inline-block w-[7px] h-[7px] rounded-full mr-2 align-[1px]" style={{ background: T.accent }} aria-label="Belum dibaca" />}
                  {a.title}
                </p>
                <p className="text-sm leading-relaxed mt-1" style={{ color: T.textSec, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                  {a.content}
                </p>
                <div className="flex items-center gap-1.5 mt-2 text-xs flex-wrap" style={{ color: T.textSec }}>
                  <span className={badge.text} style={{ fontWeight: 600 }}>{badge.label}</span>
                  <span aria-hidden="true" style={{ color: T.border }}>·</span>
                  <span>{fmtAnnDate(a.published_at || a.created_at)}</span>
                  {a.expires_at && (
                    <>
                      <span aria-hidden="true" style={{ color: T.border }}>·</span>
                      <span className="text-amber-700">Berlaku sampai {fmtAnnDate(a.expires_at)}</span>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Detail pengumuman */}
      <BottomSheet open={!!detail} onClose={() => setDetail(null)} title="Detail Pengumuman" snap="auto">
        {detail && (
          <div className="pb-2">
            <div className="flex items-center gap-2 flex-wrap mb-2 text-xs" style={{ color: T.textSec }}>
              <span className={(PRIORITY_BADGE[detail.priority] || PRIORITY_BADGE.normal).text} style={{ fontWeight: 600 }}>
                {(PRIORITY_BADGE[detail.priority] || PRIORITY_BADGE.normal).label}
              </span>
              <span aria-hidden="true" style={{ color: T.border }}>·</span>
              <span className="inline-flex items-center gap-1">
                <Clock size={11} /> {fmtAnnDate(detail.published_at || detail.created_at)}
              </span>
            </div>
            <h3 className="text-lg font-bold leading-snug mb-3" style={{ color: T.text }}>{detail.title}</h3>
            <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: T.textSec }}>{detail.content}</p>
            {detail.expires_at && (
              <p className="text-xs mt-4 text-amber-700">Pengumuman ini berlaku sampai {fmtAnnDate(detail.expires_at)}.</p>
            )}
            <p className="text-xs mt-4 inline-flex items-center gap-1 text-emerald-600">
              <CheckCheck size={13} /> Sudah dibaca
            </p>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
