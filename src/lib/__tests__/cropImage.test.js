// Uji matematika crop foto profil — node:test bawaan Node, tanpa dependency baru.
// Yang diuji: persegi sumber hasil posisi pengguna harus tepat, karena
// salah hitung di sini berarti wajah terpotong. Canvas (cropImageToFile)
// TIDAK dicakup: butuh DOM/browser live.
// Jalankan: npm test   (atau: node --test src/lib/__tests__/)

import test from "node:test";
import assert from "node:assert/strict";
import { getCropRect } from "../cropImage.js";

const approx = (a, b) => Math.abs(a - b) < 1e-6;

test("gambar persegi, tanpa geser → seluruh gambar", () => {
  const r = getCropRect({ imgWidth: 800, imgHeight: 800, frameSize: 300, offsetX: 0, offsetY: 0 });
  assert.ok(approx(r.sx, 0) && approx(r.sy, 0) && approx(r.size, 800));
});

test("gambar lebar 900×600, tengah → potong tengah 600×600", () => {
  // base = max(300/900, 300/600) = 0.5; tampil 450×300; offset tengah x = -75
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, offsetX: -75, offsetY: 0 });
  assert.ok(approx(r.sx, 150) && approx(r.sy, 0) && approx(r.size, 600));
});

test("gambar lebar, geser mentok kiri → potong mulai x = 0", () => {
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, offsetX: 0, offsetY: 0 });
  assert.ok(approx(r.sx, 0) && approx(r.size, 600));
});

test("gambar portrait 600×900, tengah → potong tengah 600×600", () => {
  // base = max(300/600, 300/900) = 0.5; tampil 300×450; offset tengah y = -75
  const r = getCropRect({ imgWidth: 600, imgHeight: 900, frameSize: 300, offsetX: 0, offsetY: -75 });
  assert.ok(approx(r.sx, 0) && approx(r.sy, 150) && approx(r.size, 600));
});

test("offset di luar gambar dijepit ke dalam", () => {
  const r = getCropRect({ imgWidth: 900, imgHeight: 600, frameSize: 300, offsetX: 500, offsetY: -500 });
  assert.ok(approx(r.sx, 0) && approx(r.sy, 0) && approx(r.size, 600));
});
