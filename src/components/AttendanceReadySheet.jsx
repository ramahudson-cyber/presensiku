import { FingerprintPattern, Loader2, ShieldAlert, CheckCircle2 } from "lucide-react";

const T = {
  border: "rgba(31,41,55,0.08)",
  div: "#F1F5F9",
  text: "#0F172A",
  textSec: "#475569",
  textMuted: "#94A3B8",
  blue: "#2F8BF8",
  blueDeep: "#1F74E0",
  blueTint: "#EEF6FF",
  green: "#10B981",
  amber: "#B45309",
  amberTint: "#FEF3E2",
};

/**
 * Kartu ringkas "Riwayat Hari Ini" di halaman Presensi.
 * Bukan bottom sheet: tidak ada gagang, expand, atau backdrop yang menutup peta.
 * Semua jam/status berasal dari attendance hari ini (DB) — tidak ada nilai dummy.
 */
export default function AttendanceReadySheet({
  mode = "checkin",           // checkin | checkout
  rows = [],
  checkInLabel,
  checkInStatus,
  checkOutLabel,
  note,
  blockedReason,
  closedLabel,
  saving = false,
  fabLabel,
  onAction,
  disabled = false,
  hideFab = false,           // sembunyikan lingkaran sidik jari (mis. saat tombol absen luar yang jadi aksi utama)
}) {
  const deadline = rows.find((r) => r.label === "Batas absen pulang")?.value;

  return (
    <div className={`pointer-events-auto absolute inset-x-4 bottom-5 z-20 rounded-[24px] bg-white px-5 pb-5 ${hideFab ? "pt-5" : "pt-8"}`}
      style={{ border: `1px solid ${T.border}`, boxShadow: "0 8px 30px -14px rgba(15,23,42,0.35)" }}>
      {/* ── Aksi utama: sidik jari menonjol di tepi atas kartu ── */}
      {!hideFab && (
      <div className="absolute -top-[46px] left-1/2 -translate-x-1/2 z-30">
        <div className={`relative ${saving ? "is-scanning" : ""}`}>
          <div className="pointer-events-none">
            <span className="ripple-ring" />
            <span className="ripple-ring r2" />
            <span className="ripple-ring r3" />
          </div>

          <button
            type="button"
            onClick={onAction}
            disabled={disabled || saving}
            aria-label={fabLabel || "Absen masuk"}
            aria-busy={saving ? "true" : "false"}
            className="relative w-[92px] h-[92px] rounded-full flex items-center justify-center text-white
              transition-[transform,box-shadow,opacity] duration-300 active:scale-95
              disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: `linear-gradient(158deg, #4E9EF4 0%, ${T.blue} 52%, ${T.blueDeep} 100%)`,
              boxShadow: "0 1px 2px rgba(24,84,168,0.12), inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -8px 14px -8px rgba(9,44,92,0.06)",
            }}
          >
            {saving || !onAction ? (
              <Loader2 size={38} className="animate-spin text-white/80" />
            ) : (
              <FingerprintPattern size={44} strokeWidth={1.4} />
            )}
          </button>
        </div>
      </div>
      )}

      <div className="flex items-center gap-2.5">
        <h2 className="text-[15px] leading-tight font-extrabold tracking-[-0.01em]" style={{ color: T.text }}>
          Riwayat Hari Ini
        </h2>
        <button type="button" onClick={() => window.location.assign("#/employee/history/all")}
          className="ml-auto inline-flex items-center gap-0.5 text-[12.5px] font-extrabold shrink-0"
          style={{ color: T.blue }}>
          Lihat Semua
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
        </button>
      </div>

      <div className="mt-3.5">
        <div className="flex gap-2.5 min-h-[46px]">
          <div className="w-[18px] flex-none flex flex-col items-center">
            <span className="w-[18px] h-[18px] rounded-full grid place-items-center shrink-0"
              style={{ background: checkInLabel ? T.green : "#CBD5E1" }}>
              {checkInLabel && (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
              )}
            </span>
            <span className="w-[2px] flex-1 my-[3px]" style={{ background: T.div }} />
          </div>
          <div className="pb-2">
            <p className="text-[14px] font-extrabold leading-tight" style={{ color: checkInLabel ? T.text : T.textMuted }}>
              {checkInLabel || "--.-- Wita"}
            </p>
            <p className="text-[12.5px] font-bold mt-0.5 leading-tight"
              style={{ color: checkInLabel ? (checkInStatus?.startsWith("Terlambat") ? T.amber : "#047857") : T.textMuted }}>
              Check In • {checkInStatus || "Belum absen"}
            </p>
          </div>
        </div>
        <div className="flex gap-2.5">
          <div className="w-[18px] flex-none flex justify-center">
            <span className="w-[10px] h-[10px] rounded-full mt-1" style={{ background: checkOutLabel ? T.green : "#CBD5E1" }} />
          </div>
          <div>
            <p className="text-[14px] font-extrabold leading-tight" style={{ color: checkOutLabel ? T.text : T.textMuted }}>
              {checkOutLabel || "--.-- Wita"}
            </p>
            <p className="text-[12.5px] font-bold mt-0.5 leading-tight" style={{ color: checkOutLabel ? "#047857" : T.textMuted }}>
              Check Out • {checkOutLabel ? "Sudah absen" : "Belum absen"}
            </p>
          </div>
        </div>
      </div>

      {mode === "checkout" && deadline && (
        <div className="mt-2.5 rounded-[10px] px-2.5 py-2 text-[12.5px] font-bold"
          style={{ background: T.blueTint, color: "#1E40AF" }}>
          Batas pulang {deadline}
        </div>
      )}
      {blockedReason && (
        <div className="flex items-start gap-2 mt-3 text-[11px] leading-relaxed font-semibold" style={{ color: T.amber }}>
          <ShieldAlert size={13} className="shrink-0 mt-px" />
          <span>{closedLabel || blockedReason}</span>
        </div>
      )}
      {note && (
        <div className="flex items-start gap-2 mt-2 text-[11px] leading-relaxed" style={{ color: T.textSec }}>
          <CheckCircle2 size={13} className="shrink-0 mt-px" />
          <span>{note}</span>
        </div>
      )}
    </div>
  );
}
