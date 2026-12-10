import { useState, useEffect } from "react";
import { getFieldAttendancePage, getFieldAttendanceCounts, reviewFieldAttendance } from "../../services/attendanceService";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import { fieldMapsUrl } from "../../lib/fieldAttendance";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import Skeleton from "../../components/Skeleton";
import BottomSheet from "../../components/BottomSheet";

/* ═══ Badge status review — token sama dengan halaman Izin, Sakit, Cuti ═══ */
const STATUS = {
  pending:   { label: "Menunggu", color: "#6d28d9", bg: "rgba(109,40,217,0.08)", border: "rgba(109,40,217,0.25)" },
  approved:  { label: "Disetujui", color: "#059669", bg: "rgba(5,150,105,0.08)", border: "rgba(5,150,105,0.22)" },
  rejected:  { label: "Ditolak",  color: "#e11d48", bg: "rgba(225,29,72,0.08)", border: "rgba(225,29,72,0.22)" },
};

/* ═══ Ikon SVG inline (gaya halaman Izin, Sakit, Cuti) ═══ */
const IconClock = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>;
const IconCheck = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>;
const IconX = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IconClipboard = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M10 9h4M10 13h4M10 17h4"/></svg>;
const IconCheckCircle = ({ size = 22 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 0-9 9"/><path d="M9 12l2 2 4-4"/></svg>;
const IconWarning = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>;
const IconPin = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>;
const IconCamera = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>;

function fmtDate(d) {
  if (!d) return "–";
  return new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function fmtTime(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar" }).replace(":", ".");
}

/* ═══ Kartu KPI horizontal ringkas ═══ */
function KpiCard({ label, value, caption, badgeClass, icon }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.03)] px-4 py-3.5 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${badgeClass}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
        <p className="text-xl font-extrabold text-slate-900 tabular-nums leading-tight">{value}</p>
        <p className="text-[11px] text-slate-500 truncate">{caption}</p>
      </div>
    </div>
  );
}

function FieldItemCard({ item, onApprove, onRejectClick, onOpenPhoto, processing }) {
  const s = STATUS[item.field_review_status] || STATUS.pending;
  const profile = item.profiles || {};
  const name = profile.full_name || "Pegawai";
  const initial = (name || "P")[0].toUpperCase();
  const mapsUrl = fieldMapsUrl(item.field_latitude, item.field_longitude);
  const reason = item.field_reason || "Tidak ada keterangan";
  const isPending = item.field_review_status === "pending";

  return (
    <div style={{ padding: "28px 0", borderBottom: "1px solid #eef2f7" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div
          style={{
            width: 56, height: 56, borderRadius: 16,
            background: "#f4f2fb", border: "1px solid #e2e8f0",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "#0f172a", fontSize: 18, fontWeight: 800, flexShrink: 0,
          }}
          aria-label={`Initial ${initial}`}
        >{initial}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h4 style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em", color: "#0f172a", lineHeight: 1.2 }}>
            {name}
          </h4>
          {profile.position && (
            <p style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>{profile.position}</p>
          )}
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
            ...(isPending ? { animation: "pulse 1.8s ease-in-out infinite" } : {}),
          }} />
          {s.label}
        </span>
      </div>

      {/* Tanggal + jam masuk/pulang */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 20, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0 }}>
          Waktu
        </span>
        <span style={{ fontSize: 15, fontWeight: 600, color: "#334155", fontVariantNumeric: "tabular-nums" }}>
          {fmtDate(item.date)} · masuk {fmtTime(item.clock_in_time)} Wita
          {item.clock_out_time ? ` · pulang ${fmtTime(item.clock_out_time)} Wita` : " · belum pulang"}
        </span>
        <span
          style={{
            fontSize: 13, fontWeight: 800, color: item.attendance_status === "terlambat" ? "#b45309" : "#059669",
            background: item.attendance_status === "terlambat" ? "rgba(245,158,11,0.08)" : "rgba(5,150,105,0.08)",
            border: `1px solid ${item.attendance_status === "terlambat" ? "rgba(245,158,11,0.22)" : "rgba(5,150,105,0.22)"}`,
            padding: "5px 14px", borderRadius: 9999, fontVariantNumeric: "tabular-nums",
          }}
        >
          {item.attendance_status === "terlambat" ? `Terlambat ${item.late_minutes || 0} mnt` : "Tepat waktu"}
        </span>
      </div>

      {/* Titik GPS + tautan peta */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginTop: 14 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0, paddingTop: 4 }}>
          Lokasi
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          {item.field_latitude != null && item.field_longitude != null ? (
            <p style={{ fontSize: 14.5, color: "#475569", fontVariantNumeric: "tabular-nums" }}>
              {Number(item.field_latitude).toFixed(5)}, {Number(item.field_longitude).toFixed(5)}
              {item.field_accuracy != null ? ` · akurasi ±${Math.round(item.field_accuracy)} m` : ""}
            </p>
          ) : (
            <p style={{ fontSize: 14.5, color: "#94a3b8" }}>Titik GPS tidak tercatat</p>
          )}
          {mapsUrl && (
            <a
              href={mapsUrl} target="_blank" rel="noreferrer"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: 12.5, fontWeight: 700, color: "#1d4ed8" }}
            >
              <IconPin /> Lihat di Peta
            </a>
          )}
        </div>
      </div>

      {/* Keperluan / tujuan */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginTop: 14 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "#94a3b8", flexShrink: 0, paddingTop: 4 }}>
          Keperluan
        </span>
        <p style={{ fontSize: 14.5, lineHeight: 1.6, color: "#475569", flex: 1, maxWidth: "80ch", textWrap: "pretty" }}>
          {reason}
        </p>
      </div>

      {/* Bukti: foto selfie (bila ada) + status verifikasi wajah */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, flexWrap: "wrap" }}>
        {item.selfie_in_url ? (
          <button
            type="button"
            onClick={() => onOpenPhoto(item)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 8,
              padding: "9px 16px", borderRadius: 9999, cursor: "pointer",
              fontFamily: "inherit", fontSize: 12.5, fontWeight: 700,
              color: "#1d4ed8", background: "rgba(47,139,248,0.08)",
              border: "1px solid rgba(47,139,248,0.24)",
            }}
          >
            <IconCamera /> Lihat foto selfie
          </button>
        ) : (
          <span style={{ fontSize: 12.5, color: "#94a3b8" }}>Tanpa foto selfie</span>
        )}
        {item.face_verified === true && (
          <span style={{ fontSize: 12, fontWeight: 700, color: "#059669", background: "rgba(5,150,105,0.08)", border: "1px solid rgba(5,150,105,0.22)", padding: "5px 12px", borderRadius: 9999 }}>
            Wajah sesuai
          </span>
        )}
        {item.face_verified === false && (
          <span style={{ fontSize: 12, fontWeight: 700, color: "#b91c1c", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.22)", padding: "5px 12px", borderRadius: 9999 }}>
            Wajah tidak sesuai — perlu ditinjau
          </span>
        )}
      </div>

      {item.field_review_status === "rejected" && item.field_review_note && (
        <div style={{ marginTop: 18, paddingLeft: 18, borderLeft: "2px solid rgba(225,29,72,0.35)", fontSize: 13.5, lineHeight: 1.6, color: "#be123c", maxWidth: "80ch" }}>
          <span style={{ fontWeight: 700, color: "#e11d48" }}><IconWarning /></span> <b style={{ color: "#64748b", letterSpacing: "0.1em", fontSize: 11 }}>Penolakan:</b> {item.field_review_note}
        </div>
      )}

      {isPending && (
        <div style={{ display: "flex", gap: 18, marginTop: 28 }}>
          <button
            onClick={() => onApprove(item.id)}
            disabled={processing}
            style={{
              display: "inline-flex", alignItems: "center", gap: 12,
              padding: "14px 30px 14px 22px", borderRadius: 9999,
              border: "none", cursor: processing ? "wait" : "pointer",
              fontFamily: "inherit", fontSize: 15, fontWeight: 700,
              color: "#ffffff", background: "#059669",
              boxShadow: "0 1px 3px rgba(5,150,105,0.18)",
              opacity: processing ? 0.6 : 1,
            }}
          >
            Setujui <span style={{ width: 30, height: 30, borderRadius: 9999, background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}><IconCheckCircle /></span>
          </button>
          <button
            onClick={() => onRejectClick(item)}
            disabled={processing}
            style={{
              display: "inline-flex", alignItems: "center", gap: 10,
              padding: "14px 30px", borderRadius: 9999,
              border: "1px solid #e2e8f0", cursor: processing ? "wait" : "pointer",
              fontFamily: "inherit", fontSize: 14.5, fontWeight: 600,
              color: "#64748b", background: "#f8fafc",
              opacity: processing ? 0.6 : 1,
            }}
          >
            Tolak
          </button>
        </div>
      )}
    </div>
  );
}

export default function FieldAttendancePage() {
  const [activeTab, setActiveTab] = useState("pending");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [processing, setProcessing] = useState(false);
  const [successToast, setSuccessToast] = useState("");
  const [photoView, setPhotoView] = useState(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const PAGE_SIZE = 50;

  const load = async () => {
    try {
      setLoading(true);
      const status = activeTab === "pending" ? "pending" : null;
      const [{ rows, total: t }, c] = await Promise.all([
        getFieldAttendancePage({ status, page, pageSize: PAGE_SIZE }),
        getFieldAttendanceCounts(),
      ]);
      setItems(rows || []);
      setTotal(t);
      setCounts(c);
    } catch {
      // silent — keep existing state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [activeTab, page]);

  const { pullDistance, isRefreshing } = usePullToRefresh(load);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [totalPages]);

  const goPending = () => { setActiveTab("pending"); setPage(1); };
  const goHistory = () => { setActiveTab("all"); setPage(1); };

  const handleApprove = async (id) => {
    if (!confirm("Setujui absen luar ini?")) return;
    try {
      setProcessing(true);
      const data = await reviewFieldAttendance(id, { status: "approved" });
      const msg = data.message || "Absen luar disetujui";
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
    if (!rejectModal?.id) { toast.error("ID absensi tidak valid", { position: "bottom-center" }); return; }
    if (!rejectionReason.trim()) { toast.warning("Alasan penolakan wajib diisi", { position: "bottom-center" }); return; }
    try {
      setProcessing(true);
      await reviewFieldAttendance(rejectModal.id, { status: "rejected", note: rejectionReason.trim() });
      toast.success("Absen luar ditolak — status berubah menjadi Alpha", { position: "bottom-center" });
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
    <div style={{ width: "100%", padding: "16px 0 60px", position: "relative" }}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* ═══ Header ═══ */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Absensi Luar</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {counts.total} absen luar · {counts.pending > 0 ? `${counts.pending} butuh keputusan` : "semua sudah ditinjau"}
          </p>
        </div>
      </div>

      {/* ═══ Kartu KPI ═══ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <KpiCard label="Menunggu" value={counts.pending} caption="Butuh keputusan" badgeClass="bg-indigo-50 text-indigo-600" icon={<IconClock size={20} />} />
        <KpiCard label="Disetujui" value={counts.approved} caption="Tetap dihitung hadir" badgeClass="bg-emerald-50 text-emerald-600" icon={<IconCheck size={20} />} />
        <KpiCard label="Ditolak" value={counts.rejected} caption="Status menjadi Alpha" badgeClass="bg-rose-50 text-rose-600" icon={<IconX size={20} />} />
        <KpiCard label="Total Absen Luar" value={counts.total} caption="Semua absen luar" badgeClass="bg-amber-50 text-amber-600" icon={<IconClipboard size={20} />} />
      </div>

      {/* ═══ Daftar absen luar ═══ */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.03)] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-bold text-slate-900">
            {activeTab === "pending" ? "Absen Luar Menunggu" : "Semua Absen Luar"}
            <span className="ml-2 text-xs font-semibold text-slate-400">
              {activeTab === "pending" ? counts.pending : counts.total} data
            </span>
          </h2>
          <button
            type="button"
            onClick={activeTab === "pending" ? goHistory : goPending}
            className="text-xs font-medium text-slate-700 hover:text-blue-600 bg-white border border-slate-200 hover:border-slate-300 px-3 py-1.5 rounded-lg transition whitespace-nowrap cursor-pointer"
          >
            {activeTab === "pending" ? "Lihat Riwayat Keputusan" : "Kembali ke Menunggu"}
          </button>
        </div>

        {loading ? (
          <div className="py-6" style={{ display: "grid", gap: 12 }}>
            <Skeleton width="60%" height={14} />
            <Skeleton width="100%" height={12} />
            <Skeleton width="80%" height={12} />
            <Skeleton width="40%" height={36} radius={999} />
          </div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-semibold text-slate-900">
              {activeTab === "pending" ? "Semua absen luar telah ditinjau" : "Belum ada absen luar"}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {activeTab === "pending"
                ? "Absen dari lokasi lain akan muncul di sini untuk ditinjau."
                : "Absen luar pegawai akan tercatat di sini beserta bukti GPS dan alasannya."}
            </p>
          </div>
        ) : (
          <div>
            {items.map((item) => (
              <FieldItemCard
                key={item.id}
                item={item}
                onApprove={handleApprove}
                onRejectClick={(it) => setRejectModal({ id: it.id, name: it.profiles?.full_name || "Pegawai" })}
                onOpenPhoto={(it) => setPhotoView(it)}
                processing={processing}
              />
            ))}
          </div>
        )}

        {/* Paginasi */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-4">
            <button
              type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
              className="text-xs font-medium text-slate-700 bg-white border border-slate-200 px-3 py-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Sebelumnya
            </button>
            <span className="text-xs text-slate-500 tabular-nums">Halaman {page} dari {totalPages}</span>
            <button
              type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
              className="text-xs font-medium text-slate-700 bg-white border border-slate-200 px-3 py-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Berikutnya
            </button>
          </div>
        )}
      </div>

      {/* ═══ Modal tolak (alasan wajib) ═══ */}
      {rejectModal && (
        <div
          onClick={() => { setRejectModal(null); setRejectionReason(""); }}
          style={{
            position: "fixed", inset: 0, zIndex: 40,
            background: "rgba(15,23,42,0.45)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 28,
          }}
          role="dialog" aria-modal="true" aria-label="Tolak absen luar"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%", maxWidth: 500,
              background: "#ffffff", border: "1px solid #e2e8f0",
              borderRadius: 34, padding: 12, boxShadow: "0 2px 4px rgba(0,0,0,0.04)",
            }}
          >
            <div style={{ background: "#fbfcfe", borderRadius: 26, padding: 30 }}>
              <h3 style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.025em", lineHeight: 1.15, color: "#0f172a" }}>Tolak Absen Luar</h3>
              <p style={{ fontSize: 14, color: "#64748b", marginTop: 8 }}>
                Pegawai: <b style={{ color: "#0f172a", fontWeight: 700 }}>{rejectModal.name}</b>
              </p>
              <p style={{ fontSize: 13, color: "#64748b", marginTop: 6, lineHeight: 1.5 }}>
                Status absen berubah menjadi <b>Alpha</b> dan tidak dihitung hadir.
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
                  }}
                >Batal</button>
                <button
                  onClick={handleReject}
                  disabled={processing}
                  style={{
                    flex: 1, padding: "14px 20px", borderRadius: 9999, border: "none",
                    cursor: processing ? "wait" : "pointer", fontSize: 14.5, fontWeight: 600,
                    background: "linear-gradient(180deg,#fb7185,#e11d48)", color: "#fff",
                    opacity: processing ? 0.6 : 1,
                  }}
                >{processing ? "Menolak..." : "Tolak Absen Luar"}</button>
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
        }}>
          <IconCheck /> {successToast}
        </div>
      )}

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1;transform:scale(1);} 50%{opacity:0.45;transform:scale(1.3);} }
        @media(prefers-reduced-motion:reduce){ *,*::before,*::after{animation:none!important;transition:none!important;} }
      `}</style>

      {/* Pratinjau foto selfie. Gambar baru dimuat saat sheet dibuka. */}
      <BottomSheet
        open={Boolean(photoView)}
        onClose={() => setPhotoView(null)}
        title="Foto selfie"
        subtitle={photoView ? (photoView.profiles?.full_name || "Pegawai") : ""}
      >
        {photoView?.selfie_in_url && (
          <div className="pb-2">
            <img
              src={photoView.selfie_in_url}
              alt={`Foto selfie ${photoView.profiles?.full_name || "pegawai"}`}
              className="w-full rounded-2xl object-contain bg-slate-100"
              style={{ maxHeight: 420 }}
            />
            <p className="text-xs text-slate-500 mt-2">
              Absen masuk {fmtDate(photoView.date)} · {fmtTime(photoView.clock_in_time)} Wita
            </p>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
