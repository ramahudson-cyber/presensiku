import { useState, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { isPayrollEnabled, getMyPayrollLines, ensureMyPayrollLine } from "../../services/payrollService";
import { getWitaDateKey } from "../../lib/shiftTime";
import { getCurrentVersion } from "../../services/updateService";
import { Wallet, Loader2, Download, Info, CalendarSearch } from "lucide-react";
import { toast } from "react-toastify";
import { toUserMessage } from "../../lib/userMessage";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import EmployeeAppBar from "../../components/EmployeeAppBar";
import Skeleton from "../../components/Skeleton";

const rupiah = (n) => "Rp" + Number(n || 0).toLocaleString("id-ID");
// Periode WITA (bukan UTC) — toISOString() meleset sehari di sekitar
// pergantian bulan, sehingga slip bulan depan bisa ikut dibuat.
const currentPeriod = () => getWitaDateKey().slice(0, 7) + "-01";
const monthLabel = (period) => {
  const d = new Date(period + "T00:00:00");
  return d.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
};
const statusEnum = {
  asn: "ASN",
  pppk_penuh_waktu: "PPPK Penuh Waktu",
  pppk_paruh_waktu: "PPPK Paruh Waktu",
  tpk: "TPK",
};

function EmployeeSalaryPage() {
  const { user } = useAuth();
  const [enabled, setEnabledState] = useState(null);
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pickPeriod, setPickPeriod] = useState(currentPeriod());
  const [ensuring, setEnsuring] = useState(false);

  // Uang lembur sudah tersimpan di baris slip (overtime_hours/overtime_amount)
  // dan sudah termasuk dalam total_received — tidak perlu query terpisah.
  //
  // Muat data slip. Dipanggil manual (tombol/pull-to-refresh) — untuk effect
  // awal, logikanya ditulis inline dengan dependency primitif (user?.id) agar
  // tidak ada fungsi yang berubah identitas setiap render. Sebelumnya `load`
  // dipakai sebagai dependency effect sehingga effect berjalan tanpa henti
  // (setState → render → fungsi baru → effect lagi) dan halaman selalu
  // berputar "loading".
  const load = async () => {
    setLoading(true);
    try {
      const rows = await getMyPayrollLines(user.id);
      // Slip bulan yang belum berjalan (mis. dibuat saat jam UTC masih
      // bulan lalu) tidak ditampilkan — tidak ada kehadiran di dalamnya.
      const thisPeriod = currentPeriod();
      setLines(rows.filter((l) => l.period_month <= thisPeriod));
    } catch {
      setLines([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const on = await isPayrollEnabled();
        if (cancelled) return;
        setEnabledState(on);
        if (on) {
          // Segarkan slip bulan berjalan dari attendance terbaru — potongan
          // no_checkout tampil begitu batas 1 jam setelah jam selesai lewat.
          // Timeout: RPC bisa menunggu row lock; tanpa batas, spinner bisa
          // menggantung selamanya. Kegagalan diabaikan (data tetap dimuat).
          try {
            await Promise.race([
              ensureMyPayrollLine(currentPeriod()),
              new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 15000)),
            ]);
          } catch { /* diam — lanjut muat slip */ }
          if (cancelled) return;
          try {
            // Batas waktu: tanpa ini, request yang menggantung (jaringan/lock)
            // membuat halaman berputar "loading" selamanya.
            const myLines = await Promise.race([
              getMyPayrollLines(user.id),
              new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 20000)),
            ]);
            const thisPeriod = currentPeriod();
            if (!cancelled) setLines(myLines.filter((l) => l.period_month <= thisPeriod));
          } catch {
            if (!cancelled) setLines([]);
          }
        }
        if (!cancelled) setLoading(false);
      } catch {
        if (!cancelled) {
          setEnabledState(false);
          setLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const { pullDistance, isRefreshing } = usePullToRefresh(load);

  // Slip bulan pilihan: buat (bila belum ada) atau hitung ulang dari
  // attendance terbaru — potongan no_checkout/pulang cepat selalu segar
  const openPickedSlip = async () => {
    setEnsuring(true);
    try {
      const res = await Promise.race([
        ensureMyPayrollLine(pickPeriod),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Server terlalu lama merespons — coba lagi.")), 20000)),
      ]);
      if (res?.success) {
        await load();
        toast.success(res.message || `Slip ${monthLabel(pickPeriod)} diperbarui`);
      } else {
        toast.error(res?.error || "Gagal membuat slip");
      }
    } catch (err) {
      toast.error(toUserMessage(err, "Gagal membuat slip"));
    } finally {
      setEnsuring(false);
    }
  };

  const downloadSlip = (line) => {
    const orgName = user?.organization?.name || "e-Hadir";
    const win = window.open("", "_blank", "width=720,height=900");
    if (!win) return;
    const rows = [
      ["Gaji / Komponen", rupiah(line.base_component)],
      ["Hari Kerja", `${line.work_days} hari`],
      ["Hadir", `${line.hadir} hari`],
      ...(Number(line.overtime_amount || 0) > 0
        ? [[
            Number(line.overtime_hours || 0) > 0
              ? `Lembur (${Number(line.overtime_hours).toLocaleString("id-ID")} jam)`
              : "Lembur",
            "+ " + rupiah(line.overtime_amount),
          ]]
        : []),
      ...(Number(line.overtime_forfeited_amount || 0) > 0
        ? [[
            Number(line.overtime_forfeited_hours || 0) > 0
              ? `Lembur hangus — tidak absen pulang (${Number(line.overtime_forfeited_hours).toLocaleString("id-ID")} jam)`
              : "Lembur hangus — tidak absen pulang",
            "tidak dibayar",
          ]]
        : []),
      ["Terlambat", `${line.terlambat} kali (${line.late_minutes_total} menit)`],
      ["Alpha", `${line.alpha_days} hari`],
      ["Izin / Sakit", `${line.izin_days} / ${line.sakit_days} hari`],
      ["Potongan Keterlambatan", "− " + rupiah(line.late_deduction)],
      ["Potongan Alpha", "− " + rupiah(line.alpha_deduction)],
      ...(line.no_checkout_days > 0
        ? [["Potongan Tidak Absen Pulang", `− ${rupiah(line.no_checkout_deduction)} (${line.no_checkout_days} hari)`]]
        : []),
      ...(line.early_leave_days > 0
        ? [["Potongan Pulang Cepat", `− ${rupiah(line.early_leave_deduction)} (${line.early_leave_days} hari)`]]
        : []),
    ];
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Slip Gaji ${monthLabel(line.period_month)}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 40px; color: #111; }
        .kop { text-align: center; border-bottom: 3px double #333; padding-bottom: 12px; margin-bottom: 24px; }
        .kop h1 { font-size: 18px; margin: 0; text-transform: uppercase; }
        .kop p { font-size: 11px; color: #555; margin: 4px 0 0; }
        h2 { font-size: 14px; text-align: center; margin: 18px 0; text-transform: uppercase; letter-spacing: 1px; }
        .id { font-size: 11px; margin-bottom: 14px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        td { padding: 7px 8px; border-bottom: 1px solid #eee; }
        td:first-child { width: 45%; color: #444; }
        td:last-child { text-align: right; font-weight: 600; }
        tr.total td { background: #f1f5f9; font-weight: 800; font-size: 13px; border-top: 2px solid #333; }
        .ttd { margin-top: 56px; display: flex; justify-content: space-between; font-size: 12px; text-align: center; }
        .ttd .box { width: 220px; }
        .ttd .line { margin-top: 64px; border-top: 1px solid #333; padding-top: 4px; }
        @media print { body { margin: 12mm; } }
      </style></head><body>
      <div class="kop"><h1>${orgName}</h1><p>Slip Gaji Berbasis Kehadiran</p></div>
      <h2>Slip Gaji — ${monthLabel(line.period_month)}</h2>
      <div class="id">
        <b>${line.user?.full_name || user?.full_name || ""}</b> (${line.user?.username || user?.username || ""})
        — ${statusEnum[line.user?.employee_status] || user?.employee_status || "Pegawai"}
      </div>
      <table>
        ${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}
        <tr class="total"><td>TOTAL DITERIMA</td><td>${rupiah(line.total_received)}</td></tr>
      </table>
      <div class="ttd">
        <div class="box"><div>Pegawai Ybs.</div><div class="line">${line.user?.full_name || ""}</div></div>
        <div class="box"><div>Kepala Unit ${orgName}</div><div class="line">&nbsp;</div></div>
      </div>
      <script>window.onload = () => setTimeout(() => window.print(), 300);</script>
      </body></html>`);
    win.document.close();
  };

  if (enabled === null || loading) {
    return (
      <div className="min-h-screen w-full bg-slate-50">
        <EmployeeAppBar title="Slip Gaji" size="compact" />
        <div className="max-w-md mx-auto p-4" style={{ display: "grid", gap: 16 }}>
          <Skeleton width={190} height={10} style={{ margin: "0 auto" }} />
          <div className="bg-white rounded-3xl border p-4" style={{ borderColor: T_BORDER }}>
            <Skeleton width={140} height={9} />
            <div className="flex items-end gap-2 mt-2">
              <Skeleton width="100%" height={38} radius={16} />
              <Skeleton width={74} height={34} radius={999} />
            </div>
          </div>
          {[0, 1].map((i) => (
            <div key={i} className="bg-white rounded-3xl border overflow-hidden" style={{ borderColor: T_BORDER }}>
              <div className="px-5 pt-4 pb-3 flex items-center justify-between" style={{ borderBottom: `1px solid ${T_BORDER}` }}>
                <div style={{ display: "grid", gap: 7 }}>
                  <Skeleton width={110} height={13} />
                  <Skeleton width={72} height={8} />
                </div>
                <Skeleton width={86} height={26} radius={999} />
              </div>
              <div className="px-5 py-4" style={{ display: "grid", gap: 10 }}>
                {[0, 1, 2, 3].map((j) => (
                  <div key={j} className="flex items-center justify-between">
                    <Skeleton width={`${50 + (j % 2) * 12}%`} height={10} />
                    <Skeleton width={64} height={10} />
                  </div>
                ))}
                <div className="flex items-center justify-between pt-3" style={{ borderTop: `1px solid ${T_BORDER}` }}>
                  <Skeleton width={84} height={13} />
                  <Skeleton width={96} height={16} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="min-h-screen w-full bg-slate-50">
        <EmployeeAppBar title="Slip Gaji" size="compact" />
        <div className="flex items-center justify-center p-6 py-12">
          <div className="bg-white rounded-3xl p-8 border text-center max-w-sm" style={{ borderColor: T_BORDER }}>
            <Info size={26} className="mx-auto mb-3 text-slate-400" />
            <p className="text-sm text-slate-600">Modul gaji belum diaktifkan untuk instansi Anda.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-slate-50">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      <EmployeeAppBar title="Slip Gaji" size="compact" />
      <div className="max-w-md mx-auto p-4 space-y-4">
        <p className="text-xs text-slate-500 text-center">Riwayat gaji berbasis kehadiran</p>

        {/* Pilih bulan — bulan lampau dibuat otomatis dari data absensi */}
        <div className="bg-white rounded-3xl border p-4 flex items-end gap-2" style={{ borderColor: T_BORDER }}>
          <div className="flex-1">
            <label className="block text-[10px] font-semibold uppercase tracking-wider mb-1 text-slate-400">
              Buka slip bulan tertentu
            </label>
            <input
              type="month"
              value={pickPeriod.slice(0, 7)}
              max={currentPeriod().slice(0, 7)}
              onChange={(e) => e.target.value && setPickPeriod(e.target.value + "-01")}
              className="w-full px-3 py-2 rounded-2xl border text-sm text-slate-800 focus:outline-none focus:border-[#2F8BF8]"
              style={{ borderColor: T_BORDER }}
            />
          </div>
          <button
            onClick={openPickedSlip}
            disabled={ensuring}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2F8BF8] text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50 transition-all shrink-0"
          >
            {ensuring ? <Loader2 size={13} className="animate-spin" /> : <CalendarSearch size={13} />}
            Buka
          </button>
        </div>

        {lines.length === 0 ? (
          <div className="bg-white rounded-3xl border p-10 text-center space-y-2" style={{ borderColor: T_BORDER }}>
            <Wallet size={26} className="mx-auto text-slate-300" />
            <p className="text-sm text-slate-500">Belum ada data gaji.</p>
            <p className="text-[11px] text-slate-400">Pilih bulan di atas lalu tekan Buka — slip dibuat otomatis dari data absensi.</p>
          </div>
        ) : (
          lines.map((line) => (
            <div key={line.id} className="bg-white rounded-3xl border shadow-sm overflow-hidden" style={{ borderColor: T_BORDER }}>
              <div className="px-5 pt-4 pb-3 border-b flex items-center justify-between" style={{ borderColor: T_BORDER }}>
                <div>
                  <p className="font-bold text-slate-900">{monthLabel(line.period_month)}</p>
                  <p className="text-[10px] text-slate-400">
                    Status: {line.status === "final" ? "Final" : "Draft"}
                  </p>
                </div>
                <button
                  onClick={() => downloadSlip(line)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full bg-[#2F8BF8]/10 text-[#2F8BF8] hover:bg-[#2F8BF8]/20 transition-colors"
                >
                  <Download size={12} /> Unduh PDF
                </button>
              </div>
              <div className="px-5 py-3 space-y-1.5 text-[13px]">
                <Row label="Gaji / Komponen" value={rupiah(line.base_component)} />
                <Row label={`Hadir ${line.hadir} dari ${line.work_days} hari`} value="" muted />
                {Number(line.overtime_amount || 0) > 0 && (
                  <Row
                    label={Number(line.overtime_hours || 0) > 0
                      ? `Lembur ${Number(line.overtime_hours).toLocaleString("id-ID")} jam`
                      : "Lembur"}
                    value={"+" + rupiah(line.overtime_amount)}
                    green
                  />
                )}
                {Number(line.overtime_forfeited_amount || 0) > 0 && (
                  <Row
                    label={Number(line.overtime_forfeited_hours || 0) > 0
                      ? `Lembur ${Number(line.overtime_forfeited_hours).toLocaleString("id-ID")} jam — hangus (tidak absen pulang)`
                      : "Lembur — hangus (tidak absen pulang)"}
                    value="tidak dibayar"
                    muted
                  />
                )}
                <Row label={`Terlambat ${line.terlambat}× (${line.late_minutes_total} mnt)`} value={"− " + rupiah(line.late_deduction)} red />
                <Row label={`Alpha ${line.alpha_days} hari`} value={"− " + rupiah(line.alpha_deduction)} red />
                {line.no_checkout_days > 0 && (
                  <Row
                    label={`Tidak absen pulang ${line.no_checkout_days} hari`}
                    value={"− " + rupiah(line.no_checkout_deduction)}
                    red
                  />
                )}
                {line.early_leave_days > 0 && (
                  <Row
                    label={`Pulang cepat ${line.early_leave_days} hari`}
                    value={"− " + rupiah(line.early_leave_deduction)}
                    red
                  />
                )}
                <Row label={`Izin ${line.izin_days} hari · Sakit ${line.sakit_days} hari`} value="tidak dipotong" muted />
                <div className="border-t pt-2.5 mt-2.5 flex items-center justify-between" style={{ borderColor: T_BORDER }}>
                  <span className="font-extrabold text-slate-900">DITERIMA</span>
                  <span className="font-extrabold text-emerald-600 text-base">{rupiah(line.total_received)}</span>
                </div>
              </div>
            </div>
          ))
        )}

        <p className="text-center text-[10px] text-slate-400 pt-2">v{getCurrentVersion().version} — e-Hadir</p>
      </div>
    </div>
  );
}

const T_BORDER = "rgba(31,41,55,0.08)";

function Row({ label, value, red, muted, green }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={muted ? "text-slate-400" : "text-slate-600"}>{label}</span>
      <span className={`font-semibold whitespace-nowrap ${red ? "text-red-500" : green ? "text-emerald-600" : muted ? "text-slate-400 italic text-[11px]" : "text-slate-800"}`}>
        {value}
      </span>
    </div>
  );
}

export default EmployeeSalaryPage;
