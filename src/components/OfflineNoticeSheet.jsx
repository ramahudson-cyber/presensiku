import BottomSheet from "./BottomSheet";
import { WifiOff, CheckCircle2 } from "lucide-react";

// Sheet "Sedang Offline" — muncul saat pegawai membuka halaman presensi tanpa
// koneksi. Tujuannya memberi tahu bahwa absen masuk TETAP BISA dan tersimpan
// di perangkat, supaya pegawai tidak mengira aplikasi rusak lalu menyerah.
//
// Pola sama dengan GpsDisabledSheet: komponen tipis di atas BottomSheet,
// tanpa logika jaringan sendiri (status datang dari props).
export default function OfflineNoticeSheet({ open, onClose, hasQueued, canQueue }) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Sedang Offline"
      subtitle="Tidak ada koneksi internet saat ini"
    >
      <div className="pb-2">
        <div className="flex flex-col items-center text-center gap-3 mb-4">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-[linear-gradient(135deg,rgba(245,158,11,0.16)_0%,rgba(217,119,6,0.10)_100%)] border border-[rgba(245,158,11,0.28)]">
            <WifiOff size={26} className="text-[#B45309]" />
          </div>

          {hasQueued ? (
            <>
              <p className="text-sm text-gray-700 leading-relaxed max-w-[310px]">
                Absen Anda <b>sudah tersimpan</b> di perangkat dan akan terkirim
                otomatis begitu sinyal kembali.
              </p>
              <div className="flex items-center gap-2 rounded-xl px-3 py-2 bg-emerald-50 border border-emerald-200">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                <span className="text-[11.5px] font-semibold text-emerald-700">
                  Menunggu sinyal — tidak perlu absen ulang
                </span>
              </div>
            </>
          ) : canQueue ? (
            <>
              <p className="text-sm text-gray-700 leading-relaxed max-w-[310px]">
                Anda <b>tetap bisa absen masuk</b> sekarang. Data akan disimpan di
                perangkat dan terkirim otomatis saat sinyal kembali.
              </p>
              <p className="text-xs text-gray-500 leading-relaxed max-w-[300px]">
                Waktu absen mengikuti saat tombol ditekan, bukan saat terkirim —
                jadi Anda tidak dihitung terlambat.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-700 leading-relaxed max-w-[310px]">
                Absen offline belum bisa dipakai karena jam server belum pernah
                tersinkron di perangkat ini.
              </p>
              <p className="text-xs text-gray-500 leading-relaxed max-w-[300px]">
                Buka aplikasi sekali saat ada sinyal, lalu absen offline tersedia.
              </p>
            </>
          )}

          <div className="w-full rounded-xl px-3 py-2.5 bg-slate-50 border border-slate-200 text-left">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 m-0 mb-1">
              Tetap berjalan offline
            </p>
            <p className="text-[11.5px] text-slate-600 m-0 leading-relaxed">
              Absen masuk · lihat jadwal · riwayat yang sudah dimuat
            </p>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 m-0 mb-1 mt-2">
              Perlu sinyal
            </p>
            <p className="text-[11.5px] text-slate-600 m-0 leading-relaxed">
              Absen pulang · ajukan koreksi · lihat slip gaji terbaru
            </p>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-full text-white text-sm font-semibold transition-all active:scale-95 bg-[#2F8BF8] hover:bg-[#1F74E0]"
        >
          Mengerti
        </button>
      </div>
    </BottomSheet>
  );
}
