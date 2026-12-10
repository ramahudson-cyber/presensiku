import { useEffect, useRef, useState } from "react";
import BottomSheet from "./BottomSheet";
import { getCropRect, cropImageToFile } from "../lib/cropImage";

// Editor posisi foto profil: geser foto di dalam lingkaran avatar,
// lalu potong area lingkaran itu (bukan tengah otomatis).
// Sengaja simpel: tanpa zoom, tanpa pratinjau terpisah, tanpa keterangan
// panjang — lingkaran di frame adalah hasil akhirnya. Geser pakai jari/
// mouse, atau tombol panah di keyboard.
const T = {
  textSec: "#475569",
  border: "rgba(31,41,55,0.08)",
};
const FRAME_MAX = 320;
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
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [cropping, setCropping] = useState(false);
  const [cropError, setCropError] = useState(null);

  // Reset setiap kali editor dibuka / gambar berganti.
  useEffect(() => {
    if (!open) return;
    setNatural(null);
    setOffset({ x: 0, y: 0 });
    setCropping(false);
    setCropError(null);
  }, [open, imageUrl]);

  const frameSize = () => frameRef.current?.clientWidth || FRAME_MAX;
  const scale = natural ? Math.max(frameSize() / natural.w, frameSize() / natural.h) : 1;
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
    const next = { ...offset };
    if (e.key === "ArrowLeft") next.x += NUDGE;
    else if (e.key === "ArrowRight") next.x -= NUDGE;
    else if (e.key === "ArrowUp") next.y += NUDGE;
    else if (e.key === "ArrowDown") next.y -= NUDGE;
    else return;
    e.preventDefault();
    setCropError(null);
    setOffset(clampOffset(next, dispW, dispH, frameSize()));
  };

  const handleApply = async () => {
    if (!natural || !imgRef.current) return;
    setCropping(true);
    setCropError(null);
    try {
      const rect = getCropRect({ imgWidth: natural.w, imgHeight: natural.h, frameSize: frameSize(), offsetX: shown.x, offsetY: shown.y });
      const file = await cropImageToFile(imgRef.current, rect);
      onApply(file);
    } catch (err) {
      setCropError(err?.message || "Foto tidak dapat dipotong. Coba lagi.");
    } finally {
      setCropping(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Atur Foto Profil">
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
          {/* Lingkaran putih = area yang akan jadi foto profil. */}
          <div className="absolute inset-0 rounded-full pointer-events-none"
            style={{ border: "2px solid #fff", boxShadow: "0 0 0 1px rgba(15,23,42,0.15)" }} />
        </div>
      </div>

      {cropError && (
        <p className="text-[11px] mt-3 text-center" style={{ color: "#B91C1C" }}>{cropError}</p>
      )}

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
