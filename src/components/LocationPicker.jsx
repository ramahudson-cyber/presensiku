import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, Check, Search, Loader2, AlertTriangle, Lock } from "lucide-react";
import { getCurrentPosition, watchPosition, isLocationDisabledError } from "../services/geoService";
import GpsDisabledSheet from "./GpsDisabledSheet";

// Light-mode tokens — per DESIGN.md
const T = {
  surface: '#FFFFFF',
  border: 'rgba(31,41,55,0.08)',
  text: '#0F172A',
  textSec: '#475569',
  textMuted: '#94A3B8',
  rowBg: 'rgba(15,23,42,0.02)',
};

// Jarak titik terpilih ke posisi admin saat ini (readout sekali baca).
// Bila >500 m, tampilkan peringatan: pastikan titik adalah lokasi
// sebenarnya, bukan posisi admin yang sedang duduk di kantor.
function MyPositionDistance({ lat, lng }) {
  const [text, setText] = useState("");
  const [warn, setWarn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setText("");
    setWarn(false);
    getCurrentPosition({ timeout: 15000 })
      .then((pos) => {
        if (cancelled) return;
        const R = 6371000;
        const toRad = (d) => (d * Math.PI) / 180;
        const dLat = toRad(pos.latitude - lat);
        const dLon = toRad(pos.longitude - lng);
        const a = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(lat)) * Math.cos(toRad(pos.latitude)) * Math.sin(dLon / 2) ** 2;
        const meters = Math.round(2 * R * Math.asin(Math.sqrt(a)));
        const label = meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`;
        setText(`Titik ini ${label} dari posisi Anda sekarang.`);
        setWarn(meters > 500);
      })
      .catch(() => { if (!cancelled) { setText(""); setWarn(false); } });
    return () => { cancelled = true; };
  }, [lat, lng]);

  if (!text) return null;
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
      warn
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : "border-gray-200 bg-gray-50 text-gray-600"
    }`}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span>
        {text}{" "}
        {warn && (
          <b>Pastikan ini titik lokasi sebenarnya (mis. rumah/toko), bukan posisi Anda saat ini.</b>
        )}
      </span>
    </div>
  );
}

export default function LocationPicker({
  onCancel,
  onConfirm,
  initialLat = -8.5697,
  initialLng = 116.0821,
  // false saat menambah lokasi baru: tombol Konfirmasi terkunci sampai admin
  // benar-benar memilih titik (klik peta / drag marker / GPS / manual),
  // mencegah tersimpannya koordinat default.
  initialSelected = true,
}) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const accuracyCircleRef = useRef(null);
  const resizeObserverRef = useRef(null);
  const [lat, setLat] = useState(initialLat);
  const [lng, setLng] = useState(initialLng);
  const [hasSelection, setHasSelection] = useState(initialSelected);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [showResults, setShowResults] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  // Sheet "Aktifkan Lokasi" — GPS/layanan lokasi HP mati saat ambil titik
  const [gpsSheetOpen, setGpsSheetOpen] = useState(false);
  const [manualLat, setManualLat] = useState(initialLat.toString());
  const [manualLng, setManualLng] = useState(initialLng.toString());
  // Auto-locate (lokasi baru): GPS di-watch kontinu sampai terkunci ≤20 m,
  // tanpa admin perlu menyentuh peta.
  const [autoLocking, setAutoLocking] = useState(!initialSelected);
  const [gpsLocked, setGpsLocked] = useState(false);
  const watchStopRef = useRef(null);
  const GPS_LOCK_ACCURACY = 20;

  useEffect(() => {
    if (!mapRef.current) return;

    setMapError(false);

    const timer = setTimeout(() => {
      if (!mapRef.current) return;

      const map = L.map(mapRef.current, {
        zoomControl: false,
        attributionControl: false,
        zoom: 17,
        center: [lat, lng],
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
      }).addTo(map);

      map.on("tileerror", () => setMapError(true));

      const icon = L.divIcon({
        className: "",
        html: `<div style="width:28px;height:28px;background:#D6FF00;border:3px solid white;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(214,255,0,0.4);font-size:14px;">📍</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      markerRef.current = L.marker([lat, lng], { icon, draggable: true }).addTo(map);

      markerRef.current.on("dragend", () => {
        const pos = markerRef.current.getLatLng();
        stopAutoWatch();
        setLat(parseFloat(pos.lat.toFixed(6)));
        setLng(parseFloat(pos.lng.toFixed(6)));
        setHasSelection(true);
      });

      map.on("click", (e) => {
        stopAutoWatch();
        if (markerRef.current) markerRef.current.setLatLng(e.latlng);
        setLat(parseFloat(e.latlng.lat.toFixed(6)));
        setLng(parseFloat(e.latlng.lng.toFixed(6)));
        setHasSelection(true);
      });

      map.invalidateSize();
      mapInstanceRef.current = map;

      // Layout sheet bisa berubah setelah 350ms (animasi, scroll) — tanpa
      // invalidateSize ulang, SEMUA klik e.latlng bergeser seragam.
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => {
          requestAnimationFrame(() => mapInstanceRef.current?.invalidateSize());
        });
        ro.observe(mapRef.current);
        resizeObserverRef.current = ro;
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect();
        resizeObserverRef.current = null;
      }
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
        accuracyCircleRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setManualLat(lat.toString());
    setManualLng(lng.toString());
  }, [lat, lng]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      setShowResults(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchResults([]);
      setSearching(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5&accept-language=id`
        );
        const data = await res.json();
        setSearchResults(data || []);
        setShowResults(true);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const isValidCoordinate = (latitude, longitude) => (
    Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
  );

  const updateMapPosition = (newLat, newLng, accuracy = null) => {
    if (!isValidCoordinate(newLat, newLng)) return false;
    setLat(parseFloat(newLat.toFixed(6)));
    setLng(parseFloat(newLng.toFixed(6)));
    setGpsAccuracy(accuracy != null ? Math.round(accuracy) : null);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([newLat, newLng], 17);
      if (markerRef.current) markerRef.current.setLatLng([newLat, newLng]);
    }
    return true;
  };

  const goToResult = (result) => {
    const newLat = parseFloat(result.lat);
    const newLng = parseFloat(result.lon);
    if (!updateMapPosition(newLat, newLng)) return;
    stopAutoWatch();
    // Pilihan pencarian = keputusan eksplisit admin: kunci & tandai terpilih
    // agar koordinat salah tidak tersimpan dari hasil pencarian yang keliru.
    setHasSelection(true);
    setGpsLocked(false);
    setShowResults(false);
    setSearchQuery(result.display_name);
  };

  const handleLocateMe = async () => {
    // Manual re-fix: hentikan auto-watch agar tidak menimpa pilihan user
    watchStopRef.current?.();
    watchStopRef.current = null;
    setAutoLocking(false);
    setLocating(true);
    setLocationError("");
    try {
      const position = await getCurrentPosition({ timeout: 15000 });
      if (!updateMapPosition(position.latitude, position.longitude, position.accuracy)) {
        throw new Error("Koordinat GPS tidak valid");
      }
      setHasSelection(true);
      if (position.accuracy > 20) {
        setLocationError(
          `Akurasi GPS ±${Math.round(position.accuracy)} m — kurang akurat. ` +
          "Ulangi di area terbuka / aktifkan GPS presisi agar titik tidak meleset puluhan meter."
        );
      }
    } catch (error) {
      setLocationError(error?.message || "Lokasi saat ini tidak dapat dibaca");
      // GPS/layanan lokasi mati → tawarkan sheet "Aktifkan Lokasi"
      if (isLocationDisabledError(error)) setGpsSheetOpen(true);
    } finally {
      setLocating(false);
    }
  };

  // Sheet "Aktifkan Lokasi" → Coba Lagi: tutup sheet & ulangi pengambilan
  // lokasi (fungsi ambil lokasi existing di komponen ini).
  const handleGpsRetry = () => {
    setGpsSheetOpen(false);
    handleLocateMe();
  };

  const handleManualInput = () => {
    const newLat = parseFloat(manualLat);
    const newLng = parseFloat(manualLng);
    if (!updateMapPosition(newLat, newLng)) {
      setLocationError("Latitude harus -90 sampai 90 dan longitude -180 sampai 180");
      return;
    }
    stopAutoWatch();
    setHasSelection(true);
    setGpsLocked(false);
    setLocationError("");
  };

  // Lingkaran akurasi GPS di sekitar titik terpilih — visualisasi seberapa
  // besar kemungkinan titik tersimpan meleset dari posisi sebenarnya.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
    if (gpsAccuracy != null && gpsAccuracy > 0) {
      accuracyCircleRef.current = L.circle([lat, lng], {
        radius: gpsAccuracy,
        color: gpsAccuracy > 20 ? "#f59e0b" : "#10b981",
        weight: 1,
        fillColor: gpsAccuracy > 20 ? "#f59e0b" : "#10b981",
        fillOpacity: 0.12,
      }).addTo(map);
    }
  }, [lat, lng, gpsAccuracy]);

  const canConfirm = hasSelection && isValidCoordinate(lat, lng);

  // Auto-locate: watch GPS saat menambah lokasi baru. Setiap fix menggerakkan
  // marker live; begitu akurasi ≤20 m, watch berhenti & Konfirmasi terbuka.
  // Pilihan eksplisit admin (klik/seret/cari/manual) menghentikan auto-watch
  // permanen agar titik tidak tertimpa posisi admin berikutnya.
  const stopAutoWatch = () => {
    watchStopRef.current?.();
    watchStopRef.current = null;
    setAutoLocking(false);
  };
  useEffect(() => {
    if (initialSelected) return undefined; // edit lokasi lama: tidak auto-watch
    let stopped = false;

    watchPosition(
      { timeout: 20000 },
      (pos) => {
        if (stopped) return;
        updateMapPosition(pos.latitude, pos.longitude, pos.accuracy);
        if (pos.accuracy <= GPS_LOCK_ACCURACY) {
          // Kunci fix terbaik — berhenti memindahkan titik
          stopped = true;
          stopAutoWatch();
          setGpsLocked(true);
          setHasSelection(true);
        }
      },
      (err) => {
        if (!stopped) {
          setLocationError(err?.message || "GPS tidak dapat diakses");
          // GPS/layanan lokasi mati → tawarkan sheet "Aktifkan Lokasi"
          if (isLocationDisabledError(err)) setGpsSheetOpen(true);
        }
      }
    ).then((stop) => {
      if (stopped) stop();
      else watchStopRef.current = stop;
    });

    return () => {
      stopped = true;
      watchStopRef.current?.();
      watchStopRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelected]);

  const handleConfirm = () => {
    if (!canConfirm) {
      setLocationError("Lokasi belum terpilih — tunggu GPS terkunci atau pilih manual");
      return;
    }
    watchStopRef.current?.();
    onConfirm(lat, lng);
    onCancel();
  };

  const inputBase = `w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#D9F99D]/50`;
  const ghostBtn = "flex-1 py-2.5 border border-gray-300 text-gray-600 rounded-full text-sm font-medium hover:bg-gray-50 transition-all";

  return (
    <div className="border-t pt-4 mt-4 space-y-4" style={{ borderColor: T.border }}>
      <div>
        <div className="relative">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari alamat atau tempat..."
            className={`${inputBase} pl-9 pr-9`}
          />
          {searching && <Loader2 size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#3F6212] animate-spin" />}
        </div>

        {showResults && searchResults.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xl mt-1">
            <div className="overflow-y-auto" style={{ maxHeight: 192 }}>
              {searchResults.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => goToResult(r)}
                  className="w-full text-left px-3.5 py-2.5 text-xs text-gray-700 hover:bg-gray-50 border-b border-gray-100 last:border-0 transition-colors"
                >
                  <span className="line-clamp-2">{r.display_name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {autoLocking && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[#D9F99D]/25 bg-[#D9F99D]/[0.06] px-3 py-2.5 text-xs text-gray-700">
          <Loader2 size={15} className="animate-spin text-[#3F6212] shrink-0" />
          <span>
            <b>Mengunci GPS presisi…</b> Berdiri tetap di titik lokasi,
            {gpsAccuracy != null ? ` saat ini ±${gpsAccuracy} m` : " mencari sinyal…"} —
            titik akan terisi otomatis saat akurasi ≤20 m.
          </span>
        </div>
      )}
      {gpsLocked && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-700">
          <Lock size={14} className="shrink-0" />
          <span><b>GPS terkunci ±{gpsAccuracy} m</b> — titik terisi otomatis. Periksa peta lalu konfirmasi.</span>
        </div>
      )}

      {locationError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{locationError}</span>
        </div>
      )}

      {!mapError ? (
        <div className="relative rounded-2xl overflow-hidden border border-gray-200" style={{ height: 350, touchAction: "none" }}>
          <div ref={mapRef} className="w-full h-full" />
          <div className="absolute top-3 right-3 z-[1000] flex flex-col gap-2">
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locating}
              className="p-2.5 bg-white shadow-lg rounded-full text-[#3F6212] border border-gray-200 hover:bg-gray-50 transition-all disabled:opacity-60"
              title="Pakai lokasi saya"
            >
              {locating ? <Loader2 size={16} className="animate-spin" /> : <Crosshair size={16} />}
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-600 text-sm">
            <AlertTriangle size={16} />
            <span>Peta tidak dapat dimuat. Masukkan koordinat manual:</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-gray-500 uppercase tracking-wider mb-1 block">Latitude</label>
              <input
                type="number"
                step="any"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                className={inputBase}
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 uppercase tracking-wider mb-1 block">Longitude</label>
              <input
                type="number"
                step="any"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                className={inputBase}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualInput}
            className="w-full py-2 border border-gray-300 text-gray-600 rounded-full text-sm font-medium hover:bg-gray-50 transition-all"
          >
            Terapkan Koordinat
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] text-gray-500 uppercase tracking-wider">Latitude</label>
          <p className="font-mono text-sm font-semibold text-gray-900">{lat}</p>
        </div>
        <div>
          <label className="text-[10px] text-gray-500 uppercase tracking-wider">Longitude</label>
          <p className="font-mono text-sm font-semibold text-gray-900">{lng}</p>
        </div>
      </div>

      {gpsAccuracy != null && (
        <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
          gpsAccuracy > 20
            ? "border-amber-200 bg-amber-50 text-amber-700"
            : "border-emerald-200 bg-emerald-50 text-emerald-700"
        }`}>
          <span className="w-2 h-2 rounded-full" style={{ background: gpsAccuracy > 20 ? "#f59e0b" : "#10b981" }} />
          Akurasi GPS ±{gpsAccuracy} m{gpsAccuracy > 20 ? " — kurang presisi, pertimbangkan ulangi" : " — bagus"}
        </div>
      )}

      {/* Pengaman koordinat "bohong": titik lokasi harus diambil di titik
          sebenarnya — bila admin memilih titik dari kantor, peringatan ini
          muncul agar tidak tersimpan koordinat posisi admin. */}
      <MyPositionDistance lat={lat} lng={lng} />

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          className={ghostBtn}
        >
          Batal
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={!canConfirm}
          title={!canConfirm ? "Pilih titik dulu: klik peta, seret marker, atau pakai GPS" : undefined}
          className="flex-1 py-2.5 bg-[#D6FF00] hover:bg-[#B8E000] text-[#0F172A] rounded-full text-sm font-medium transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:hover:bg-[#D6FF00]"
        >
          <Check size={14} /> Konfirmasi
        </button>
      </div>

      <p className="text-[10px] text-gray-400 text-center">
        Klik di peta, seret marker, atau cari alamat untuk memilih lokasi
      </p>

      {/* ── SHEET AKTIFKAN LOKASI — GPS/layanan lokasi mati ── */}
      <GpsDisabledSheet
        open={gpsSheetOpen}
        onClose={() => setGpsSheetOpen(false)}
        onRetry={handleGpsRetry}
      />
    </div>
  );
}
