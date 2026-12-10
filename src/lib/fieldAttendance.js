// Logika murni absen luar (tanpa Supabase) — bisa di-unit-test.
// Aturan review ada di RPC review_field_attendance (tolak => alpha);
// modul ini hanya berisi validasi & label yang dipakai UI.

export const FIELD_REVIEW_LABELS = {
  pending: "Menunggu",
  approved: "Disetujui",
  rejected: "Ditolak",
};

/** Label status review absen luar; null bila status tidak dikenal. */
export function fieldReviewLabel(status) {
  return FIELD_REVIEW_LABELS[status] || null;
}

/** True bila baris attendance adalah absen luar. */
export function isFieldRecord(row) {
  return row?.is_field_attendance === true;
}

/** Alasan wajib diisi (keperluan/tujuan absen luar). Null = valid. */
export function validateFieldReason(reason) {
  const r = (reason || "").trim();
  if (!r) return "Keperluan / tujuan wajib diisi";
  if (r.length > 500) return "Keperluan maksimal 500 karakter";
  return null;
}

/** Koordinat GPS harus ada & dalam rentang yang sah. Null = valid. */
export function validateFieldCoords(coords) {
  if (!coords) return "Lokasi GPS belum terbaca";
  const { latitude, longitude, accuracy } = coords;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return "Lintang GPS tidak valid";
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return "Bujur GPS tidak valid";
  if (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0)) return "Akurasi GPS tidak valid";
  return null;
}

/** Tautan Google Maps untuk titik GPS; null bila koordinat tidak sah. */
export function fieldMapsUrl(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return `https://www.google.com/maps?q=${latitude},${longitude}`;
}
