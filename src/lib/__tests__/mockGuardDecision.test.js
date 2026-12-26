// Uji keputusan guard lokasi palsu untuk semua versi Android yang didukung
// (minSdk 24 / Android 7.0 s.d. API 36). Mesin uji tidak punya emulator,
// jadi yang diuji di sini adalah kontrak keputusan JS atas setiap bentuk
// hasil native — termasuk bentuk khas tiap versi Android.
// Jalankan: npm test

import test from "node:test";
import assert from "node:assert/strict";

import { decideMockGuard, shouldAwaitFix } from "../mockGuardDecision.js";

// Bentuk hasil readMockFlag seperti yang dikirim plugin native.
const flag = (over = {}) => ({
  mockAppRegistered: false,
  mockLocationApp: null,
  mockOpMode: null,
  fixMocked: false,
  listenerActive: true,
  locationPermissionGranted: true,
  androidSdk: 30,
  ...over,
});

test("lokasi palsu benar-benar diterima → diblokir di semua versi Android", () => {
  for (const sdk of [24, 26, 28, 29, 30, 31, 33, 34, 36]) {
    const d = decideMockGuard(flag({ fixMocked: true, androidSdk: sdk }));
    assert.equal(d.isMock, true, `API ${sdk} harus diblokir`);
    assert.equal(d.reason, "mock_location");
    assert.equal(d.checkFailed, false);
  }
});

test("app mock terpilih TAPI tidak berjalan → tidak diblokir di semua versi", () => {
  // Permintaan pemilik aplikasi: jangan blokir pegawai jujur.
  for (const sdk of [24, 28, 29, 30, 31, 33, 36]) {
    const d = decideMockGuard(flag({
      mockAppRegistered: true,
      mockLocationApp: "ru.gavrikov.mocklocations",
      mockOpMode: sdk >= 29 ? "allowed" : "unknown", // API 24-28: guard -> unknown
      androidSdk: sdk,
    }));
    assert.equal(d.isMock, false, `API ${sdk} tidak boleh diblokir`);
    assert.equal(d.reason, "clean");
  }
});

test("API 24-28: AppOps unknown tidak mematikan deteksi mock aktif", () => {
  // unsafeCheckOpNoThrow belum ada sebelum API 29 → mockOpMode "unknown".
  // Sinyal mockAppRegistered tetap hidup; fixMocked tetap memblokir.
  const d = decideMockGuard(flag({
    androidSdk: 24, mockOpMode: "unknown",
    mockAppRegistered: true, fixMocked: true,
  }));
  assert.equal(d.isMock, true);
});

test("AppOps deny (setting sisa Samsung) tidak menghalangi deteksi fix", () => {
  const d = decideMockGuard(flag({
    androidSdk: 31, mockAppRegistered: false, mockOpMode: "deny", fixMocked: true,
  }));
  assert.equal(d.isMock, true);
});

test("API 31+: lokasi palsu lewat provider fused tetap terdeteksi", () => {
  // Sejak API 31 sebagian HP mengalirkan mock lewat FUSED_PROVIDER.
  // Native mendaftarkan listener fused juga; hasilnya tetap fixMocked=true.
  for (const sdk of [31, 33, 34, 36]) {
    assert.equal(decideMockGuard(flag({ androidSdk: sdk, fixMocked: true })).isMock, true);
  }
});

test("izin lokasi ditolak → BUKAN 'bersih', ditandai perlu diperiksa", () => {
  const d = decideMockGuard(flag({
    locationPermissionGranted: false, listenerActive: false,
  }));
  assert.equal(d.isMock, false);
  assert.equal(d.checkFailed, true);
  assert.equal(d.reason, "permission_missing");
});

test("semua provider gagal terdaftar → bukan 'bersih'", () => {
  const d = decideMockGuard(flag({ listenerActive: false }));
  assert.equal(d.checkFailed, true);
  assert.equal(d.reason, "listener_unavailable");
});

test("plugin gagal/timeout → checkFailed, tidak dianggap aman", () => {
  const d = decideMockGuard(null);
  assert.equal(d.isMock, false);
  assert.equal(d.checkFailed, true);
  assert.equal(d.reason, "check_failed");
});

test("tidak menunggu fix bila izin ditolak (fix tak akan pernah datang)", () => {
  assert.equal(shouldAwaitFix(flag({
    mockAppRegistered: true, locationPermissionGranted: false,
  })), false);
});

test("menunggu fix hanya saat app mock terpilih dan belum ada fix", () => {
  assert.equal(shouldAwaitFix(flag({ mockAppRegistered: true })), true);
  assert.equal(shouldAwaitFix(flag({ mockAppRegistered: true, fixMocked: true })), false);
  assert.equal(shouldAwaitFix(flag({ mockAppRegistered: false })), false);
  assert.equal(shouldAwaitFix(null), false);
});
