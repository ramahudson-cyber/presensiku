import { useState, useEffect } from "react";
import { getLeaveRequestsPage, getLeaveRequests, getLeaveCounts, getLeaveTypeCounts, approveLeaveRequest, rejectLeaveRequest, countLeaveDays } from "../../services/leaveService";
import { useAuth } from "../../context/AuthContext";
import { exportExcelWorkbook, DATE_FMT } from "../../services/excelExport";
import { getWitaMonthKey } from "../../lib/shiftTime";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import Skeleton from "../../components/Skeleton";
import BottomSheet from "../../components/BottomSheet";

/* ═══ Premium badge config — light tokens ═══ */
const STATUS = {
  pending:   { label: "Menunggu", color: "#6d28d9", bg: "rgba(109,40,217,0.08)", border: "rgba(109,40,217,0.25)" },
  approved:  { label: "Disetujui", color: "#059669", bg: "rgba(5,150,105,0.08)", border: "rgba(5,150,105,0.22)" },
  rejected:  { label: "Ditolak",  color: "#e11d48", bg: "rgba(225,29,72,0.08)", border: "rgba(225,29,72,0.22)" },
};

/* ═══ Inline Phosphor-style SVG icons (size bisa diatur) ═══ */
const IconClipboard = ({ size = 28 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M10 9h4M10 13h4M10 17h4"/></svg>;
const IconClipboardCheck = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 14l2 2 4-4"/></svg>;
const IconChart = ({ size = 28 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5z"/><path d="M10 15l-2-2 2-2"/><path d="M14 13l2 2-2 2"/></svg>;
const IconClock = ({ size = 24 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>;
const IconCheck = ({ size = 24 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>;
const IconX = ({ size = 24 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IconCalendar = ({ size = 22 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 2v4M16 2v4M4 10h16"/></svg>;
const IconCheckCircle = ({ size = 22 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 0-9 9"/><path d="M9 12l2 2 4-4"/></svg>;
const IconWarning = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>;
const IconPaperclip = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>;
const IconDownload = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>;
const IconChevronDown = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>;
const IconArrowLeft = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>;

/* ═══ Bulan (WITA) — pemilih bulan memfilter data per bulan pengajuan ═══ */
const monthLabelFor = (m) => new Date(m + "-01T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const monthOptions = (() => {
  const out = [];
  const [y, mo] = getWitaMonthKey().split("-").map(Number);
  for (let i = 0; i < 12; i++) {
    const d = new Date(y, mo - 1 - i, 1);
    const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ value: v, label: monthLabelFor(v) });
  }
  return out;
})();

const TYPE_TABS = [
  { value: "all", label: "Semua" },
  { value: "izin", label: "Izin" },
  { value: "sakit", label: "Sakit" },
  { value: "cuti", label: "Cuti" },
];

function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

/* ═══ Kartu KPI horizontal ringkas ═══ */
function KpiCard({ label, value, caption, badgeClass, icon }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-start justify-between">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{label}</p>
        <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{value}</p>
        <p className="text-xs text-slate-400 mt-1">{caption}</p>
      </div>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${badgeClass}`}>{icon}</div>
    </div>
  );
}

/* ═══ Donut chart SVG — segmen Menunggu/Disetujui/Ditolak;
 *  total 0 = track abu-abu utuh, tanpa segmen warna. ═══ */
function DonutChart({ pending, approved, rejected }) {
  const total = pending + approved + rejected;
  const R = 50, C = 2 * Math.PI * R;
  let acc = 0;
  const segs = [
    { value: pending, color: "#7C3AED" },
    { value: approved, color: "#10B981" },
    { value: rejected, color: "#F43F5E" },
  ]
    .filter((s) => total > 0 && s.value > 0)
    .map((s) => {
      const len = (s.value / total) * C;
      const off = acc;
      acc += len;
      return { ...s, len, off };
    });
  return (
    <div className="relative w-[130px] h-[130px]">
      <svg width="130" height="130" viewBox="0 0 120 120" className="block -rotate-90" role="img"
        aria-label={`Total ${total} permohonan: ${pending} menunggu, ${approved} disetujui, ${rejected} ditolak`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="#F1F5F9" strokeWidth="16" />
        {segs.map((s) =>
          s.value === total ? (
            <circle key={s.color} cx="60" cy="60" r={R} fill="none" stroke={s.color} strokeWidth="16" />
          ) : (
            <circle key={s.color} cx="60" cy="60" r={R} fill="none" stroke={s.color} strokeWidth="16"
              strokeDasharray={`${s.len} ${C - s.len}`} strokeDashoffset={-s.off} />
          )
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">{total}</span>
        <span className="text-xs text-slate-500 mt-1">Total</span>
      </div>
    </div>
  );
}

function LeaveItemCard({ item, profile, onApprove, onRejectClick, processing, onOpenAttachment }) {
  const s = STATUS[item.status] || STATUS.pending;
  const initial = (profile?.full_name || profile?.username || "P")[0].toUpperCase();
  const days = countLeaveDays(item.start_date, item.end_date);
  const name = profile?.full_name || profile?.username || "Pegawai";
  const type = item.leave_type || "izin";
  const reason = item.reason || "Tidak ada keterangan";
  // Lampiran hanya dimuat saat diminta (bukan diunduh saat daftar dibuka) —
  // foto bukti bisa 100-200 KB dan daftar bisa berisi ratusan baris.
  const hasAttachment = Boolean(item.attachment_url);

  return (
    <div
      style={{
        padding: "34px 0",
        borderBottom: "1px solid #eef2f7",
        transition: "background .35s cubic-bezier(0.32,0.72,0,1)",
        borderRadius: 16,
        margin: "0 -20px",
        paddingLeft: 20,
        paddingRight: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div
          style={{
            width: 56, height: 56, borderRadius: 16,
            background: "#f4f2fb", border: "1px solid #e2e8f0",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "#0f172a", fontSize: 18, fontWeight: 800,
            flexShrink: 0, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)",
          }}
          aria-label={`Initial ${initial}`}
        >{initial}</div>

        <div style={{ minWidth: 0, flex: 1 }}>
          <h4 style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em", color: "#0f172a", lineHeight: 1.2 }}>
            {name}
          </h4>
        </div>

        <span
          style={{
            display: "inline-flex", alignItems: "center", gap: 8,
            padding: "6px 16px", borderRadius: 9999, fontSize: 12,
            fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase",
            color: s.color, background: s.bg, border: `1px solid ${s.border}`,
            whiteSpace: "nowrap", flexShrink: 0,
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: s.color,
            ...(item.status === "pending" ? { animation: "pulse 1.8s ease-in-out infinite" } : {}),
          }} />
          {s.label}
        </span>
      </div>

      {/* ═══ Jenis Permohonan (eksplisit) ═══ */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 20 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0 }}>
          Jenis Permohonan
        </span>
        <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em", color: "#1e293b" }}>
          {type === "izin" ? "Izin" : type === "sakit" ? "Sakit" : type === "cuti" ? "Cuti" : type}
        </span>
      </div>

      {/* ═══ Tanggal Mulai — Berakhir + Jumlah Hari (eksplisit) ═══ */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0 }}>
          Periode
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 15.5, fontWeight: 600, color: "#334155", fontVariantNumeric: "tabular-nums" }}>
          <IconCalendar />
          <span>{fmtDate(item.start_date)}</span>
          <span style={{ color: "#94a3b8" }}>s/d</span>
          <span>{fmtDate(item.end_date)}</span>
        </span>
        <span
          style={{
            fontSize: 13.5, fontWeight: 800, letterSpacing: "0.02em", color: "#7c3aed",
            background: "rgba(124,58,237,0.08)", border: "1px solid rgba(124,58,237,0.22)",
            padding: "5px 14px", borderRadius: 9999, fontVariantNumeric: "tabular-nums",
            marginLeft: 8,
          }}
        >
          {days} hari
        </span>
      </div>

      {/* ═══ Alasan (eksplisit) ═══ */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginTop: 14 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0, paddingTop: 4 }}>
          Alasan
        </span>
        <p style={{ fontSize: 14.5, lineHeight: 1.6, color: "#475569", flex: 1, maxWidth: "80ch", textWrap: "pretty" }}>
          {reason}
        </p>
      </div>

      {/* Lampiran surat dokter. Tombol, bukan thumbnail: daftar admin bisa
          berisi ratusan baris dan foto 100-200 KB, jadi gambar hanya dimuat
          setelah diklik (hemat egress). */}
      {hasAttachment && (
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            onClick={() => onOpenAttachment(item)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 8,
              padding: "9px 16px", borderRadius: 9999, cursor: "pointer",
              fontFamily: "inherit", fontSize: 12.5, fontWeight: 700,
              color: "#1d4ed8", background: "rgba(47,139,248,0.08)",
              border: "1px solid rgba(47,139,248,0.24)",
              transition: "background .2s",
            }}
          >
            <IconPaperclip />
            Lihat surat dokter
          </button>
        </div>
      )}

      {item.status === "rejected" && item.rejection_reason && (
        <div style={{ marginTop: 18, paddingLeft: 18, borderLeft: "2px solid rgba(225,29,72,0.35)", fontSize: 13.5, lineHeight: 1.6, color: "#be123c", maxWidth: "80ch" }}>
          <span style={{ fontWeight: 700, color: "#e11d48" }}><IconWarning /></span> <b style={{ color: "#64748b", letterSpacing: "0.1em", fontSize: 11 }}>Penolakan:</b> {item.rejection_reason}
        </div>
      )}

      {item.status === "pending" && (
        <div style={{ display: "flex", gap: 18, marginTop: 28 }}>
          <button
            onClick={() => onApprove(item.id)}
            disabled={processing}
            style={{
              display: "inline-flex", alignItems: "center", gap: 12,
              padding: "14px 30px 14px 22px", borderRadius: 9999,
              border: "none", cursor: processing ? "wait" : "pointer",
              fontFamily: "inherit", fontSize: 15, fontWeight: 700,
              color: "#052e1b", background: "linear-gradient(180deg,#34d399,#0ea872)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 2px rgba(5,150,105,0.12)",
              transition: "all .35s cubic-bezier(0.32,0.72,0,1)", opacity: processing ? 0.6 : 1,
            }}
          >
            Setujui <span style={{ width: 30, height: 30, borderRadius: 9999, background: "rgba(5,46,27,0.14)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, transition: "all .35s cubic-bezier(0.32,0.72,0,1)" }}><IconCheckCircle /></span>
          </button>
          <button
            onClick={() => onRejectClick(item.id)}
            disabled={processing}
            style={{
              display: "inline-flex", alignItems: "center", gap: 10,
              padding: "14px 30px", borderRadius: 9999,
              border: "1px solid #e2e8f0", cursor: processing ? "wait" : "pointer",
              fontFamily: "inherit", fontSize: 14.5, fontWeight: 600,
              color: "#64748b", background: "#f8fafc",
              transition: "all .35s cubic-bezier(0.32,0.72,0,1)", opacity: processing ? 0.6 : 1,
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#e11d48"; e.currentTarget.style.borderColor = "rgba(225,29,72,0.35)"; e.currentTarget.style.background = "#fef2f2"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#64748b"; e.currentTarget.style.borderColor = "#e2e8f0"; e.currentTarget.style.background = "#f8fafc"; }}
          >
            Tolak
          </button>
        </div>
      )}
    </div>
  );
}

export default function LeaveManagementPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState("pending");
  const [typeFilter, setTypeFilter] = useState("all");
  const [month, setMonth] = useState(() => getWitaMonthKey());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [processing, setProcessing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [successToast, setSuccessToast] = useState("");
  // Lampiran yang sedang dipratinjau. Foto hanya diunduh saat sheet dibuka.
  const [attachmentView, setAttachmentView] = useState(null);
  // Paginasi server-side (H3): 50 baris/halaman, total dari count exact.
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [typeCounts, setTypeCounts] = useState({ izin: 0, sakit: 0, cuti: 0 });
  const PAGE_SIZE = 50;

  const load = async () => {
    try {
      setLoading(true);
      const status = activeTab === "pending" ? "pending" : null;
      const [{ rows, total: t }, c, tc] = await Promise.all([
        getLeaveRequestsPage({ status, page, pageSize: PAGE_SIZE, month, type: typeFilter === "all" ? null : typeFilter }),
        getLeaveCounts(month),
        getLeaveTypeCounts({ month, status }),
      ]);
      setItems(rows || []);
      setTotal(t);
      setCounts(c);
      setTypeCounts(tc);
    } catch {
      // silent — keep existing state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [activeTab, page, month, typeFilter]);

  const { pullDistance, isRefreshing } = usePullToRefresh(load);

  // Statistik dari count server (bukan dari halaman yang sedang tampil).
  const pendingCount = counts.pending;
  const approvedCount = counts.approved;
  const rejectedCount = counts.rejected;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const tabCounts = { all: activeTab === "pending" ? pendingCount : counts.total, ...typeCounts };

  // Setelah approve/tolak, total bisa menyusut di bawah halaman aktif.
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [totalPages]);

  // Pindah tab/bulan/jenis: kembali ke halaman 1.
  const goPending = () => { setActiveTab("pending"); setPage(1); };
  const goHistory = () => { setActiveTab("all"); setTypeFilter("all"); setPage(1); };

  const handleApprove = async (id) => {
    if (!confirm("Setujui permohonan ini?")) return;
    try {
      setProcessing(true);
      const data = await approveLeaveRequest(id);
      const extra = data.created > 0 ? ` (${data.created} absen dibuat, ${data.skipped} dilewati)` : data.skipped > 0 ? ` (${data.skipped} tanggal sudah ada absen)` : "";
      const msg = (data.message || "Disetujui") + extra;
      setSuccessToast(msg);
      toast.success(msg, { position: "bottom-center" });
      await load();
      setTimeout(() => setSuccessToast(""), 4000);
    } catch (e) {
      toast.error(toUserMessage(e, "Gagal menyetujui"), { position: "bottom-center" });
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!rejectModal?.id) { toast.error("ID permohonan tidak valid", { position: "bottom-center" }); return; }
    if (!rejectionReason.trim()) { toast.warning("Alasan penolakan wajib diisi", { position: "bottom-center" }); return; }
    try {
      setProcessing(true);
      await rejectLeaveRequest(rejectModal.id, rejectionReason.trim());
      toast.success("Permohonan ditolak", { position: "bottom-center" });
      setRejectModal(null);
      setRejectionReason("");
      await load();
    } catch (e) {
      toast.error(toUserMessage(e, "Gagal menolak"), { position: "bottom-center" });
    } finally {
      setProcessing(false);
    }
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      const rows = await getLeaveRequests(null, month);
      if (rows.length === 0) {
        toast.info("Tidak ada data untuk diekspor pada bulan ini");
        return;
      }
      const typeLabel = (t) => (t === "izin" ? "Izin" : t === "sakit" ? "Sakit" : t === "cuti" ? "Cuti" : t || "-");
      await exportExcelWorkbook({
        filename: `rekap-izin-sakit-cuti-${month}.xlsx`,
        sheetName: "Rekap Izin",
        orgName: user?.override_org?.name || user?.organization?.name,
        docTitle: `Rekap Izin, Sakit, Cuti — ${monthLabelFor(month)}`,
        header: ["Tanggal Pengajuan", "Nama", "Jenis", "Periode Mulai", "Periode Selesai", "Jumlah Hari", "Status", "Alasan"],
        columnMeta: [
          { align: "center", numFmt: DATE_FMT }, { align: "left" }, { align: "center" },
          { align: "center", numFmt: DATE_FMT }, { align: "center", numFmt: DATE_FMT },
          { align: "right" }, { align: "center" }, { align: "left", wrap: true },
        ],
        rows: rows.map((r) => [
          r.created_at ? new Date(r.created_at) : null,
          r.profiles?.full_name || r.profiles?.username || "-",
          typeLabel(r.leave_type),
          // Suffix Z: parse UTC midnight — tanpa ini tanggal tengah malam lokal
          // (UTC+8) jadi serial Excel pukul 16:00 hari sebelumnya (tanggal -1).
          r.start_date ? new Date(r.start_date + "T00:00:00Z") : null,
          r.end_date ? new Date(r.end_date + "T00:00:00Z") : null,
          Number(r.total_days ?? countLeaveDays(r.start_date, r.end_date)),
          STATUS[r.status]?.label || r.status || "-",
          r.reason || "-",
        ]),
      });
      toast.success(`${rows.length} baris berhasil diekspor`);
    } catch (e) {
      toast.error(toUserMessage(e, "Gagal mengekspor"), { position: "bottom-center" });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      style={{
        width: "100%", padding: "16px 0 60px", position: "relative",
      }}
    >
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* ═══ Header — judul + sub-teks di kiri, pemilih bulan + Export di kanan ═══ */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Izin, Sakit, Cuti</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {monthLabelFor(month)} · {counts.total} pengajuan masuk · {pendingCount > 0 ? `${pendingCount} butuh keputusan` : "semua sudah diproses"}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"><IconCalendar size={14} /></span>
            <select
              value={month}
              onChange={(e) => { setMonth(e.target.value); setPage(1); }}
              aria-label="Pilih bulan"
              className="bg-white border border-slate-200 rounded-lg pl-8 pr-8 py-2 text-xs font-medium text-slate-700 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer"
            >
              {monthOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"><IconChevronDown size={14} /></span>
          </div>
          <button
            type="button" onClick={handleExport} disabled={exporting}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium px-3.5 py-2 rounded-lg shadow-2xs transition inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            <IconDownload size={14} /> {exporting ? "Mengekspor..." : "Export Rekap"}
          </button>
        </div>
      </div>

      {/* ═══ Kartu KPI ═══ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <KpiCard label="Menunggu" value={pendingCount} caption="Butuh keputusan" badgeClass="bg-indigo-50 text-indigo-600" icon={<IconClock size={20} />} />
        <KpiCard label="Disetujui" value={approvedCount} caption="Bulan ini" badgeClass="bg-emerald-50 text-emerald-600" icon={<IconCheck size={20} />} />
        <KpiCard label="Ditolak" value={rejectedCount} caption="Bulan ini" badgeClass="bg-rose-50 text-rose-600" icon={<IconX size={20} />} />
        <KpiCard label="Total Pengajuan" value={counts.total} caption="Pengajuan masuk" badgeClass="bg-amber-50 text-amber-600" icon={<IconClipboard size={20} />} />
      </div>

      {/* ═══ Grid bawah 8:4 — daftar permohonan + ringkasan ═══ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">

        {/* Kiri: Permohonan Menunggu */}
        <section aria-label="Permohonan menunggu" className="bg-white rounded-2xl border border-slate-200/80 p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5 min-w-0">
              {activeTab === "all" && (
                <button
                  type="button" onClick={goPending} aria-label="Kembali ke permohonan menunggu"
                  className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <IconArrowLeft size={14} />
                </button>
              )}
              <span className="text-blue-600 shrink-0"><IconClipboard size={18} /></span>
              <h2 className="text-[15px] font-semibold text-slate-900 whitespace-nowrap">
                {activeTab === "pending" ? "Permohonan Menunggu" : "Semua Permohonan"}
              </h2>
              <span className="bg-slate-100 text-slate-700 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums">{total}</span>
            </div>
            <div className="bg-slate-100 p-1 rounded-lg text-xs flex items-center gap-0.5">
              {TYPE_TABS.map((t) => (
                <button
                  key={t.value} type="button"
                  onClick={() => { setTypeFilter(t.value); setPage(1); }}
                  aria-pressed={typeFilter === t.value}
                  className={`px-3 py-1.5 rounded-md transition whitespace-nowrap cursor-pointer ${typeFilter === t.value ? "bg-white shadow-2xs text-slate-900 font-medium" : "text-slate-500 hover:text-slate-700"}`}
                >
                  {t.label} ({tabCounts[t.value]})
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="grid gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3.5 flex items-center gap-3.5">
                  <Skeleton width={42} height={42} radius={999} />
                  <div className="flex-1 min-w-0 grid gap-2">
                    <Skeleton width="38%" height={12} />
                    <Skeleton width="58%" height={9} />
                  </div>
                  <Skeleton width={78} height={24} radius={999} />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div
              className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-12 px-6 text-center"
              style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "16px 16px" }}
            >
              <div className="w-11 h-11 rounded-xl bg-white border border-slate-200/80 shadow-xs text-blue-600 mx-auto mb-3 flex items-center justify-center">
                <IconClipboardCheck size={20} />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                {activeTab === "pending" ? "Semua permohonan telah ditinjau" : "Belum ada permohonan"}
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                {activeTab === "pending"
                  ? "Belum ada pengajuan izin, sakit, atau cuti baru dari pegawai yang perlu diproses."
                  : `Belum ada permohonan pada ${monthLabelFor(month)}.`}
              </p>
              <button
                type="button"
                onClick={activeTab === "pending" ? goHistory : goPending}
                className="mt-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium px-3.5 py-2 rounded-lg cursor-pointer"
              >
                {activeTab === "pending" ? "Lihat Riwayat Keputusan" : "Kembali ke Menunggu"}
              </button>
            </div>
          ) : (
            <>
              {items.map((item) => {
                const profile = item.profiles;
                return (
                  <LeaveItemCard
                    key={item.id}
                    item={item}
                    profile={profile}
                    onApprove={handleApprove}
                    onRejectClick={(id) => { setRejectModal({ id, name: profile?.full_name || "Pegawai" }); setRejectionReason(""); }}
                    processing={processing}
                    onOpenAttachment={setAttachmentView}
                  />
                );
              })}
            </>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 pt-4 mt-1 border-t border-slate-100">
              <span className="text-xs text-slate-500">Halaman {page} dari {totalPages}</span>
              <div className="flex gap-2">
                <button
                  type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                  aria-label="Halaman sebelumnya"
                  className="min-w-11 min-h-11 px-4 py-2.5 rounded-full border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                  aria-label="Halaman berikutnya"
                  className="min-w-11 min-h-11 px-4 py-2.5 rounded-full border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Kanan: Ringkasan */}
        <aside aria-label="Ringkasan panel" className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between lg:col-span-4">
          <div className="flex items-center gap-2.5">
            <span className="text-blue-600 shrink-0"><IconChart size={18} /></span>
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 leading-tight">Ringkasan</h2>
              <p className="text-xs text-slate-500">Status bulan ini</p>
            </div>
          </div>
          <div className="flex items-center justify-center py-6">
            <DonutChart pending={pendingCount} approved={approvedCount} rejected={rejectedCount} />
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            <div className="flex items-center gap-2 py-2.5 text-slate-600">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: "#7C3AED" }} />
              Menunggu
              <span className="ml-auto font-bold text-slate-900 tabular-nums">{pendingCount}</span>
            </div>
            <div className="flex items-center gap-2 py-2.5 text-slate-600">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: "#10B981" }} />
              Disetujui
              <span className="ml-auto font-bold text-slate-900 tabular-nums">{approvedCount}</span>
            </div>
            <div className="flex items-center gap-2 py-2.5 text-slate-600">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: "#F43F5E" }} />
              Ditolak
              <span className="ml-auto font-bold text-slate-900 tabular-nums">{rejectedCount}</span>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-500">Total Pengajuan</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums">{counts.total}</span>
            </div>
            {pendingCount === 0 ? (
              <div className="mt-3 bg-emerald-50/80 border border-emerald-200/60 text-emerald-700 rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center justify-center gap-2">
                <IconCheck size={16} /> Semua permohonan sudah diproses
              </div>
            ) : (
              <div className="mt-3 bg-indigo-50/80 border border-indigo-200/60 text-indigo-700 rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center justify-center gap-2">
                <IconClock size={16} /> {pendingCount} permohonan butuh keputusan
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* ═══ Reject Modal (light) ═══ */}
      {rejectModal && (
        <div
          onClick={() => { setRejectModal(null); setRejectionReason(""); }}
          style={{
            position: "fixed", inset: 0, zIndex: 40,
            background: "rgba(15,23,42,0.45)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 28,
          }}
          role="dialog" aria-modal="true" aria-label="Tolak permohonan"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%", maxWidth: 500,
              background: "#ffffff", border: "1px solid #e2e8f0",
              borderRadius: 34, padding: 12, boxShadow: "0 2px 4px rgba(0,0,0,0.04)",
              animation: "rise .45s cubic-bezier(0.32,0.72,0,1) both",
            }}
          >
            <div style={{ background: "#fbfcfe", borderRadius: 26, padding: 30, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)" }}>
              <h3 style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.025em", lineHeight: 1.15, color: "#0f172a" }}>Tolak Permohonan</h3>
              <p style={{ fontSize: 14, color: "#64748b", marginTop: 8 }}>
                Pegawai: <b style={{ color: "#0f172a", fontWeight: 700 }}>{rejectModal.name}</b>
              </p>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase", color: "#94a3b8", margin: "26px 0 12px" }}>
                Alasan Penolakan
              </div>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                rows={3}
                placeholder="Jelaskan alasan penolakan secara lengkap..."
                style={{
                  width: "100%", minHeight: 110, resize: "none",
                  fontFamily: "inherit", fontSize: 15, color: "#0f172a", lineHeight: 1.55,
                  background: "#ffffff", border: "1px solid #e2e8f0",
                  borderRadius: 18, padding: "18px 22px", outline: "none",
                  boxShadow: "inset 0 1px 2px rgba(15,23,42,0.05)", transition: "border-color .35s cubic-bezier(0.32,0.72,0,1)",
                }}
                onFocus={(e) => { e.currentTarget.style.borderColor = "rgba(225,29,72,0.5)"; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = "#e2e8f0"; }}
              />
              <div style={{ display: "flex", gap: 14, marginTop: 26 }}>
                <button
                  onClick={() => { setRejectModal(null); setRejectionReason(""); }}
                  style={{
                    flex: 1, padding: "14px 20px", borderRadius: 9999, border: "none",
                    cursor: "pointer", fontSize: 14.5, fontWeight: 600,
                    background: "#f8fafc", color: "#64748b",
                    transition: "all .35s cubic-bezier(0.32,0.72,0,1)",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = "#0f172a"; e.currentTarget.style.background = "#f1f5f9"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = "#64748b"; e.currentTarget.style.background = "#f8fafc"; }}
                >Batal</button>
                <button
                  onClick={handleReject}
                  disabled={processing}
                  style={{
                    flex: 1, padding: "14px 20px", borderRadius: 9999, border: "none",
                    cursor: processing ? "wait" : "pointer", fontSize: 14.5, fontWeight: 600,
                    background: "linear-gradient(180deg,#fb7185,#e11d48)", color: "#fff",
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 2px rgba(225,29,72,0.12)",
                    opacity: processing ? 0.6 : 1, transition: "all .35s cubic-bezier(0.32,0.72,0,1)",
                  }}
                  onMouseEnter={(e) => { if (!processing) { e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 2px rgba(225,29,72,0.12)"; e.currentTarget.style.transform = "translateY(-2px)"; } }}
                  onMouseLeave={(e) => { if (!processing) { e.currentTarget.style.boxShadow = "inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 2px rgba(225,29,72,0.12)"; e.currentTarget.style.transform = "translateY(0)"; } }}
                >{processing ? "Menolak..." : "Tolak Permohonan"}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {successToast && (
        <div style={{
          position: "fixed", top: 20, left: "50%", transform: "translateX(-50%)",
          zIndex: 200, display: "flex", alignItems: "center", gap: 10,
          padding: "12px 24px", borderRadius: 18,
          background: "rgba(5,150,105,0.08)", border: "1px solid rgba(5,150,105,0.22)",
          color: "#059669", fontSize: 14, fontWeight: 600,
          boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
          animation: "rise .45s cubic-bezier(0.32,0.72,0,1) both",
        }}>
          <IconCheck /> {successToast}
        </div>
      )}

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1;transform:scale(1);} 50%{opacity:0.45;transform:scale(1.3);} }
        @keyframes rise { from{opacity:0;transform:translateY(16px) scale(0.985);filter:blur(8px);} to{opacity:1;transform:translateY(0) scale(1);filter:blur(0);} }
        @media(prefers-reduced-motion:reduce){ *,*::before,*::after{animation:none!important;transition:none!important;} }
      `}</style>

      {/* Pratinjau surat dokter. Isi (img) baru dirender saat sheet terbuka,
          jadi foto tidak diunduh untuk baris yang tidak dibuka admin. */}
      <BottomSheet
        open={Boolean(attachmentView)}
        onClose={() => setAttachmentView(null)}
        title="Surat dokter"
        subtitle={attachmentView ? (attachmentView.profile?.full_name || "Pegawai") : ""}
      >
        {attachmentView && (
          <AttachmentPreview
            url={attachmentView.item.attachment_url}
            type={attachmentView.item.leave_type}
          />
        )}
      </BottomSheet>
    </div>
  );
}

/**
 * Pratinjau satu lampiran dengan tiga keadaan: memuat, gagal, dan tampil.
 * Tanpa ini gambar yang gagal dimuat akan menampilkan kotak kosong tanpa
 * penjelasan (dan admin tidak tahu apakah file hilang atau jaringan lambat).
 */
function AttachmentPreview({ url, type }) {
  const [state, setState] = useState("loading");
  const label = type === "sakit" ? "Surat dokter / bukti sakit" : "Bukti izin";

  return (
    <div style={{ paddingBottom: 8 }}>
      {state === "loading" && (
        <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 13 }}>
          Memuat foto…
        </div>
      )}
      {state === "error" && (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#be123c", fontSize: 13, lineHeight: 1.6 }}>
          Foto tidak dapat dimuat. Berkas mungkin sudah dihapus karena melewati masa simpan 365 hari.
        </div>
      )}
      <img
        src={url}
        alt={label}
        onLoad={() => setState("ready")}
        onError={() => setState("error")}
        style={{
          display: state === "error" ? "none" : "block",
          width: "100%", height: "auto", borderRadius: 12,
          border: "1px solid #e2e8f0", background: "#f8fafc",
        }}
      />
      {state === "ready" && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: "inline-block", marginTop: 12, fontSize: 12.5, fontWeight: 700,
            color: "#1d4ed8", textDecoration: "none",
          }}
        >
          Buka ukuran penuh
        </a>
      )}
    </div>
  );
}
