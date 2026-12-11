// Uji liveness pasif — node:test bawaan Node, tanpa dependency baru.
// Menguji fungsi murni analyzeLivenessSamples (src/lib/faceRecognition.js):
// wajah diam harus ditolak ("static"), wajah yang bergeser harus lolos.
// checkPassiveLiveness TIDAK dicakup: ia memanggil face-api.js + kamera.
// Jalankan: npm test

import test from "node:test";
import assert from "node:assert/strict";

import { analyzeLivenessSamples } from "../faceRecognition.js";

// Sampel: { cx, cy, eyeDist } — titik tengah landmark + jarak antar mata.
const eyeDist = 80;

function staticSamples(n = 5) {
  // Wajah diam: titik tengah hanya bergetar ±0,3 px (noise deteksi).
  return Array.from({ length: n }, (_, i) => ({
    cx: 320 + (i % 2 === 0 ? 0.3 : -0.3),
    cy: 240 + (i % 2 === 0 ? -0.2 : 0.2),
    eyeDist,
  }));
}

function movingSamples(driftPx = 4, n = 5) {
  // Wajah bergeser pelan ke kanan sejauh driftPx selama pengamatan.
  return Array.from({ length: n }, (_, i) => ({
    cx: 320 + (driftPx * i) / (n - 1),
    cy: 240,
    eyeDist,
  }));
}

test("wajah diam ditolak sebagai foto (static)", () => {
  const res = analyzeLivenessSamples(staticSamples());
  assert.equal(res.ok, false);
  assert.equal(res.reason, "static");
  assert.ok(res.moveNorm < 0.02, `moveNorm ${res.moveNorm} harus di bawah ambang`);
});

test("wajah yang bergeser lolos", () => {
  const res = analyzeLivenessSamples(movingSamples(4));
  assert.equal(res.ok, true);
  assert.equal(res.reason, null);
  assert.ok(res.moveNorm > 0.02, `moveNorm ${res.moveNorm} harus di atas ambang`);
});

test("gerakan vertikal juga dihitung", () => {
  const samples = Array.from({ length: 5 }, (_, i) => ({
    cx: 320,
    cy: 240 + (4 * i) / 4,
    eyeDist,
  }));
  assert.equal(analyzeLivenessSamples(samples).ok, true);
});

test("gerakan di bawah ambang tetap ditolak", () => {
  // Geser 1,5 px pada eyeDist 80 → moveNorm 0,01875 < 0,02.
  const res = analyzeLivenessSamples(movingSamples(1.5));
  assert.equal(res.ok, false);
  assert.equal(res.reason, "static");
});

test("sampel terlalu sedikit → none", () => {
  assert.deepEqual(analyzeLivenessSamples(movingSamples(4, 2)), {
    ok: false,
    reason: "none",
    moveNorm: 0,
  });
  assert.equal(analyzeLivenessSamples([]).reason, "none");
  assert.equal(analyzeLivenessSamples(null).reason, "none");
});

test("sampel tidak valid diabaikan", () => {
  const samples = [
    { cx: 320, cy: 240, eyeDist: 0 }, // eyeDist tidak valid
    ...movingSamples(4, 4),
  ];
  assert.equal(analyzeLivenessSamples(samples).ok, true);
});
