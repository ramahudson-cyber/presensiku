// src/pages/admin/AttendanceHistoryPage.jsx
import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { getServerTime, getSchedulesInRange, getTodayAttendanceDetailed, getShiftSchedules, getShiftsMaster, getProfilesBasic, getAttendanceRange } from "../../services/attendanceService";
import { useAuth } from "../../context/AuthContext";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { exportExcelWorkbook, DATE_FMT, RUPIAH } from "../../services/excelExport";
import { getApprovedOvertimeByDateRange } from "../../services/overtimeService";
import { shiftLabel } from "../../lib/shiftName";
import { getMondayFirstDayOfWeek, getEarlyLeaveInfo, formatDuration, isShiftEnded } from "../../lib/shiftTime";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import Skeleton from "../../components/Skeleton";
import {
  Search, Filter, Download, Calendar,
  ChevronLeft, ChevronRight, Loader2,
  CheckCircle2, XCircle, Clock, AlertTriangle,
  RefreshCw, Inbox, MessageSquareWarning, MapPin,
} from "lucide-react";

// ── Konstanta ────────────────────────────────────────────────────────────────
const STATUS_OPTIONS = [
  { value: "", label: "Semua Status" },
  { value: "hadir",  label: "Hadir"  },
  { value: "terlambat", label: "Terlambat" },
  { value: "sanggah", label: "Koreksi" },
  { value: "izin",   label: "Izin"   },
  { value: "sakit",  label: "Sakit"  },
  { value: "cuti",   label: "Cuti"   },
  { value: "alpha",  label: "Alpha"  },
];

const STATUS_STYLE = {
  hadir:  { bg: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30", icon: <CheckCircle2 size={11} /> },
  terlambat: { bg: "bg-green-yellow/15 text-green-yellow ring-green-yellow/30", icon: <Clock size={11} /> },
  sanggah: { bg: "bg-blue-500/15 text-blue-300 ring-blue-500/30", icon: <MessageSquareWarning size={11} /> },
  izin:   { bg: "bg-green-yellow/15 text-green-yellow ring-green-yellow/30",       icon: <Clock size={11} />         },
  sakit:  { bg: "bg-green-yellow/15 text-green-yellow ring-green-yellow/30",    icon: <AlertTriangle size={11} /> },
  cuti:   { bg: "bg-sky-500/15 text-sky-300 ring-sky-500/30",             icon: <Calendar size={11} />      },
  alpha:  { bg: "bg-rose-500/15 text-rose-300 ring-rose-500/30",           icon: <XCircle size={11} />       },
};

const PAGE_SIZE = 10;

const getWitaDateString = (date = new Date()) => {
  const witaMs = date.getTime() + (8 * 60 * 60 * 1000);
  return new Date(witaMs).toISOString().split("T")[0];
};

const cardBase = "design-card";

const inputBase = "design-input";

// ── Helper ───────────────────────────────────────────────────────────────────
const fmtTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "–";

// Izin/sakit tidak absen — sisa jam lama pada record tidak ditampilkan
const clockDisplay = (iso, status) =>
  status === "izin" || status === "sakit" ? "–" : fmtTime(iso);

// Baris hasil sanggahan disetujui (penanda notes dari RPC review_sanggahan)
const isSanggahRow = (r) => (r.notes || "").toLowerCase().includes("dikoreksi via sanggahan");

const fmtDate = (dateStr) =>
  dateStr
    ? new Date(dateStr).toLocaleDateString("id-ID", {
        weekday: "short", day: "numeric", month: "short", year: "numeric",
      })
    : "–";

const initials = (name) => {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const avatarGradient = (name = "") => {
  const grads = [
    "from-electric-violet to-deep-indigo",
    "from-sky-500 to-blue-700",
    "from-emerald-500 to-teal-700",
    "from-green-yellow to-electric-violet",
    "from-rose-500 to-pink-700",
    "from-sky-500 to-blue-700",
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return grads[sum % grads.length];
};

// ── Sub-komponen ─────────────────────────────────────────────────────────────
const STATUS_BADGE_LABEL = { sanggah: "Koreksi Absensi" };

function StatusBadge({ status }) {
  const s = STATUS_STYLE[status] ?? { bg: "bg-white/5 text-slate-mist ring-white/10", icon: null };
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${s.bg}`}>
      {s.icon}
      {(STATUS_BADGE_LABEL[status] || status)?.toUpperCase() ?? "–"}
    </span>
  );
}

// Badge untuk absen yang masuk lewat antrean offline (tercatat terlambat
// dari waktu kejadiannya). Admin perlu tahu mana yang bukan real-time.
/**
 * Penanda hasil verifikasi wajah. null = belum diperiksa (fitur mati /
 * absen offline), true = cocok, false = tidak cocok (perlu ditinjau).
 */
function FaceBadge({ row }) {
  const v = row?.faceVerified;
  if (v === null || v === undefined) return null;
  const ok = v === true;
  const dist = row?.faceDistance;
  return (
    <span
      title={
        ok
          ? `Wajah cocok${dist != null ? ` (jarak ${Number(dist).toFixed(2)})` : ""}`
          : row?.faceFailReason || "Wajah tidak cocok"
      }
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 shrink-0"
      style={{
        background: ok ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)",
        color: ok ? "#059669" : "#B91C1C",
        borderColor: ok ? "rgba(16,185,129,0.3)" : "rgba(239,68,68,0.3)",
      }}
    >
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        {ok ? (
          <polyline points="20 6 9 17 4 12" />
        ) : (
          <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>
        )}
      </svg>
      {ok ? "Wajah sesuai" : "Wajah tidak sesuai"}
    </span>
  );
}

function OfflineBadge({ row }) {
  if (!row?.offline_recorded) return null;
  const synced = row.synced_at
    ? new Date(row.synced_at).toLocaleString("id-ID", {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      })
    : null;
  return (
    <span
      title={synced ? `Dikirim dari perangkat pada ${synced}` : "Dikirim dari antrean offline"}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 shrink-0"
      style={{ background: "rgba(245,158,11,0.12)", color: "#B45309", borderColor: "rgba(245,158,11,0.3)" }}
    >
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 0 1 7 0" />
        <path d="M5 12.5a10 10 0 0 1 4-2.5" /><path d="M2 8.5a15 15 0 0 1 4-2.4" />
      </svg>
      OFFLINE
    </span>
  );
}

// Badge untuk absen luar (di luar radius lokasi admin) + status reviewnya.
// Baris turunan alpha (tanpa record) tidak punya flag ini → tidak tampil.
function FieldBadge({ row }) {
  if (!row?.is_field_attendance) return null;
  const review = row.field_review_status || "pending";
  // Warna teks GELAP seperti FaceBadge/OfflineBadge — kartu riwayat ini
  // .design-card (putih), teks terang tidak terbaca di atasnya.
  const style = {
    pending: { background: "rgba(109,40,217,0.12)", color: "#6D28D9", borderColor: "rgba(109,40,217,0.3)", label: "LUAR · MENUNGGU" },
    approved: { background: "rgba(16,185,129,0.12)", color: "#059669", borderColor: "rgba(16,185,129,0.3)", label: "LUAR · DISETUJUI" },
    rejected: { background: "rgba(239,68,68,0.12)", color: "#B91C1C", borderColor: "rgba(239,68,68,0.3)", label: "LUAR · DITOLAK" },
  }[review] || { background: "rgba(109,40,217,0.12)", color: "#6D28D9", borderColor: "rgba(109,40,217,0.3)", label: "LUAR" };
  return (
    <span
      title={`Absen dari lokasi lain — review ${review}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 shrink-0"
      style={{ background: style.background, color: style.color, borderColor: style.borderColor }}
    >
      {style.label}
    </span>
  );
}

function SummaryCard({ label, value, accent, icon: Icon }) {
  return (
    <div className={`${cardBase} p-4 flex items-center gap-3 hover:scale-[1.02]`}>
      <div className={`p-2.5 rounded-2xl bg-gradient-to-br ${accent} text-pure-white shadow shrink-0`}>
        <Icon size={18} />
      </div>
      <div className="min-w-0">
        <p className="text-2xl md:text-3xl font-bold text-pure-white tabular-nums leading-none">{value}</p>
        <p className="text-xs text-slate-mist uppercase tracking-wider mt-1.5 truncate">{label}</p>
      </div>
    </div>
  );
}

// ── Panel Pantauan Hari Ini ──────────────────────────────────────────────────
// Pegawai siapa saja yang SUDAH dan BELUM absen hari ini, berdasarkan jadwal
// kerja (employee_schedules) + shift yang admin isi untuk hari itu. Sumber
// datanya mandiri (tidak terpengaruh filter tanggal halaman) dan auto-refresh
// tiap 60 detik. Tanpa filter org manual — RLS yang membatasi, pola fetch utama.
function TodayMonitorPanel() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [today, setToday] = useState(null);
  const [scheduledCount, setScheduledCount] = useState(0);
  const [done, setDone] = useState([]);
  const [notYet, setNotYet] = useState([]);

  const load = useCallback(async () => {
    try {
      const now = await getServerTime();
      const today = getWitaDateString(now);
      setToday(today);
      const dowToday = getMondayFirstDayOfWeek(today);

      const [schedRows, attRows, defRows, shiftsRows, members] = await Promise.all([
        getSchedulesInRange(today, today),
        // Kolom eksplisit: panel ini polling tiap 5 menit dan menarik SEMUA
        // absensi hari ini, sehingga select("*") (JSONB client_integrity +
        // location_* ~1 KB/baris) jadi sumber egress terbesar di aplikasi.
        getTodayAttendanceDetailed(today),
        getShiftSchedules(),
        getShiftsMaster(),
        getProfilesBasic(),
      ]);

      const defMap = new Map((defRows || []).filter((s) => s.day_of_week === dowToday).map((s) => [`${s.shift_code}|${s.day_of_week}`, s]));
      const shiftNameMap = Object.fromEntries((shiftsRows || []).map((s) => [s.code, s.name]));
      const memberMap = Object.fromEntries((members || []).map((m) => [m.id, m]));
      const attByUser = new Map((attRows || []).map((a) => [a.user_id, a]));

      const done = [];
      const notYet = [];
      setScheduledCount((schedRows || []).length);

      (schedRows || []).forEach((s) => {
        const att = attByUser.get(s.user_id);
        const def = defMap.get(`${s.shift_code}|${dowToday}`);
        const profile = att?.profiles || memberMap[s.user_id] || {};
        const shiftName = shiftLabel(s.shift_code, shiftNameMap[s.shift_code]);
        const jam = def?.start_time && def?.end_time
          ? `${String(def.start_time).slice(0, 5)}–${String(def.end_time).slice(0, 5)}`
          : "–";
        const sub = `${shiftName} · ${jam}`;

        if (att) {
          done.push({
            key: `${s.user_id}|${today}`,
            name: att.profiles?.full_name || memberMap[s.user_id]?.full_name || "–",
            position: att.profiles?.position || memberMap[s.user_id]?.position || "",
            status: att.attendance_status,
            clockIn: att.clock_in_time,
            clockOut: att.clock_out_time,
            notes: att.notes || "",
            faceVerified: att.face_verified,
            faceDistance: att.face_distance,
            faceFailReason: att.face_fail_reason,
            is_field_attendance: att.is_field_attendance,
            field_review_status: att.field_review_status,
            sub,
            // Data lokasi absen (dari JSONB location_in). Fallback aman: data
            // lama tanpa lokasi -> null, ditampilkan sebagai "–".
            locName: att.location_in?.matched_location_name || null,
            locDistance: att.location_in?.distance_from_location
              ?? att.location_in?.distance_from_puskesmas ?? null,
          });
        } else {
          const ended = def ? isShiftEnded(today, def, now) : false;
          notYet.push({
            key: `${s.user_id}|${today}`,
            name: profile.full_name || "–",
            position: profile.position || "",
            sub,
            ended,
          });
        }
      });

      done.sort((a, b) => (b.clockIn || "").localeCompare(a.clockIn || ""));
      notYet.sort((a, b) => a.name.localeCompare(b.name));
      setDone(done);
      setNotYet(notYet);
    } catch (e) {
      console.error("❌ Pantauan hari ini:", e);
      toast.error("Gagal memuat pantauan hari ini");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // setTimeout: muat pertama lewat task terpisah — setState tidak sinkron
    // di dalam effect body (react-hooks/set-state-in-effect).
    const kick = setTimeout(load, 0);
    // Segarkan tiap 5 menit (dulu 1 menit): panel ini memanggil 6 query
    // sekaligus, dan bila dibiarkan terbuka terus interval 1 menit ikut
    // menyumbang kuota egress Supabase. Polling juga berhenti saat tab
    // tidak terlihat — panel ini menarik SEMUA absensi hari ini.
    let id = setInterval(load, 300000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        clearInterval(id);
        id = null;
      } else if (!id) {
        load();
        id = setInterval(load, 300000);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(kick);
      if (id) clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const showTimes = (status) => status === "hadir" || status === "terlambat";

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.03)] p-5">
      {/* Header: judul + badge Live di kiri, tanggal + Lihat Jadwal di kanan.
          flex-wrap supaya di HP tanggal/tombol turun ke baris kedua. */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <Calendar size={16} className="text-blue-600 shrink-0" />
          <h3 className="text-[15px] font-semibold text-slate-900 whitespace-nowrap">Pantauan Hari Ini</h3>
          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/60 rounded-full px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Live • 1m
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-slate-500 whitespace-nowrap">{today ? fmtDate(today) : ""}</span>
          <span className="h-3.5 w-[1px] bg-slate-200" />
          <button
            type="button"
            onClick={() => navigate("/admin/schedules")}
            className="text-xs font-medium text-slate-700 hover:text-blue-600 bg-white border border-slate-200 hover:border-slate-300 px-3 py-1.5 rounded-lg transition whitespace-nowrap"
          >
            Lihat Jadwal
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[0, 1].map((i) => (
            <div key={i} className={`${cardBase} p-4`} style={{ display: "grid", gap: 12 }}>
              <div className="flex items-center justify-between">
                <Skeleton width={110} height={11} />
                <Skeleton width={40} height={18} radius={999} />
              </div>
              {[0, 1, 2].map((j) => (
                <div key={j} className="flex items-center gap-3">
                  <Skeleton width={28} height={28} radius={999} />
                  <div className="flex-1" style={{ display: "grid", gap: 6 }}>
                    <Skeleton width="52%" height={9} />
                    <Skeleton width="34%" height={8} />
                  </div>
                  <Skeleton width={44} height={18} radius={999} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : scheduledCount === 0 ? (
        <div
          className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "16px 16px" }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white border border-slate-200/80 shadow-xs flex items-center justify-center text-blue-600 shrink-0">
              <Calendar size={20} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Belum ada jadwal shift hari ini</p>
              <p className="text-xs text-slate-500 mt-0.5">Buat jadwal kerja pegawai agar kehadiran dan keterlambatan terpantau otomatis.</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate("/admin/schedules")}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition whitespace-nowrap"
            >
              + Buat Jadwal Kerja
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Sudah Absen */}
          <div className={`${cardBase} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 size={13} /> Sudah Absen
              </p>
              <span className="text-xs font-bold text-pure-white tabular-nums">{done.length}</span>
            </div>
            {done.length === 0 ? (
              <p className="text-[11px] text-slate-mist py-4 text-center">Belum ada yang absen hari ini.</p>
            ) : (
              <div>
                {done.map((r) => (
                  <div key={r.key} className="flex items-center gap-3 py-2 border-b border-white/[0.04] last:border-0">
                    <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarGradient(r.name)} flex items-center justify-center text-white text-[10px] font-bold shrink-0`}>
                      {initials(r.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-pure-white truncate">{r.name}</p>
                      <p className="text-[10px] text-slate-mist truncate">{r.position || "\u00A0"}</p>
                      <p className="text-[10px] text-slate-mist/80 truncate">{r.sub}</p>
                      {/* Lokasi absen masuk — aksen ungu */}
                      <p className="text-[10px] truncate flex items-center gap-1 mt-0.5">
                        <MapPin size={10} className="text-blue-300 shrink-0" />
                        {r.locName ? (
                          <>
                            <span className="text-blue-300 font-medium truncate">{r.locName}</span>
                            {r.locDistance != null && (
                              <span className="text-blue-300/60 shrink-0">· {Math.round(r.locDistance)} m</span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-mist/60">Lokasi: –</span>
                        )}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        <StatusBadge status={isSanggahRow(r) ? "sanggah" : r.status} />
                        <FaceBadge row={r} />
                        <OfflineBadge row={r.raw || r} />
                        <FieldBadge row={r} />
                      </div>
                      <p className="text-[10px] text-slate-mist mt-1 tabular-nums">
                        {showTimes(r.status)
                          ? `${fmtTime(r.clockIn)} – ${r.clockOut ? fmtTime(r.clockOut) : "…"}`
                          : "Tidak absen"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Belum Absen */}
          <div className={`${cardBase} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Clock size={13} /> Belum Absen
              </p>
              <span className="text-xs font-bold text-pure-white tabular-nums">{notYet.length}</span>
            </div>
            {notYet.length === 0 ? (
              <p className="text-[11px] text-emerald-300 py-4 text-center">Semua pegawai terjadwal sudah absen ✓</p>
            ) : (
              <div>
                {notYet.map((r) => (
                  <div key={r.key} className="flex items-center gap-3 py-2 border-b border-white/[0.04] last:border-0">
                    <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarGradient(r.name)} flex items-center justify-center text-white text-[10px] font-bold shrink-0`}>
                      {initials(r.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-pure-white truncate">{r.name}</p>
                      <p className="text-[10px] text-slate-mist truncate">{r.position || "\u00A0"}</p>
                      <p className="text-[10px] text-slate-mist/80 truncate">{r.sub}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      {r.ended ? (
                        <span className="text-[10px] font-semibold text-rose-300">Lewat jam shift</span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-300">Menunggu</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function AttendanceHistoryPage() {
  const { user } = useAuth();
  const [loading, setLoading]     = useState(true);
  const [mergedRows, setMergedRows] = useState([]);
  const [page, setPage]           = useState(1);

  // Filter state
  const [search, setSearch]       = useState("");
  const [statusFilter, setStatus] = useState("");
  const [dateFrom, setDateFrom]   = useState(() => {
    const now = new Date();
    return getWitaDateString(new Date(now.getFullYear(), now.getMonth(), 1)); // tanggal 1 bulan berjalan
  });
  const [dateTo, setDateTo]       = useState(getWitaDateString());
  const [exporting, setExporting] = useState(false);

  // ── Fetch: attendance + alpha turunan (jadwal tanpa absen) ────────────────
  const fetchRecords = async () => {
    setLoading(true);
    try {
      const witaToday = getWitaDateString();

      // 1. Baris attendance asli (cap besar; dataset per org-bulan kecil).
      // Kolom disebut eksplisit — select("*") ikut menarik client_integrity,
      // device_*, dan selfie_* yang tidak dipakai tabel/ekspor dan hanya
      // menambah byte egress pada setiap pemuatan.
      const attRows = await getAttendanceRange(dateFrom, dateTo);

      // 2. Anggota org (untuk nama baris turunan)
      // Tanpa filter organisasi manual di client — RLS yang membatasi per
      // peran/organisasi (pola sama dengan DashboardPage). Filter manual
      // membuat baris alpha turunan kosong bila organizationId null/mismatch.
      const members = await getProfilesBasic();
      const memberMap = Object.fromEntries((members || []).map((m) => [m.id, m]));

      // 3. Jadwal pegawai + aturan shift (untuk alpha turunan)
      const [schedRows, shiftRules] = await Promise.all([
        getSchedulesInRange(dateFrom, dateTo),
        getShiftSchedules(),
      ]);
      const workingDaySet = new Set(
        (shiftRules || []).filter((s) => s.is_working_day).map((s) => `${s.shift_code}|${s.day_of_week}`)
      );
      // Definisi lengkap shift (untuk derivasi "Pulang Cepat")
      const shiftRuleMap = new Map(
        (shiftRules || []).map((s) => [`${s.shift_code}|${s.day_of_week}`, s])
      );

      // 4. Baris attendance yang ADA: key "user_id|date"
      const attended = new Set((attRows || []).map((r) => `${r.user_id}|${r.date}`));

      // 5. Alpha turunan: jadwal kerja (tanggal ≤ hari ini) tanpa attendance.
      //    isShiftEnded: shift malam hari ini (belum lewat jam selesai,
      //    termasuk lintas malam) belum alpha — konsisten dgn Dashboard/pegawai.
      const derived = (schedRows || [])
        .filter((s) => {
          if (s.date > witaToday) return false;
          if (attended.has(`${s.user_id}|${s.date}`)) return false;
          const dow = (new Date(s.date + "T00:00:00").getDay() + 6) % 7;
          if (!workingDaySet.has(`${s.shift_code}|${dow}`)) return false;
          const rule = shiftRuleMap.get(`${s.shift_code}|${dow}`);
          return isShiftEnded(s.date, rule, new Date());
        })
        .map((s) => ({
          id: `derived-${s.user_id}-${s.date}`,
          user_id: s.user_id,
          date: s.date,
          shift_code: s.shift_code,
          attendance_status: "alpha",
          is_late: false,
          late_minutes: 0,
          clock_in_time: null,
          clock_out_time: null,
          derived: true,
          profiles: {
            full_name: memberMap[s.user_id]?.full_name,
            position: memberMap[s.user_id]?.position,
            avatar_url: memberMap[s.user_id]?.avatar_url,
          },
        }));

      // 6. Gabungkan, urutkan, lalu anotasi "Pulang Cepat" (checkout ≥15 menit
      //    sebelum jam selesai shift — crosses_midnight dihitung oleh helper).
      const merged = [...(attRows || []), ...derived].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return (b.clock_in_time || "").localeCompare(a.clock_in_time || "");
      });
      const annotated = merged.map((r) => {
        if (r.attendance_status !== "hadir" && r.attendance_status !== "terlambat") return r;
        const rule = shiftRuleMap.get(`${r.shift_code}|${getMondayFirstDayOfWeek(r.date)}`);
        if (!rule) return r;
        // Tanpa toleransi — konsisten dengan aturan potongan pulang cepat
        const early = getEarlyLeaveInfo(r.clock_out_time, r.date, rule, 0);
        return early ? { ...r, early_leave: early.earlyMinutes } : r;
      });

      setMergedRows(annotated);
      return annotated;
    } catch (err) {
      console.error("❌ fetchRecords:", err.message);
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchRecords(); }, [dateFrom, dateTo]);

  const { pullDistance, isRefreshing } = usePullToRefresh(() => fetchRecords());

  // ── Filter + pagination client-side atas dataset gabungan ────────────────
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedRows.filter((r) => {
      const eff = isSanggahRow(r) ? "sanggah" : r.attendance_status;
      if (statusFilter && eff !== statusFilter) return false;
      if (q) {
        const hay = `${r.profiles?.full_name || ""} ${r.profiles?.position || ""} ${r.profiles?.username || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedRows, statusFilter, search]);

  const total = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const records = useMemo(
    () => filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredRows, page]
  );

  useEffect(() => {
    if (page > totalPages) setPage(1);
  }, [totalPages, page]);

  const summary = useMemo(() => {
    const acc = { hadir: 0, izin: 0, sakit: 0, alpha: 0 };
    filteredRows.forEach((r) => {
      if (r.attendance_status === "hadir" || r.attendance_status === "terlambat") acc.hadir++;
      else if (r.attendance_status === "izin") acc.izin++;
      else if (r.attendance_status === "sakit") acc.sakit++;
      else if (r.attendance_status === "alpha") acc.alpha++;
    });
    return acc;
  }, [filteredRows]);

  // ── Export Excel ──────────────────────────────────────────────────────────
  const exportExcel = async () => {
    setExporting(true);
    try {
      // Ambil ulang dataset gabungan (attendance asli + alpha turunan dari
      // jadwal) saat tombol diklik, lalu terapkan filter yang sama dengan UI.
      const merged = await fetchRecords();
      // Lembur APPROVED dalam rentang yang sama (aditif — kegagalan fetch
      // lembur TIDAK boleh menggagalkan export; kolom lembur jadi kosong).
      let otMap = new Map();
      try {
        otMap = await getApprovedOvertimeByDateRange(dateFrom, dateTo);
      } catch (e) {
        console.warn("Gagal memuat lembur untuk export:", e);
      }
      const q = search.trim().toLowerCase();
      const rows = merged.filter((r) => {
        const eff = isSanggahRow(r) ? "sanggah" : r.attendance_status;
        if (statusFilter && eff !== statusFilter) return false;
        if (q) {
          const hay = `${r.profiles?.full_name || ""} ${r.profiles?.position || ""} ${r.profiles?.username || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (rows.length === 0) {
        toast.info("Tidak ada data untuk diekspor pada rentang/filter ini");
        setExporting(false);
        return;
      }

      const fmtDay = (d) =>
        new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
      const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "-");

      await exportExcelWorkbook({
        filename: `riwayat-absensi-${dateFrom}-sd-${dateTo}.xlsx`,
        sheetName: "Riwayat Absensi",
        orgName: user?.override_org?.name || user?.organization?.name,
        docTitle: `Riwayat Absensi — ${fmtDay(dateFrom)} s.d. ${fmtDay(dateTo)}`,
        header: ["Tanggal", "Nama", "Jabatan", "Absen Masuk", "Absen Pulang", "Status", "Lokasi Absen", "Terlambat (menit)", "Pulang Cepat", "Lembur (jam)", "Uang Lembur (Rp)"],
        columnMeta: [
          { align: "center", numFmt: DATE_FMT }, { align: "left" }, { align: "left" },
          { align: "center" }, { align: "center" }, { align: "center" }, { align: "left" }, { align: "right" }, { align: "center" },
          { align: "right" }, { align: "right", numFmt: RUPIAH },
        ],
        rows: rows.map((r) => [
          // Suffix Z: parse UTC midnight — tanpa ini Date tengah malam lokal
          // (UTC+8) jadi serial Excel pukul 16:00 hari sebelumnya (tanggal -1).
          new Date(r.date + "T00:00:00Z"),
          r.profiles?.full_name ?? "-",
          r.profiles?.position ?? "-",
          fmtTime(r.clock_in_time),
          fmtTime(r.clock_out_time),
          isSanggahRow(r) ? "Koreksi" : cap(r.attendance_status),
          r.location_in?.matched_location_name ?? "-",
          Number(r.late_minutes ?? 0),
          r.early_leave ? formatDuration(r.early_leave) : "-",
          (() => { const ot = otMap.get(`${r.user_id}|${r.date}`); return ot ? Number(ot.hours.toFixed(2)) : null; })(),
          (() => { const ot = otMap.get(`${r.user_id}|${r.date}`); return ot ? Number(ot.amount.toFixed(2)) : null; })(),
        ]),
      });
      toast.success(`${rows.length} baris berhasil diekspor`);
    } catch (err) {
      // Sebelumnya error ditelan total (try/finally tanpa catch) — klik tombol
      // terlihat "diam saja" tanpa file maupun pesan.
      console.error("Export Excel gagal:", err);
      toast.error(toUserMessage(err, "Gagal mengekspor Excel"));
    } finally {
      setExporting(false);
    }
  };


  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5 animate-fade-in">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* Header */}
      <div className="flex items-center justify-end gap-3">
        <button
          onClick={exportExcel}
          disabled={exporting}
          className="flex items-center gap-2.5 px-4 py-2.5 bg-electric-violet text-pure-white rounded-full text-sm font-medium hover:brightness-110 active:brightness-90 disabled:opacity-50 transition-all duration-200 shrink-0"
        >
          <Download size={15} className={exporting ? "hidden" : ""} />
          <Loader2 size={15} className={exporting ? "animate-spin" : "hidden"} />
          <span className="hidden sm:inline">{exporting ? "Mengekspor..." : "Export Excel"}</span>
          <span className="sm:hidden">{exporting ? "..." : "Export"}</span>
        </button>
      </div>

      {/* Summary Cards - Responsive: 2 cols mobile, 3 cols tablet, 4 cols desktop */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
        <SummaryCard label="Hadir"  value={summary.hadir}  accent="from-emerald-500 to-teal-700"  icon={CheckCircle2}   />
        <SummaryCard label="Izin"   value={summary.izin}   accent="from-green-yellow to-electric-violet" icon={Clock}          />
        <SummaryCard label="Sakit"  value={summary.sakit}  accent="from-green-yellow to-electric-violet"  icon={AlertTriangle}  />
        <SummaryCard label="Alpha"  value={summary.alpha}  accent="from-rose-500 to-pink-700"    icon={XCircle}        />
      </div>

      {/* Pantauan hari ini — siapa yang sudah/belum absen sesuai jadwal + shift */}
      <TodayMonitorPanel />

      {/* Filter Bar */}
      <div className={`${cardBase} p-4`}>
        <div className="flex flex-col md:flex-row gap-3">
          {/* Search - Full width on mobile, flex-1 on desktop */}
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist" />
            <input
              type="text"
              placeholder="Cari nama..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className={`w-full pl-10 pr-4 py-2 ${inputBase}`}
            />
          </div>

          {/* Filters row - wraps on smaller screens */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Status filter */}
            <div className="relative">
              <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist pointer-events-none" />
              <select
                value={statusFilter}
                onChange={e => setStatus(e.target.value)}
                className={`pl-9 pr-4 py-2 ${inputBase} appearance-none w-full sm:w-auto sm:min-w-[160px]`}
              >
                {STATUS_OPTIONS.map(o => (
                  <option key={o.value} value={o.value} className="bg-obsidian">{o.label}</option>
                ))}
              </select>
            </div>

            {/* Date filters grouped */}
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
              <span className="text-xs text-slate-mist uppercase tracking-wider whitespace-nowrap">Dari</span>
              <input
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className={`${inputBase} [color-scheme:dark] w-full sm:w-auto`}
              />
              <span className="text-xs text-slate-mist uppercase tracking-wider whitespace-nowrap">Sampai</span>
              <input
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className={`${inputBase} [color-scheme:dark] w-full sm:w-auto`}
              />
            </div>

            {/* Refresh */}
            <button
              onClick={() => fetchRecords(true)}
              className="bg-electric-violet text-pure-white p-2 rounded-full hover:brightness-110 active:brightness-90 transition-all duration-200 shrink-0"
              aria-label="Refresh"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Tabel / Cards */}
      <div className={`${cardBase} overflow-hidden`}>

        {loading ? (
          <div>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 sm:px-6 py-4"
                style={{ borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                <Skeleton dark width={34} height={34} radius={999} />
                <div className="flex-1 min-w-0" style={{ display: "grid", gap: 7 }}>
                  <Skeleton dark width="30%" height={10} />
                  <Skeleton dark width="44%" height={9} />
                </div>
                <Skeleton dark width={70} height={10} />
                <Skeleton dark width={64} height={22} radius={999} />
              </div>
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="design-empty flex flex-col items-center gap-3">
            <div className="design-empty-icon">
              <Inbox size={32} />
            </div>
            <div>
              <p className="text-pure-white/60 font-medium">Tidak ada data pada rentang tanggal ini</p>
              <p className="design-empty-text text-xs mt-1">Coba ubah filter tanggal atau status</p>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="design-table-header">
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Tanggal</th>
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Nama</th>
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Absen Masuk</th>
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Absen Pulang</th>
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Status</th>
                    <th className="text-left py-3 px-4 font-semibold text-slate-mist text-xs uppercase tracking-wider">Terlambat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {records.map(r => (
                    <tr key={r.id} className="hover:bg-white/[0.03] transition-all">
                      <td className="py-3 px-4 text-pure-white/70">
                        {fmtDate(r.date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br ${avatarGradient(r.profiles?.full_name)} flex items-center justify-center text-pure-white text-xs font-bold shadow shrink-0`}>
                            {r.profiles?.avatar_url ? (
                              <img
                                src={r.profiles.avatar_url}
                                alt={r.profiles?.full_name || "Foto profil"}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              initials(r.profiles?.full_name)
                            )}
                          </div>
                          <span className="font-medium text-pure-white">
                            {r.profiles?.full_name ?? "–"}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-emerald-300 tabular-nums">
                        {clockDisplay(r.clock_in_time, r.attendance_status)}
                      </td>
                      <td className="py-3 px-4 font-mono text-rose-300 tabular-nums">
                        {clockDisplay(r.clock_out_time, r.attendance_status)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusBadge status={isSanggahRow(r) ? "sanggah" : r.attendance_status} />
                          <FieldBadge row={r} />
                        </div>
                        {r.early_leave ? (
                          <div className="text-[9px] font-semibold text-cyan-300 mt-1">
                            ⚡ Pulang Cepat {formatDuration(r.early_leave)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        {r.is_late ? (
                          <span className="text-xs text-green-yellow font-medium">
                            +{r.late_minutes} menit
                          </span>
                        ) : (
                          <span className="text-xs text-slate-mist">–</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-white/[0.06] pb-28">
              {records.map(r => (
                <div key={r.id} className="p-4 hover:bg-white/[0.03] transition-all">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br ${avatarGradient(r.profiles?.full_name)} flex items-center justify-center text-white text-xs font-bold shadow shrink-0`}>
                      {r.profiles?.avatar_url ? (
                        <img
                          src={r.profiles.avatar_url}
                          alt={r.profiles?.full_name || "Foto profil"}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        initials(r.profiles?.full_name)
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-pure-white truncate">{r.profiles?.full_name ?? "–"}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          <StatusBadge status={isSanggahRow(r) ? "sanggah" : r.attendance_status} />
                          <FieldBadge row={r} />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-2 text-xs text-slate-mist">
                        <Calendar size={11} />
                        {fmtDate(r.date)}
                      </div>
                      <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                        <div className="bg-onyx rounded-2xl p-2">
                          <p className="text-slate-mist uppercase tracking-wider text-[10px]">Masuk</p>
                          <p className="text-emerald-300 font-mono tabular-nums mt-0.5">{clockDisplay(r.clock_in_time, r.attendance_status)}</p>
                        </div>
                        <div className="bg-onyx rounded-2xl p-2">
                          <p className="text-slate-mist uppercase tracking-wider text-[10px]">Pulang</p>
                          <p className="text-rose-300 font-mono tabular-nums mt-0.5">{clockDisplay(r.clock_out_time, r.attendance_status)}</p>
                        </div>
                      </div>
                      {r.is_late && (
                        <p className="text-xs text-green-yellow mt-2 font-medium">
                          ⚠ Terlambat +{r.late_minutes} menit
                        </p>
                      )}
                      {r.early_leave ? (
                        <p className="text-xs text-cyan-300 mt-2 font-medium">
                          ⚡ Pulang Cepat {formatDuration(r.early_leave)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Pagination */}
        {!loading && totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.06] gap-2">
            <p className="text-xs text-slate-mist">
              Menampilkan {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{Math.min(total, page * PAGE_SIZE)} dari {total} data · Halaman <span className="text-pure-white font-medium">{page}</span> dari {totalPages}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="min-w-11 min-h-11 p-2 rounded-full border border-white/10 border-gradient bg-transparent text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all flex items-center justify-center"
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="min-w-11 min-h-11 p-2 rounded-full border border-white/10 border-gradient bg-transparent text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all flex items-center justify-center"
                aria-label="Halaman berikutnya"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

