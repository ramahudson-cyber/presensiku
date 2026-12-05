import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Copy } from "lucide-react";

// Halaman bantu: menampilkan apa yang TERSIMPAN di perangkat ini.
//
// Kenapa harus berupa route React, bukan file HTML terpisah: di iOS, PWA dan
// tab Safari punya penyimpanan TERPISAH. Membuka /diagnosa-sesi.html dari
// ikon home screen pun bisa memuat konteks lain sehingga hasilnya kosong
// padahal sesinya ada. Route ini berjalan di dokumen yang sama dengan
// aplikasi, jadi yang dibaca benar-benar data aplikasi itu sendiri.
export default function DiagnosaSesiPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const online = navigator.onLine !== false;
      const standalone = window.matchMedia("(display-mode: standalone)").matches
        || window.navigator.standalone === true;

      const keys = [];
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      const sbKeys = keys.filter((k) => /^sb-/.test(k));

      let session = null;
      let sessionKey = null;
      for (const k of sbKeys) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k));
          const cand = parsed?.access_token ? parsed : parsed?.currentSession;
          if (cand?.access_token) { session = cand; sessionKey = k; break; }
        } catch { /* lanjut */ }
      }

      let cacheNames = [];
      try { if (window.caches) cacheNames = await caches.keys(); } catch { /* ignore */ }

      const hasSW = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresAt = session?.expires_at ?? null;
      const minsLeft = expiresAt ? Math.round((expiresAt - nowSec) / 60) : null;

      if (cancelled) return;
      setData({
        online, standalone,
        keys, sbKeys, session, sessionKey,
        cacheNames, hasSW,
        nowSec, expiresAt, minsLeft,
        profileCache: !!localStorage.getItem("presensiku_profile_cache"),
        pendingCheckin: !!localStorage.getItem("presensiku_pending_checkin"),
      });
    })();
    return () => { cancelled = true; };
  }, []);

  const copyAll = () => {
    if (!data) return;
    const txt = [
      `online=${data.online}`,
      `standalone=${data.standalone}`,
      `sbKeys=${JSON.stringify(data.sbKeys)}`,
      `sessionKey=${data.sessionKey || "NONE"}`,
      `hasSession=${!!data.session}`,
      `expires_at=${data.expiresAt || "-"} now=${data.nowSec} minsLeft=${data.minsLeft}`,
      `profileCache=${data.profileCache} pendingCheckin=${data.pendingCheckin}`,
      `sw=${data.hasSW} caches=${data.cacheNames.length}`,
      `allKeys=${JSON.stringify(data.keys)}`,
    ].join("\n");
    navigator.clipboard?.writeText(txt).then(
      () => alert("Hasil disalin. Tempel ke chat."),
      () => alert(txt)
    ) || alert(txt);
  };

  const Row = ({ label, value, tone }) => (
    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0">
      <span className="text-[12px] text-slate-500 shrink-0">{label}</span>
      <span className={`text-[12px] font-bold text-right break-all ${
        tone === "ok" ? "text-emerald-600" : tone === "bad" ? "text-red-600"
        : tone === "warn" ? "text-amber-600" : "text-slate-400"}`}>{value}</span>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F2FB] pb-10">
      <header className="bg-[#2F8BF8] px-4 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-3 flex items-center gap-3">
        <button type="button" onClick={() => navigate(-1)} aria-label="Kembali"
          className="w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 19l-7-7 7-7" /></svg>
        </button>
        <h1 className="text-white text-[15px] font-extrabold m-0">Diagnosa Sesi</h1>
      </header>

      <div className="max-w-md mx-auto px-3 pt-3 space-y-3">
        {!data ? (
          <p className="text-center text-[13px] text-slate-400 py-10">Memeriksa…</p>
        ) : (
          <>
            <div className={`rounded-2xl p-3.5 text-[12px] font-bold leading-relaxed ${
              !data.session ? "bg-red-50 text-red-700 border border-red-200"
              : data.minsLeft <= 0 ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "bg-emerald-50 text-emerald-700 border border-emerald-200"}`}>
              {!data.session
                ? "Sesi TIDAK ada di perangkat ini. Inilah sebabnya Anda diminta login."
                : data.minsLeft <= 0
                  ? `Sesi ADA (token lewat ${Math.abs(data.minsLeft)} menit). Aplikasi seharusnya tetap masuk tanpa login.`
                  : `Sesi ADA dan token masih berlaku ${data.minsLeft} menit.`}
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">Perangkat</p>
              <Row label="Koneksi" value={data.online ? "Online" : "Offline"} tone={data.online ? "ok" : "warn"} />
              <Row label="Mode tampilan" value={data.standalone ? "PWA home screen" : "Tab browser"} tone={data.standalone ? "ok" : "warn"} />
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">Sesi</p>
              <Row label="Kunci sb-*" value={data.sbKeys.length ? String(data.sbKeys.length) : "TIDAK ADA"} tone={data.sbKeys.length ? "ok" : "bad"} />
              <Row label="Kunci dipakai" value={data.sessionKey || "—"} />
              <Row label="access_token" value={data.session?.access_token ? "ada" : "TIDAK"} tone={data.session?.access_token ? "ok" : "bad"} />
              <Row label="refresh_token" value={data.session?.refresh_token ? "ada" : "tidak"} tone={data.session?.refresh_token ? "ok" : "warn"} />
              <Row label="user.id" value={data.session?.user?.id || "—"} />
              <Row label="Sisa token" value={data.minsLeft === null ? "—" : data.minsLeft > 0 ? `${data.minsLeft} mnt` : `lewat ${Math.abs(data.minsLeft)} mnt`} tone={data.minsLeft !== null && data.minsLeft <= 0 ? "warn" : "ok"} />
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">Penyimpanan Lain</p>
              <Row label="Cache profil" value={data.profileCache ? "ada" : "tidak"} tone={data.profileCache ? "ok" : "muted"} />
              <Row label="Antrean absen" value={data.pendingCheckin ? "ada" : "tidak"} />
              <Row label="Service Worker" value={data.hasSW ? "aktif" : "belum"} tone={data.hasSW ? "ok" : "warn"} />
              <Row label="Cache PWA" value={String(data.cacheNames.length)} tone={data.cacheNames.length ? "ok" : "bad"} />
              <Row label="Total kunci" value={String(data.keys.length)} />
            </div>

            <button type="button" onClick={copyAll}
              className="w-full py-3 rounded-full bg-[#2F8BF8] text-white text-[13px] font-extrabold flex items-center justify-center gap-2">
              <Copy size={14} /> Salin Semua Hasil
            </button>

            <p className="text-[11px] text-slate-500 leading-relaxed px-1">
              Tekan tombol di atas lalu tempelkan hasilnya ke chat.
              Halaman ini dibuka di dalam aplikasi supaya yang dibaca benar-benar
              data PWA ini — bukan tab browser terpisah.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
