// Uji matematika crop foto profil — node:test bawaan Node, tanpa dependency baru.
// Yang diuji: persegi sumber hasil posisi & zoom pengguna harus tepat, karena
// salah hitung di sini berarti wajah terpotong. Canvas (cropImageToFile)
// TIDAK dicakup: butuh DOM/browser live.
// Jalankan: npm test   (atau: node --test src/lib/__tests__/)

import test from "node:test";
import assert from "node:assert/strict";
import { getCropRect, adjustOffsetForZoom } from "../cropImage.js";

const approx = (a, b) => Math.abs(a - b) < 1e-6;

test("gambar persegi, zoom 1, tanpa geser → seluruh gambar", () => {
  const r = getCropRect({ imgWidth: 800, imgHeight: 800, frameSize: 300, zoom: 1, offsetX: 0, offsetY: 0 });
  assert.ok(approx(r.sx, 0) && approx(r.sy, 0) && approx(r.size, 800));
});

test("gambar lebar 900×600, zoom 1, tengah → potong tengah 600×600", () => {
  // base = max(300/900, 300/600) = 0.5; tampil 450×300; offset tengah x = -75
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, zoom: 1, offsetX: -75, offsetY: 0 });
  assert.ok(approx(r.sx, 150) && approx(r.sy, 0) && approx(r.size, 600));
});

test("gambar lebar, geser mentok kiri → wajah di kiri masuk lingkaran", () => {
  // offset x = 0 (mentok kiri): potong mulai x = 0
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, zoom: 1, offsetX: 0, offsetY: 0 });
  assert.ok(approx(r.sx, 0) && approx(r.size, 600));
});

test("zoom 2 → ukuran potong mengecil setengah, posisi mengikuti offset", () => {
  // scale = 0.5 * 2 = 1; tampil 900×600; offset tengah x = -300
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, zoom: 2, offsetX: -300, offsetY: -150 });
  assert.ok(approx(r.sx, 300) && approx(r.sy, 150) && approx(r.size, 300));
});

test("offset di luar gambar dijepit ke dalam", () => {
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, zoom: 1, offsetX: 500, offsetY: -500 });
  assert.ok(approx(r.sx, 0) && approx(r.sy, 0) && approx(r.size, 600));
});

test("zoom menjaga titik tengah frame tetap di tempat", () => {
  // frame 300, skala lama 0.5 → baru 1.0; titik tengah (150,150) harus tetap.
  // Titik tengah lama di gambar: x=(150+75)/0.5=450, y=150/0.5=300.
  // Offset baru: x=150-450*1=-300, y=150-300*1=-150.
  const o = adjustOffsetForZoom({ frameSize: 300, oldScale: 0.5, newScale: 1, offsetX: -75, offsetY: 0 });
  assert.ok(approx(o.offsetX, -300) && approx(o.offsetY, -150));
});
