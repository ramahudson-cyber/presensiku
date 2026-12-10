import { useEffect, useRef, useState } from "react";
import BottomSheet from "./BottomSheet";
import { getCropRect, adjustOffsetForZoom, cropImageToFile } from "../lib/cropImage";

// Editor posisi foto profil: geser foto di dalam lingkaran avatar + zoom,
// lalu potong area lingkaran itu (bukan tengah otomatis). Dipakai halaman
// Edit Profil (admin & pegawai) setelah pengguna memilih foto.
const T = {
  text: "#0F172A",
  textSec: "#475569",
  textMuted: "#94A3B8",
  border: "rgba(31,41,55,0.08)",
};
const FRAME_MAX = 320;
const ZOOM_MIN = 1;
const ZOOM_MAX = 3;
const NUDGE = 10; // geser tombol panah (px layar)

function clampOffset(o, dispW, dispH, frame) {
  return {
    x: Math.min(0, Math.max(frame - dispW, o.x)),
    y: Math.min(0, Math.max(frame - dispH, o.y)),
  };
}

export default function AvatarCropEditor({ open, imageUrl, onApply, onClose, onImageError }) {
  const frameRef = useRef(null);
  const imgRef = useRef(null);
  const dragRef = useRef(null);
  const [natural, setNatural] = useState(null); // { w, h } gambar asli
  const [zoom, setZoom] = useState(ZOOM_MIN);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [cropping, setCropping] = useState(false);
  const [cropError, setCropError] = useState(null);

  // Reset setiap kali editor dibuka / gambar berganti.
  useEffect(() => {
    if (!open) return;
    setNatural(null);
    setZoom(ZOOM_MIN);
    setOffset({ x: 0, y: 0 });
    setCropping(false);
    setCropError(null);
  }, [open, imageUrl]);

  const frameSize = () => frameRef.current?.clientWidth || FRAME_MAX;
  const baseScale = () => (natural ? Math.max(frameSize() / natural.w, frameSize() / natural.h) : 1);
  const scale = baseScale() * zoom;
  const dispW = natural ? natural.w * scale : 0;
  const dispH = natural ? natural.h * scale : 0;
  const shown = clampOffset(offset, dispW, dispH, frameSize());

  // Posisi awal: tengah (sama seperti sekarang) — pengguna geser dari sini.
  const handleImgLoad = () => {
    const el = imgRef.current;
    if (!el) return;
    const w = el.naturalWidth;
    const h = el.naturalHeight;
    const s = frameSize();
    const base = Math.max(s / w, s / h);
    setNatural({ w, h });
    setOffset({ x: (s - w * base) / 2, y: (s - h * base) / 2 });
  };

  const onPointerDown = (e) => {
    if (!natural) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    setCropError(null);
    setOffset(clampOffset({ x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) }, dispW, dispH, frameSize()));
  };
  const onPointerUp = () => { dragRef.current = null; };

  // Keyboard: tombol panah menggeser foto (aksesibilitas — drag saja tidak cukup).
  const onKeyDown = (e) => {
    if (!natural) return;
    const step = NUDGE;
    const next = { ...offset };
    if (e.key === "ArrowLeft") next.x += step;
    else if (e.key === "ArrowRight") next.x -= step;
    else if (e.key === "ArrowUp") next.y += step;
    else if (e.key === "ArrowDown") next.y -= step;
    else return;
    e.preventDefault();
    setCropError(null);
    setOffset(clampOffset(next, dispW, dispH, frameSize()));
  };

  const onZoom = (e) => {
    const z = parseFloat(e.target.value);
    const oldScale = baseScale() * zoom;
    const newScale = baseScale() * z;
    const next = adjustOffsetForZoom({ frameSize: frameSize(), oldScale, newScale, offsetX: offset.x, offsetY: offset.y });
    setCropError(null);
    setZoom(z);
    setOffset(clampOffset({ x: next.offsetX, y: next.offsetY }, natural.w * newScale, natural.h * newScale, frameSize()));
  };

  const handleApply = async () => {
    if (!natural || !imgRef.current) return;
    setCropping(true);
    setCropError(null);
    try {
      const rect = getCropRect({ imgWidth: natural.w, imgHeight: natural.h, frameSize: frameSize(), zoom, offsetX: shown.x, offsetY: shown.y });
      const file = await cropImageToFile(imgRef.current, rect);
      onApply(file);
    } catch (err) {
      setCropError(err?.message || "Foto tidak dapat dipotong. Coba lagi.");
    } finally {
      setCropping(false);
    }
  };

  // Pratinjau lingkaran: skala yang sama dengan frame, diperkecil ke 72px.
  const previewScale = 72 / frameSize();

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Atur Foto Profil"
      subtitle="Geser foto untuk mengatur posisi • Slider untuk memperbesar / memperkecil"
    >
      <div className="flex justify-center">
        <div
          ref={frameRef}
          role="img"
          aria-label="Foto profil. Geser untuk mengatur posisi, atau pakai tombol panah."
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="relative overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[#2F8BF8]"
          style={{ width: "min(78vw, 320px)", aspectRatio: "1", background: "#0F172A", touchAction: "none", cursor: natural ? "grab" : "default" }}
        >
          {imageUrl && (
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Foto yang diatur posisinya"
              draggable={false}
              onLoad={handleImgLoad}
              onError={onImageError}
              style={{ position: "absolute", width: dispW, height: dispH, left: shown.x, top: shown.y, pointerEvents: "none", userSelect: "none" }}
            />
          )}
          {/* Area di luar lingkaran digelapkan — yang terang itulah hasil akhirnya. */}
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: "radial-gradient(circle at 50% 50%, transparent 0 49.5%, rgba(15,23,42,0.55) 50.5%)" }} />
          <div className="absolute inset-0 rounded-full pointer-events-none"
            style={{ border: "2px solid #fff", boxShadow: "0 0 0 1px rgba(15,23,42,0.15)" }} />
        </div>
      </div>

      {cropError && (
        <p className="text-[11px] mt-3 text-center" style={{ color: "#B91C1C" }}>{cropError}</p>
      )}

      <div className="flex items-center gap-3 mt-4 px-1">
        <span className="text-xs shrink-0" style={{ color: T.textSec }}>Perkecil</span>
        <input
          type="range"
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          step="0.01"
          value={zoom}
          onChange={onZoom}
          disabled={!natural || cropping}
          aria-label="Perbesar atau perkecil foto"
          className="flex-1 h-11 accent-[#2F8BF8]"
        />
        <span className="text-xs shrink-0" style={{ color: T.textSec }}>Perbesar</span>
      </div>

      <div className="flex items-center gap-3.5 mt-4 rounded-2xl p-3"
        style={{ background: "#F8FAFC", border: `1px solid ${T.border}` }}>
        <div className="w-[72px] h-[72px] rounded-full overflow-hidden relative shrink-0"
          style={{ background: "#EEF6FF", border: "2px solid #2F8BF8" }}>
          {imageUrl && (
            <img src={imageUrl} alt="" aria-hidden="true"
              style={{ position: "absolute", width: dispW * previewScale, height: dispH * previewScale, left: shown.x * previewScale, top: shown.y * previewScale, pointerEvents: "none" }} />
          )}
        </div>
        <p className="text-xs leading-relaxed" style={{ color: T.textSec }}>
          <b style={{ color: T.text }}>Pratinjau.</b> Seperti ini foto akan tampil di profil, sidebar, dan header — sama persis dengan lingkaran di editor.
        </p>
      </div>

      <div className="flex gap-2.5 mt-4">
        <button
          type="button"
          onClick={onClose}
          disabled={cropping}
          className="flex-1 py-3.5 rounded-2xl text-sm font-semibold transition-all active:scale-[0.98]"
          style={{ background: "#fff", border: `1px solid ${T.border}`, color: T.textSec }}
        >
          Batal
        </button>
        <button
          type="button"
          onClick={handleApply}
          disabled={!natural || cropping}
          className="flex-1 py-3.5 rounded-2xl text-sm font-semibold text-white transition-all active:scale-[0.98]"
          style={{ background: "linear-gradient(135deg, #2F8BF8, #1F74E0)", opacity: (!natural || cropping) ? 0.7 : 1 }}
        >
          {cropping ? "Memotong..." : "Terapkan"}
        </button>
      </div>
    </BottomSheet>
  );
}
