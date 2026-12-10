// Unit test logika murni absen luar (src/lib/fieldAttendance.js).
// Jalankan: npm test   (atau: node --test src/lib/__tests__/)

import test from "node:test";
import assert from "node:assert/strict";

import {
  fieldReviewLabel,
  isFieldRecord,
  validateFieldReason,
  validateFieldCoords,
  fieldMapsUrl,
} from "../fieldAttendance.js";

test("label status review: tiga status dikenal, selain itu null", () => {
  assert.equal(fieldReviewLabel("pending"), "Menunggu");
  assert.equal(fieldReviewLabel("approved"), "Disetujui");
  assert.equal(fieldReviewLabel("rejected"), "Ditolak");
  assert.equal(fieldReviewLabel("unknown"), null);
  assert.equal(fieldReviewLabel(undefined), null);
});

test("isFieldRecord: hanya true bila is_field_attendance === true", () => {
  assert.equal(isFieldRecord({ is_field_attendance: true }), true);
  assert.equal(isFieldRecord({ is_field_attendance: false }), false);
  assert.equal(isFieldRecord({}), false);
  assert.equal(isFieldRecord(null), false);
  assert.equal(isFieldRecord({ is_field_attendance: 1 }), false);
});

test("alasan absen luar: wajib diisi, spasi saja tidak cukup, maks 500 karakter", () => {
  assert.equal(validateFieldReason(""), "Keperluan / tujuan wajib diisi");
  assert.equal(validateFieldReason("   "), "Keperluan / tujuan wajib diisi");
  assert.equal(validateFieldReason(null), "Keperluan / tujuan wajib diisi");
  assert.equal(validateFieldReason("Kunjungan posyandu"), null);
  assert.equal(validateFieldReason("x".repeat(500)), null);
  assert.equal(validateFieldReason("x".repeat(501)), "Keperluan maksimal 500 karakter");
});

test("koordinat GPS: wajib ada & dalam rentang lintang/bujur yang sah", () => {
  assert.equal(validateFieldCoords(null), "Lokasi GPS belum terbaca");
  assert.equal(validateFieldCoords({ latitude: -8.57, longitude: 116.08, accuracy: 12 }), null);
  assert.equal(validateFieldCoords({ latitude: -8.57, longitude: 116.08 }), null);
  assert.equal(validateFieldCoords({ latitude: 91, longitude: 116.08 }), "Lintang GPS tidak valid");
  assert.equal(validateFieldCoords({ latitude: -8.57, longitude: 181 }), "Bujur GPS tidak valid");
  assert.equal(validateFieldCoords({ latitude: NaN, longitude: 116.08 }), "Lintang GPS tidak valid");
  assert.equal(validateFieldCoords({ latitude: -8.57, longitude: 116.08, accuracy: -1 }), "Akurasi GPS tidak valid");
});

test("tautan peta: null bila koordinat tidak sah", () => {
  assert.equal(fieldMapsUrl(-8.5697, 116.0821), "https://www.google.com/maps?q=-8.5697,116.0821");
  assert.equal(fieldMapsUrl(null, 116.0821), null);
  assert.equal(fieldMapsUrl(-8.5697, NaN), null);
});
