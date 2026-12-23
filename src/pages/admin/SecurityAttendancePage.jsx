// src/pages/admin/SecurityAttendancePage.jsx
// Pantauan kecurangan absensi (fake GPS, akurasi mencurigakan, dll).
// Membaca dua sumber yang sudah ada di DB:
//   1. attendance_security_events — jejak percobaan yang DITOLAK
//   2. attendance dengan mock_flag = true — absen yang lolos tapi ditandai
// RLS yang membatasi per instansi; tidak ada filter org manual di client.
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { getSecurityEvents, getMockFlaggedAttendance, getSecurityEventsPage, getMockFlaggedAttendancePage, getSecurityEventsSummary, getFlaggedUserIds } from "../../services/securityService";
import { getProfilesBasic } from "../../services/attendanceService";
import { useAuth } from "../../context/AuthContext";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { exportExcelWorkbook, DATE_FMT } from "../../services/excelExport";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import BottomSheet from "../../components/BottomSheet";
import Skeleton from "../../components/Skeleton";
import {
  ShieldAlert, ShieldCheck, Search, Download, Loader2, RefreshCw,
  AlertTriangle, XCircle, Smartphone, Clock, Inbox, Filter,
} from "lucide-react";

const cardBase = "design-card";
const inputBase = "design-input";
const sectionTitle = "design-section-title";
const sectionSub = "design-section-sub";

const PAGE_SIZE = 15; // mode cari: potong client atas seluruh hasil
const SERVER_PAGE_SIZE = 50; // mode jelajah: satu halaman server

const getWitaDateString = (date = new Date()) => {
  const witaMs = date.getTime() + 8 * 60 * 60 * 1000;
  return new Date(witaMs).toISOString().split("T")[0];
};

const daysAgoWita = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return getWitaDateString(d);
};

// Label manusiawi untuk event_type di DB.
const EVENT_LABEL = {
  MOCK_REJECTED: "Fake GPS terdeteksi",
  MOCK_FLAGGED: "Fake GPS (ditandai)",
  SUSPICIOUS_ACCURACY: "Akurasi GPS mencurigakan",
  FAKE_LOCATION_REJECTED: "Lokasi palsu (heuristik)",
  APP_INTEGRITY_MISSING: "Aplikasi perlu diperbarui",
  VELOCITY_FLAGGED: "Kecepatan tidak wajar",
  BINDING_REJECTED: "Perangkat tidak terdaftar",
  TIME_TAMPER_REJECTED: "Manipulasi jam terdeteksi",
  TIME_CHECK_FAILED: "Pemeriksaan jam tidak selesai",
  TIME_CHECK_PLUGIN_MISSING: "Pemeriksaan jam: modul belum ada di app",
};

// Baris lama: TIME_TAMPER_REJECTED pernah dipakai juga untuk check_failed &
// plugin_missing (bukan manipulasi nyata). Koreksi judulnya agar admin
// tidak salah simpul ada kecurangan; clock_skew tetap "manipulasi jam".
const eventTitle = (e) => {
  const base = EVENT_LABEL[e.event_type] || e.event_type;
  if (e.event_type === "TIME_TAMPER_REJECTED") {
    const v = e.violations || [];
    if (v.includes("plugin_missing")) return EVENT_LABEL.TIME_CHECK_PLUGIN_MISSING;
    if (v.includes("check_failed")) return EVENT_LABEL.TIME_CHECK_FAILED;
  }
  return base;
};

const EVENT_OPTIONS = [
  { value: "", label: "Semua Jenis" },
  ...Object.entries(EVENT_LABEL).map(([value, label]) => ({ value, label })),
];

const SEVERITY_OPTIONS = [
  { value: "", label: "Semua Tingkat" },
  { value: "critical", label: "Kritis" },
  { value: "warning", label: "Peringatan" },
  { value: "info", label: "Info" },
];

const SEVERITY_STYLE = {
  critical: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
  warning: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
  info: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
};

const fmtDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString("id-ID", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar",
      })
    : "–";

const fmtDate = (dateStr) =>
  dateStr
    ? new Date(dateStr + "T00:00:00Z").toLocaleDateString("id-ID", {
        day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Makassar",
      })
    : "–";

const fmtTime = (iso) =>
  iso
    ? new Date(iso).toLocaleTimeString("id-ID", {
        hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar",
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

function SummaryCard({ label, value, accent, icon: Icon }) {
  return (
    <div className={`${cardBase} p-4 flex items-center gap-3`}>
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

function SeverityBadge({ severity }) {
  const cls = SEVERITY_STYLE[severity] || SEVERITY_STYLE.info;
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold ring-1 ${cls}`}>
      {severity === "critical" ? <XCircle size={10} /> : <AlertTriangle size={10} />}
      {(severity || "info").toUpperCase()}
    </span>
  );
}

export default function SecurityAttendancePage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [events, setEvents] = useState([]);
  const [flagged, setFlagged] = useState([]);
  const [memberMap, setMemberMap] = useState({});

  const [dateFrom, setDateFrom] = useState(daysAgoWita(29));
  const [dateTo, setDateTo] = useState(getWitaDateString());
  const [eventType, setEventType] = useState("");
  const [severity, setSeverity] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [flaggedPage, setFlaggedPage] = useState(1);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [flaggedTotal, setFlaggedTotal] = useState(0);
  // Pencarian nama tidak ada di tabel event — saat mencari, ambil semua
  // (per halaman 500) lalu saring di client; debounce agar tiap ketikan
  // tidak memicu fetch.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [summaryEvents, setSummaryEvents] = useState([]);
  const [flaggedUserIds, setFlaggedUserIds] = useState([]);
  const summaryKeyRef = useRef(null);
  const [exporting, setExporting] = useState(false);
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
      setFlaggedPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      // Rentang tanggal kosong (input dikosongkan) → fallback ke default.
      const fromDate = dateFrom || daysAgoWita(29);
      const toDate = dateTo || getWitaDateString();
      const fromIso = `${fromDate}T00:00:00+08:00`;
      const toIso = `${toDate}T23:59:59+08:00`;
      const searching = debouncedSearch.trim().length > 0;

      // Ringkasan memakai kolom minimal (tanpa JSONB signal) agar angka
      // "hari ini / terlibat" tetap benar walau daftar dipaginasi server.
      // Hanya di-fetch saat rentang tanggal berubah, bukan saat ganti halaman.
      const summaryKey = `${fromIso}|${toIso}`;
      const summaryPromise = summaryKeyRef.current === summaryKey
        ? Promise.resolve()
        : (summaryKeyRef.current = summaryKey,
          Promise.all([
            getSecurityEventsSummary(fromIso, toIso).then(setSummaryEvents),
            getFlaggedUserIds(fromDate, toDate).then(setFlaggedUserIds),
          ]).catch(() => { summaryKeyRef.current = null; }));

      const [eventsRes, flaggedRes, profs] = await Promise.all([
        searching
          ? getSecurityEvents(fromIso, toIso).then((rows) => ({ rows, total: rows.length }))
          : getSecurityEventsPage({ fromIso, toIso, page, pageSize: SERVER_PAGE_SIZE, eventType, severity }),
        searching
          ? getMockFlaggedAttendance(fromDate, toDate).then((rows) => ({ rows, total: rows.length }))
          : getMockFlaggedAttendancePage({ dateFrom: fromDate, dateTo: toDate, page: flaggedPage, pageSize: SERVER_PAGE_SIZE }),
        getProfilesBasic(),
      ]);
      await summaryPromise;

      setEvents(eventsRes.rows || []);
      setEventsTotal(eventsRes.total || 0);
      setFlagged(flaggedRes.rows || []);
      setFlaggedTotal(flaggedRes.total || 0);
      setMemberMap(Object.fromEntries((profs || []).map((p) => [p.id, p])));
    } catch (e) {
      console.error("❌ Gagal memuat data keamanan absensi:", e);
      toast.error(toUserMessage(e, "Gagal memuat data keamanan absensi"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateFrom, dateTo, debouncedSearch, page, flaggedPage, eventType, severity]);

  useEffect(() => {
    // setTimeout: hindari setState sinkron di body effect (pola halaman lain).
    // Polling 5 menit (dulu 1 menit), mode silent agar panel tidak berkedip.
    const kick = setTimeout(load, 0);
    // Polling berhenti saat tab tidak terlihat: tiap siklus menarik hingga
    // 2×1000 baris, jadi polling "tak terlihat" adalah egress terbuang.
    let id = setInterval(() => load(true), 300000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        clearInterval(id);
        id = null;
      } else if (!id) {
        load(true);
        id = setInterval(() => load(true), 300000);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(kick);
      if (id) clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const { pullDistance, isRefreshing } = usePullToRefresh(() => load(true));

  const nameOf = (userId) => memberMap[userId]?.full_name || "–";
  const positionOf = (userId) => memberMap[userId]?.position || "";

  // Filter client-side: jenis, severity, pencarian nama.
  // Lookup nama di-inline (bukan lewat nameOf) agar dependency useMemo akurat.
  const filteredEvents = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return events.filter((e) => {
      if (eventType && e.event_type !== eventType) return false;
      if (severity && e.severity !== severity) return false;
      if (!q) return true;
      const name = (memberMap[e.user_id]?.full_name || "").toLowerCase();
      return name.includes(q) || (e.device_visitor_id || "").toLowerCase().includes(q);
    });
  }, [events, eventType, severity, debouncedSearch, memberMap]);

  const filteredFlagged = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return flagged;
    return flagged.filter((a) => (memberMap[a.user_id]?.full_name || "").toLowerCase().includes(q));
  }, [flagged, debouncedSearch, memberMap]);

  const searching = debouncedSearch.trim().length > 0;
  // Mode jelajah: total dari count exact server; mode cari: total hasil saring.
  const totalPages = Math.max(1, Math.ceil((searching ? filteredEvents.length : eventsTotal) / (searching ? PAGE_SIZE : SERVER_PAGE_SIZE)));
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [totalPages]);
  const safePage = Math.min(page, totalPages);
  const pagedEvents = searching
    ? filteredEvents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
    : filteredEvents;
  const flaggedTotalPages = Math.max(1, Math.ceil((searching ? filteredFlagged.length : flaggedTotal) / (searching ? PAGE_SIZE : SERVER_PAGE_SIZE)));
  useEffect(() => { if (flaggedPage > flaggedTotalPages) setFlaggedPage(flaggedTotalPages); }, [flaggedTotalPages]);
  const safeFlaggedPage = Math.min(flaggedPage, flaggedTotalPages);
  const pagedFlagged = searching
    ? filteredFlagged.slice((safeFlaggedPage - 1) * PAGE_SIZE, safeFlaggedPage * PAGE_SIZE)
    : filteredFlagged;

  // Ringkasan dari summaryEvents (seluruh rentang, kolom minimal) +
  // flaggedTotal server — bukan dari halaman yang sedang tampil.
  const today = getWitaDateString();
  const todayCount = summaryEvents.filter((e) => getWitaDateString(new Date(e.created_at)) === today).length;
  const uniquePeople = new Set([
    ...summaryEvents.map((e) => e.user_id).filter(Boolean),
    ...flaggedUserIds,
  ]).size;
  const highestSeverity = summaryEvents.some((e) => e.severity === "critical")
    ? "critical"
    : summaryEvents.some((e) => e.severity === "warning")
      ? "warning"
      : summaryEvents.length
        ? "info"
        : "–";

  const handleExport = async (kind) => {
    setExporting(true);
    const fromDate = dateFrom || daysAgoWita(29);
    const toDate = dateTo || getWitaDateString();
    const fromIso = `${fromDate}T00:00:00+08:00`;
    const toIso = `${toDate}T23:59:59+08:00`;
    try {
      const orgName = user?.override_org?.name || user?.organization?.name || "e-Hadir";

      if (kind === "events") {
        const exportEvents = searching ? filteredEvents : await getSecurityEvents(fromIso, toIso).then((rows) =>
          rows.filter((e) => (!eventType || e.event_type === eventType) && (!severity || e.severity === severity)));
        if (!exportEvents.length) {
          toast.info("Tidak ada data pelanggaran untuk diekspor");
          return;
        }
        await exportExcelWorkbook({
          filename: `keamanan-absensi-${dateFrom}-sd-${dateTo}.xlsx`,
          sheetName: "Pelanggaran",
          orgName,
          docTitle: "Laporan Keamanan Absensi",
          header: ["Waktu", "Nama", "Jabatan", "Jenis", "Tingkat", "Akurasi (m)", "Device", "Versi App", "Runtime", "Platform", "Pelanggaran"],
          columnMeta: [
            {}, {}, {}, {}, {}, { align: "right" }, {}, { align: "right" }, {}, {}, { wrap: true },
          ],
          rows: exportEvents.map((e) => [
            new Date(e.created_at),
            nameOf(e.user_id),
            positionOf(e.user_id),
            eventTitle(e),
            e.severity || "info",
            e.accuracy ?? null,
            e.device_visitor_id || "–",
            e.app_version_code ?? null,
            e.runtime || "–",
            e.platform || "–",
            (e.violations || []).join(", "),
          ]),
        });
        toast.success(`${exportEvents.length} baris pelanggaran diekspor`);
      } else {
        const exportFlagged = searching ? filteredFlagged : await getMockFlaggedAttendance(fromDate, toDate);
        if (!exportFlagged.length) {
          toast.info("Tidak ada absen berflag untuk diekspor");
          return;
        }
        await exportExcelWorkbook({
          filename: `absen-berflag-${dateFrom}-sd-${dateTo}.xlsx`,
          sheetName: "Absen Berflag",
          orgName,
          docTitle: "Laporan Absen Berflag",
          header: ["Tanggal", "Nama", "Jabatan", "Masuk", "Pulang", "Lokasi", "Jarak (m)", "Akurasi (m)", "Mock", "Emulator", "Rooted", "Verdict", "Kecepatan (km/jam)"],
          columnMeta: [
            { numFmt: DATE_FMT }, {}, {}, {}, {}, {}, { align: "right" }, { align: "right" },
            { align: "center" }, { align: "center" }, { align: "center" }, {}, { align: "right" },
          ],
          rows: exportFlagged.map((a) => [
            new Date(a.date + "T00:00:00Z"),
            nameOf(a.user_id),
            positionOf(a.user_id),
            fmtTime(a.clock_in_time),
            fmtTime(a.clock_out_time),
            a.location_in?.matched_location_name || "–",
            a.location_in?.distance_from_location ?? a.location_in?.distance_from_puskesmas ?? null,
            a.location_in?.accuracy ?? null,
            a.client_integrity?.mock_detected ? "Ya" : "Tidak",
            a.client_integrity?.emulator ? "Ya" : "Tidak",
            a.client_integrity?.rooted ? "Ya" : "Tidak",
            a.integrity_verdict || "–",
            a.client_integrity?.velocity?.speed_kmh ?? null,
          ]),
        });
        toast.success(`${exportFlagged.length} baris absen berflag diekspor`);
      }
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal mengekspor"));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* Header — judul halaman ada di banner ungu atas (Header.jsx);
          di sini hanya tombol aksi */}
      <div className="flex items-center justify-end gap-2 flex-wrap">
        <button
          onClick={() => load()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-electric-violet text-pure-white rounded-full text-sm font-medium hover:brightness-110 disabled:opacity-60"
        >
          <RefreshCw size={15} className={loading || refreshing ? "animate-spin" : ""} />
          <span className="hidden sm:inline">Muat ulang</span>
        </button>
      </div>

      {/* Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SummaryCard label="Penolakan Hari Ini" value={todayCount} accent="from-rose-500 to-pink-700" icon={ShieldAlert} />
        <SummaryCard label="Absen Berflag" value={flaggedTotal} accent="from-amber-500 to-orange-700" icon={AlertTriangle} />
        <SummaryCard label="Pegawai Terlibat" value={uniquePeople} accent="from-electric-violet to-deep-indigo" icon={Smartphone} />
        <SummaryCard label="Tingkat Tertinggi" value={highestSeverity === "critical" ? "Kritis" : highestSeverity === "warning" ? "Waspada" : highestSeverity === "info" ? "Info" : "–"} accent="from-sky-500 to-blue-700" icon={ShieldCheck} />
      </div>

      {/* Filter */}
      <div className={`${cardBase} p-4`}>
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Cari nama pegawai atau device…"
              className={`${inputBase} pl-10`}
            />
          </div>
          <div className="relative">
            <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-mist pointer-events-none" />
            <select
              value={eventType}
              onChange={(e) => { setEventType(e.target.value); setPage(1); }}
              className={`${inputBase} pl-9 appearance-none w-full sm:w-[220px]`}
            >
              {EVENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <select
            value={severity}
            onChange={(e) => { setSeverity(e.target.value); setPage(1); }}
            className={`${inputBase} appearance-none w-full sm:w-[150px]`}
            title="Tingkat keparahan"
          >
            {SEVERITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${inputBase} w-full sm:w-[150px] `}
            title="Dari tanggal"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`${inputBase} w-full sm:w-[150px] `}
            title="Sampai tanggal"
          />
        </div>
      </div>

      {/* Panel A — Riwayat pelanggaran */}
      <div className={`${cardBase} overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-1 h-4 rounded-full bg-rose-500 shrink-0" />
            <h3 className="text-sm font-bold text-pure-white truncate">Riwayat Pelanggaran</h3>
            <span className="text-[10px] text-slate-mist shrink-0">{searching ? filteredEvents.length : eventsTotal} kejadian</span>
          </div>
          <button
            onClick={() => handleExport("events")}
            disabled={exporting || !filteredEvents.length}
            className="inline-flex items-center gap-2 px-3 py-2 bg-electric-violet text-pure-white rounded-full text-xs font-medium hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>

        {loading ? (
          <div>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5"
                style={{ borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                <Skeleton dark width={30} height={30} radius={999} />
                <div className="flex-1 min-w-0" style={{ display: "grid", gap: 7 }}>
                  <Skeleton dark width="46%" height={11} />
                  <Skeleton dark width="64%" height={9} />
                </div>
                <Skeleton dark width={70} height={20} radius={999} />
              </div>
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-mist">
            <Inbox size={26} className="mx-auto mb-2 opacity-50" />
            Belum ada percobaan pelanggaran pada rentang tanggal ini.
          </div>
        ) : (
          <>
            <div className="divide-y divide-white/[0.06]">
              {pagedEvents.map((e) => (
                <button
                  key={e.id}
                  onClick={() => setDetail({ kind: "event", data: e })}
                  className="w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarGradient(nameOf(e.user_id))} flex items-center justify-center text-white text-[10px] font-bold shrink-0`}>
                    {initials(nameOf(e.user_id))}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-semibold text-pure-white truncate">{nameOf(e.user_id)}</p>
                      <SeverityBadge severity={e.severity} />
                    </div>
                    <p className="text-[11px] text-slate-mist mt-0.5 truncate">
                      {eventTitle(e)}
                      {e.accuracy != null ? ` · akurasi ${Math.round(e.accuracy)} m` : ""}
                      {(e.violations || []).length ? ` · ${(e.violations || []).join(", ")}` : ""}
                    </p>
                    <p className="text-[10px] text-slate-mist/70 mt-0.5 flex items-center gap-1">
                      <Clock size={9} /> {fmtDateTime(e.created_at)}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-mist/60 shrink-0">Detail</span>
                </button>
              ))}
            </div>

            {(
              <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.06]">
                <span className="text-[10px] text-slate-mist">
                  Menampilkan {pagedEvents.length === 0 ? 0 : (safePage - 1) * (searching ? PAGE_SIZE : SERVER_PAGE_SIZE) + 1}–{(safePage - 1) * (searching ? PAGE_SIZE : SERVER_PAGE_SIZE) + pagedEvents.length} dari {searching ? filteredEvents.length : eventsTotal} · Halaman {safePage} dari {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="min-w-11 min-h-11 px-3 py-1.5 rounded-full border border-white/10 text-xs text-slate-mist disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="min-w-11 min-h-11 px-3 py-1.5 rounded-full border border-white/10 text-xs text-slate-mist disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Panel B — Absen berflag */}
      <div className={`${cardBase} overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-1 h-4 rounded-full bg-amber-500 shrink-0" />
            <h3 className="text-sm font-bold text-pure-white truncate">Absen Berflag</h3>
            <span className="text-[10px] text-slate-mist shrink-0">{searching ? filteredFlagged.length : flaggedTotal} baris</span>
          </div>
          <button
            onClick={() => handleExport("flagged")}
            disabled={exporting || !filteredFlagged.length}
            className="inline-flex items-center gap-2 px-3 py-2 bg-electric-violet text-pure-white rounded-full text-xs font-medium hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>

        {loading ? (
          <div>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5"
                style={{ borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                <Skeleton dark width={30} height={30} radius={999} />
                <div className="flex-1 min-w-0" style={{ display: "grid", gap: 7 }}>
                  <Skeleton dark width="44%" height={11} />
                  <Skeleton dark width="60%" height={9} />
                </div>
                <Skeleton dark width={64} height={20} radius={999} />
              </div>
            ))}
          </div>
        ) : filteredFlagged.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-mist">
            <ShieldCheck size={26} className="mx-auto mb-2 opacity-50" />
            Tidak ada absen yang ditandai pada rentang tanggal ini.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {pagedFlagged.map((a) => {
              const ci = a.client_integrity || {};
              const loc = a.location_in || {};
              return (
                <button
                  key={a.id}
                  onClick={() => setDetail({ kind: "attendance", data: a })}
                  className="w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarGradient(nameOf(a.user_id))} flex items-center justify-center text-white text-[10px] font-bold shrink-0`}>
                    {initials(nameOf(a.user_id))}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-semibold text-pure-white truncate">{nameOf(a.user_id)}</p>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30">
                        <AlertTriangle size={9} /> DITANDAI
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-mist mt-0.5 truncate">
                      {fmtDate(a.date)} · {fmtTime(a.clock_in_time)}–{fmtTime(a.clock_out_time)}
                      {loc.matched_location_name ? ` · ${loc.matched_location_name}` : ""}
                      {loc.distance_from_location != null ? ` · ${Math.round(loc.distance_from_location)} m` : ""}
                    </p>
                    <p className="text-[10px] text-slate-mist/70 mt-0.5 truncate">
                      {[
                        ci.mock_detected ? "mock GPS" : null,
                        ci.emulator ? "emulator" : null,
                        ci.rooted ? "rooted" : null,
                        ci.velocity && ci.velocity.ok === false ? `kecepatan ${Math.round(ci.velocity.speed_kmh || 0)} km/jam` : null,
                      ].filter(Boolean).join(" · ") || "sinyal mencurigakan"}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-mist/60 shrink-0">Detail</span>
                </button>
              );
            })}
          </div>
        )}
        {!loading && (searching ? filteredFlagged.length : flaggedTotal) > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.06]">
            <span className="text-[10px] text-slate-mist">
              Menampilkan {pagedFlagged.length === 0 ? 0 : (safeFlaggedPage - 1) * (searching ? PAGE_SIZE : SERVER_PAGE_SIZE) + 1}–{(safeFlaggedPage - 1) * (searching ? PAGE_SIZE : SERVER_PAGE_SIZE) + pagedFlagged.length} dari {searching ? filteredFlagged.length : flaggedTotal} · Halaman {safeFlaggedPage} dari {flaggedTotalPages}
            </span>
            {flaggedTotalPages > 1 && (
              <div className="flex gap-2">
                <button type="button"
                  onClick={() => setFlaggedPage((p) => Math.max(1, p - 1))}
                  disabled={safeFlaggedPage <= 1}
                  className="min-w-11 min-h-11 px-3 py-1.5 rounded-full border border-white/10 text-xs text-slate-mist disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button type="button"
                  onClick={() => setFlaggedPage((p) => Math.min(flaggedTotalPages, p + 1))}
                  disabled={safeFlaggedPage >= flaggedTotalPages}
                  className="min-w-11 min-h-11 px-3 py-1.5 rounded-full border border-white/10 text-xs text-slate-mist disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Detail */}
      <BottomSheet
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.kind === "event" ? "Detail Pelanggaran" : "Detail Absen Berflag"}
        subtitle={detail ? nameOf(detail.data.user_id) : ""}
      >
        {detail && (
          <div className="space-y-3 pb-2">
            {detail.kind === "event" ? (
              <>
                <DetailRow label="Waktu" value={fmtDateTime(detail.data.created_at)} />
                <DetailRow label="Jenis" value={eventTitle(detail.data)} />
                <DetailRow label="Tingkat" value={(detail.data.severity || "info").toUpperCase()} />
                <DetailRow label="Pegawai" value={nameOf(detail.data.user_id)} />
                <DetailRow label="Jabatan" value={positionOf(detail.data.user_id) || "–"} />
                <DetailRow label="Akurasi GPS" value={detail.data.accuracy != null ? `${Math.round(detail.data.accuracy)} m` : "–"} />
                <DetailRow label="Koordinat" value={detail.data.latitude != null && detail.data.longitude != null ? `${detail.data.latitude}, ${detail.data.longitude}` : "–"} />
                <DetailRow label="Pelanggaran" value={(detail.data.violations || []).join(", ") || "–"} />
                <DetailRow label="Device ID" value={detail.data.device_visitor_id || "–"} />
                <DetailRow label="Versi App" value={detail.data.app_version_code != null ? String(detail.data.app_version_code) : "–"} />
                <DetailRow label="Runtime / Platform" value={`${detail.data.runtime || "–"} / ${detail.data.platform || "–"}`} />
                {detail.data.signal && (
                  <div className="rounded-2xl bg-white/5 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-slate-mist mb-1.5">Sinyal Mentah</p>
                    <pre className="text-[10px] text-slate-mist whitespace-pre-wrap break-all font-mono">
                      {JSON.stringify(detail.data.signal, null, 2)}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <>
                <DetailRow label="Tanggal" value={fmtDate(detail.data.date)} />
                <DetailRow label="Pegawai" value={nameOf(detail.data.user_id)} />
                <DetailRow label="Jabatan" value={positionOf(detail.data.user_id) || "–"} />
                <DetailRow label="Jam Masuk / Pulang" value={`${fmtTime(detail.data.clock_in_time)} – ${fmtTime(detail.data.clock_out_time)}`} />
                <DetailRow label="Status" value={(detail.data.attendance_status || "–").toUpperCase()} />
                <DetailRow label="Lokasi Cocok" value={detail.data.location_in?.matched_location_name || "–"} />
                <DetailRow label="Jarak" value={detail.data.location_in?.distance_from_location != null ? `${Math.round(detail.data.location_in.distance_from_location)} m` : "–"} />
                <DetailRow label="Akurasi" value={detail.data.location_in?.accuracy != null ? `${Math.round(detail.data.location_in.accuracy)} m` : "–"} />
                <DetailRow label="Altitude" value={detail.data.location_in?.altitude != null ? `${detail.data.location_in.altitude} m` : "–"} />
                <DetailRow label="Koordinat Masuk" value={detail.data.location_in?.latitude != null ? `${detail.data.location_in.latitude}, ${detail.data.location_in.longitude}` : "–"} />
                <DetailRow label="Verdict Integritas" value={detail.data.integrity_verdict || "–"} />
                <DetailRow label="Mock / Emulator / Rooted" value={[
                  detail.data.client_integrity?.mock_detected ? "Mock GPS" : null,
                  detail.data.client_integrity?.emulator ? "Emulator" : null,
                  detail.data.client_integrity?.rooted ? "Rooted" : null,
                ].filter(Boolean).join(", ") || "Tidak ada"} />
                <DetailRow label="Aplikasi Mock" value={detail.data.client_integrity?.mock_apps || "–"} />
                <DetailRow label="Kecepatan" value={detail.data.client_integrity?.velocity ? `${Math.round(detail.data.client_integrity.velocity.speed_kmh || 0)} km/jam (maks ${detail.data.client_integrity.velocity.max_kmh || "–"})` : "–"} />
                <DetailRow label="Device" value={detail.data.device_name || detail.data.device_visitor_id || "–"} />
                <div className="rounded-2xl bg-white/5 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-mist mb-1.5">Sinyal Integritas</p>
                  <pre className="text-[10px] text-slate-mist whitespace-pre-wrap break-all font-mono">
                    {JSON.stringify(detail.data.client_integrity || {}, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

function DetailRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl bg-white/5 px-3 py-2.5">
      <span className="text-[11px] text-slate-mist shrink-0">{label}</span>
      <span className="text-[11px] font-semibold text-pure-white text-right break-all">{value}</span>
    </div>
  );
}
