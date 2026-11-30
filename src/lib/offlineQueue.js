// Antrean absen masuk saat offline.
//
// Kenapa localStorage, bukan IndexedDB: hanya SATU absen masuk per hari
// (unique user_id+date), ukurannya <1 KB. IndexedDB berlebihan di sini.
//
// Offset server ikut dipersist agar absen offline tetap memakai acuan jam
// server terakhir, bukan jam HP mentah — akurasi lebih baik dan konsisten
// dengan aturan jendela waktu 15 menit.

const QUEUE_KEY = "presensiku_pending_checkin";
const OFFSET_KEY = "presensiku_server_offset";
const OFFSET_AT_KEY = "presensiku_server_offset_at";

/** Simpan absen yang gagal terkirim karena jaringan. */
export function savePendingCheckIn(payload) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/** Ambil antrean, atau null bila tidak ada / rusak. */
export function getPendingCheckIn() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.date) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingCheckIn() {
  try {
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    /* penyimpanan penuh/diblokir — abaikan */
  }
}

/**
 * Simpan selisih jam server vs jam HP, beserta kapan diukur.
 * Dipakai saat offline: jam server ≈ Date.now() + offset.
 */
export function saveServerOffset(offsetMs) {
  try {
    localStorage.setItem(OFFSET_KEY, String(offsetMs));
    localStorage.setItem(OFFSET_AT_KEY, String(Date.now()));
  } catch {
    /* abaikan */
  }
}

/**
 * Ambil offset terakhir. null bila belum pernah disinkronkan — pemanggil
 * wajib MENOLAK absen offline dalam kondisi ini (jangan pakai jam HP mentah).
 */
export function getServerOffset() {
  try {
    const raw = localStorage.getItem(OFFSET_KEY);
    if (raw === null) return null;
    const val = Number(raw);
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

/** Perkiraan jam server saat ini (ms). null bila offset belum ada. */
export function getEstimatedServerNow() {
  const offset = getServerOffset();
  if (offset === null) return null;
  return Date.now() + offset;
}
