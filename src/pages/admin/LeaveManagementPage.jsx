import { useState, useEffect } from "react";
import { getLeaveRequestsPage, getLeaveCounts, approveLeaveRequest, rejectLeaveRequest, countLeaveDays } from "../../services/leaveService";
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

/* ═══ Inline Phosphor-style SVG icons ═══ */
const IconClipboard = () => <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M10 9h4M10 13h4M10 17h4"/></svg>;
const IconChart = () => <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5z"/><path d="M10 15l-2-2 2-2"/><path d="M14 13l2 2-2 2"/></svg>;
const IconClock = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>;
const IconCheck = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>;
const IconX = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IconCalendar = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 2v4M16 2v4M4 10h16"/></svg>;
const IconCheckCircle = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 0-9 9"/><path d="M9 12l2 2 4-4"/></svg>;
const IconWarning = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>;
const IconPaperclip = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>;

/* ═══ Editor-style date label ═══ */
const monthLabel = new Date().toLocaleDateString("id-ID", { month: "long", year: "numeric" });

function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "—";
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
  const [activeTab, setActiveTab] = useState("pending");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [processing, setProcessing] = useState(false);
  const [successToast, setSuccessToast] = useState("");
  // Lampiran yang sedang dipratinjau. Foto hanya diunduh saat sheet dibuka.
  const [attachmentView, setAttachmentView] = useState(null);
  // Paginasi server-side (H3): 50 baris/halaman, total dari count exact.
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const PAGE_SIZE = 50;

  const load = async () => {
    try {
      setLoading(true);
      const [{ rows, total }, c] = await Promise.all([
        getLeaveRequestsPage({ status: activeTab === "pending" ? "pending" : null, page, pageSize: PAGE_SIZE }),
        getLeaveCounts(),
      ]);
      setItems(rows || []);
      setTotal(total);
      setCounts(c);
    } catch {
      // silent — keep existing state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [activeTab, page]);

  const { pullDistance, isRefreshing } = usePullToRefresh(load);

  // Statistik dari count server (bukan dari halaman yang sedang tampil).
  const pendingCount = counts.pending;
  const approvedCount = counts.approved;
  const rejectedCount = counts.rejected;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Setelah approve/tolak, total bisa menyusut di bawah halaman aktif.
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [totalPages]);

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

  return (
    <div
      style={{
        width: "100%", padding: "16px 0 60px", position: "relative",
      }}
    >
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* ═══ Header — ringkasan; judul tampil di header violet ═══ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="min-w-0">
          <p className="text-slate-mist text-sm flex items-center gap-1.5">
            {monthLabel} · {total} pengajuan masuk · {pendingCount > 0 ? `${pendingCount} butuh keputusan` : "semua sudah diproses"}
          </p>
        </div>
      </div>

      {/* ═══ Bento Stats — gapless, white ═══ */}
      <section id="stats" aria-label="Status overview" style={{ marginBottom: 36 }}>
        <div className="leave-stats" style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: "14px" }}>
          <article
            style={{ padding: "32px 26px", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 20, boxShadow: "0 2px 4px rgba(0,0,0,0.04)", transition: "all .4s cubic-bezier(0.32,0.72,0,1)" }}
            onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.3)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.borderColor = "#e2e8f0"; }}
          >
            <div style={{ fontSize: 64, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1, fontVariantNumeric: "tabular-nums", color: "#6d28d9" }}>{pendingCount}</div>
            <div style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: "0.14em", color: "#64748b", fontWeight: 700, marginTop: 14, display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ color: "#c7d2fe" }}><IconClock /></span> Menunggu
            </div>
            <div style={{ fontSize: 13.5, color: "#94a3b8", marginTop: 6, fontVariantNumeric: "tabular-nums" }}>butuh keputusan</div>
          </article>

          <article style={{ padding: "32px 26px", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 20, boxShadow: "0 2px 4px rgba(0,0,0,0.04)", transition: "all .4s cubic-bezier(0.32,0.72,0,1)" }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.borderColor = "rgba(5,150,105,0.3)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.borderColor = "#e2e8f0"; }}>
            <div style={{ fontSize: 64, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1, fontVariantNumeric: "tabular-nums", color: "#059669" }}>{approvedCount}</div>
            <div style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: "0.14em", color: "#64748b", fontWeight: 700, marginTop: 14, display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ color: "#a7f3d0" }}><IconCheck /></span> Disetujui
            </div>
            <div style={{ fontSize: 13.5, color: "#94a3b8", marginTop: 6, fontVariantNumeric: "tabular-nums" }}>bulan ini</div>
          </article>

          <article style={{ padding: "32px 26px", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 20, boxShadow: "0 2px 4px rgba(0,0,0,0.04)", transition: "all .4s cubic-bezier(0.32,0.72,0,1)" }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.borderColor = "rgba(225,29,72,0.3)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.borderColor = "#e2e8f0"; }}>
            <div style={{ fontSize: 64, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1, fontVariantNumeric: "tabular-nums", color: "#e11d48" }}>{rejectedCount}</div>
            <div style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: "0.14em", color: "#64748b", fontWeight: 700, marginTop: 14, display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ color: "#fecdd3" }}><IconX /></span> Ditolak
            </div>
            <div style={{ fontSize: 13.5, color: "#94a3b8", marginTop: 6, fontVariantNumeric: "tabular-nums" }}>bulan ini</div>
          </article>

          <article style={{ padding: "32px 26px", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 20, boxShadow: "0 2px 4px rgba(0,0,0,0.04)", transition: "all .4s cubic-bezier(0.32,0.72,0,1)" }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.borderColor = "rgba(245,158,11,0.35)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.borderColor = "#e2e8f0"; }}>
            <div style={{ fontSize: 64, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1, fontVariantNumeric: "tabular-nums", color: "#d97706" }}>{counts.total}</div>
            <div style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: "0.14em", color: "#64748b", fontWeight: 700, marginTop: 14, display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ color: "#fde68a" }}><IconCalendar /></span> Total
            </div>
            <div style={{ fontSize: 13.5, color: "#94a3b8", marginTop: 6, fontVariantNumeric: "tabular-nums" }}>pengajuan</div>
          </article>
        </div>
      </section>

      {/* ═══ Ledger Workbench (laptop-split: wide list + summary) ═══ */}
      <div id="workbench" className="leave-workbench" style={{ display: "grid", gridTemplateColumns: "minmax(0,1.7fr) minmax(300px,480px)", gap: 32, alignItems: "start" }}>

        {/* LEFT: Ledger list */}
        <section aria-label="Permohonan menunggu" style={{
          background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 32,
          padding: 20, boxShadow: "0 2px 4px rgba(0,0,0,0.04)", overflow: "hidden",
        }}>
          <div style={{
            background: "#fbfaff",
            borderRadius: 24, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)", overflow: "hidden",
          }}>
            <header style={{ display: "flex", alignItems: "center", gap: 16, padding: "28px 32px 22px", borderBottom: "1px solid #eef2f7" }}>
              <div style={{ width: 48, height: 48, borderRadius: 14, background: "#f4f2fb", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, color: "#0f172a", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)" }}>
                <IconClipboard />
              </div>
              <div>
                <b style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em", lineHeight: 1.2, color: "#0f172a" }}>
                  {activeTab === "pending" ? "Permohonan Menunggu" : "Semua Permohonan"}
                </b>
                <p style={{ fontSize: 13, color: "#94a3b8", fontWeight: 500, marginTop: 4 }}>Menampilkan {items.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + items.length} dari {total} permohonan</p>
              </div>
              <span style={{ marginLeft: "auto", fontSize: 14, fontWeight: 700, color: "#64748b", fontVariantNumeric: "tabular-nums", letterSpacing: "0.02em" }}>
                {pendingCount > 0 ? `${pendingCount} / ${total}` : total}
              </span>
            </header>

            <div style={{ padding: "4px 32px 16px" }}>
              {loading ? (
                <div style={{ display: "grid", gap: 12, paddingTop: 12 }}>
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} style={{
                      background: "#fff", border: "1px solid #eef2f7", borderRadius: 18,
                      padding: "14px 16px", display: "flex", alignItems: "center", gap: 14,
                    }}>
                      <Skeleton width={42} height={42} radius={999} />
                      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 8 }}>
                        <Skeleton width="38%" height={12} />
                        <Skeleton width="58%" height={9} />
                      </div>
                      <Skeleton width={78} height={24} radius={999} />
                    </div>
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div style={{ textAlign: "center", padding: "72px 24px", display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ width: 100, height: 100, borderRadius: "50%", background: "#f8fafc", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, color: "#94a3b8", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)", marginBottom: 24 }}>
                    <IconClipboard />
                  </div>
                  <b style={{ fontSize: 17, fontWeight: 800, color: "#0f172a", letterSpacing: "-0.01em" }}>Tidak ada permohonan</b>
                  <p style={{ fontSize: 14, color: "#94a3b8", marginTop: 8, maxWidth: "32ch", lineHeight: 1.55 }}>
                    {activeTab === "pending" ? "Tidak ada permohonan pending saat ini." : "Belum ada permohonan."}
                  </p>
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
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "16px 32px 20px", borderTop: "1px solid #eef2f7" }}>
                  <span style={{ fontSize: 13, color: "#64748b" }}>Halaman {page} dari {totalPages}</span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                      aria-label="Halaman sebelumnya"
                      style={{ minWidth: 44, minHeight: 44, padding: "10px 18px", borderRadius: 9999, border: "1px solid #e2e8f0", background: "#fff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: page === 1 ? "not-allowed" : "pointer", opacity: page === 1 ? 0.4 : 1 }}>
                      Sebelumnya
                    </button>
                    <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                      aria-label="Halaman berikutnya"
                      style={{ minWidth: 44, minHeight: 44, padding: "10px 18px", borderRadius: 9999, border: "1px solid #e2e8f0", background: "#fff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: page === totalPages ? "not-allowed" : "pointer", opacity: page === totalPages ? 0.4 : 1 }}>
                      Berikutnya
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT: Sticky summary */}
        <aside id="summary" aria-label="Ringkasan panel" style={{
          position: "sticky", top: 28,
          background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 32, padding: 14,
          boxShadow: "0 2px 4px rgba(0,0,0,0.04)", overflow: "hidden",
        }}>
          <div style={{ background: "#fbfcfe", borderRadius: 24, padding: 28, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)" }}>
            <header style={{ display: "flex", alignItems: "center", gap: 16, paddingBottom: 22, borderBottom: "1px solid #eef2f7" }}>
              <div style={{ width: 48, height: 48, borderRadius: 14, background: "#f4f2fb", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, color: "#0f172a", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)" }}>
                <IconChart />
              </div>
              <div>
                <b style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em", lineHeight: 1.2, color: "#0f172a" }}>Ringkasan</b>
                <p style={{ fontSize: 13, color: "#94a3b8", fontWeight: 500, marginTop: 4 }}>Status bulan ini</p>
              </div>
            </header>

            <div style={{ display: "flex", alignItems: "center", gap: 28, marginTop: 18 }}>
              <div
                style={{ width: 130, height: 130, borderRadius: "50%", flexShrink: 0,
                  background: "conic-gradient(#f59e0b 0 22%,#7c3aed 22% 43%,#e2e8f0 43% 73%,#e2e8f0 73% 100%)",
                  display: "flex", alignItems: "center", justifyContent: "center", position: "relative", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)" }}
                aria-label={`Total ${total} permohonan: ${pendingCount} menunggu, ${approvedCount} disetujui, ${rejectedCount} ditolak`}
                role="img"
              >
                <div style={{ position: "absolute", inset: 12, borderRadius: "50%", background: "#ffffff", boxShadow: "inset 0 1px 3px rgba(15,23,42,0.06)" }} />
                <b style={{ position: "relative", zIndex: 1, fontSize: 28, fontWeight: 800, letterSpacing: "-0.025em", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{total}</b>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 16, color: "#475569" }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: "#7c3aed" }} />
                  Menunggu <span style={{ marginLeft: "auto", fontWeight: 800, fontSize: 20, color: "#0f172a", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{pendingCount}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 16, color: "#475569" }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: "#059669" }} />
                  Disetujui <span style={{ marginLeft: "auto", fontWeight: 800, fontSize: 20, color: "#0f172a", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{approvedCount}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 16, color: "#475569" }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: "#e11d48" }} />
                  Ditolak <span style={{ marginLeft: "auto", fontWeight: 800, fontSize: 20, color: "#0f172a", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{rejectedCount}</span>
                </div>
              </div>
            </div>

            <div style={{ marginTop: 26, paddingTop: 20, borderTop: "1px solid #eef2f7", display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12.5, color: "#94a3b8", letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 700 }}>Total pengajuan</span>
              <span style={{ fontSize: 34, fontWeight: 800, color: "#d97706", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.025em" }}>{counts.total}</span>
            </div>
            {pendingCount === 0 && activeTab === "pending" && (
              <div style={{ marginTop: 22, padding: "16px 18px", borderRadius: 18, fontSize: 14, fontWeight: 600, color: "#059669", background: "rgba(5,150,105,0.06)", border: "1px solid rgba(5,150,105,0.18)", display: "flex", alignItems: "center", gap: 12 }}>
                <IconCheck /> Semua permohonan sudah diproses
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
        @media(max-width:1100px){
          .leave-stats{grid-template-columns:repeat(2,minmax(0,1fr))!important;}
          .leave-workbench{grid-template-columns:minmax(0,1fr)!important;}
        }
        @media(max-width:640px){
          .leave-stats{grid-template-columns:minmax(0,1fr)!important;}
        }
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