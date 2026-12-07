/**
 * Pengenalan wajah on-device (face-api.js + model di /models).
 *
 * Pencocokan dijalankan di HP, bukan di server, agar absen tetap bisa
 * dilakukan tanpa sinyal — sama seperti fitur absen offline. Konsekuensinya
 * server hanya bisa mempercayai hasil dari klien; itu batas yang disengaja.
 *
 * Yang disimpan hanya 128 angka descriptor, BUKAN foto. 512 byte per pegawai
 * vs ±40 KB per foto: pada 1000 pegawai, foto selfie setiap absen menghabiskan
 * ±21 GB/tahun sedangkan descriptor < 1 MB selamanya.
 */

const MODEL_URL = "/models";

/** Jarak Euclidean maksimum agar dianggap orang yang sama.
 *  0.5 ketat (sedikit salah-kenal), 0.6 longgar (mudah gagal saat cahaya
 *  redup). 0.5 dipilih karena tujuannya mencegah titip absen. */
export const FACE_THRESHOLD = 0.5;

/** Jarak di bawah ini dianggap sangat yakin (dipakai untuk pesan UI). */
export const FACE_CONFIDENT = 0.4;

const MODEL_VERSION = "face-api.js@0.22.2/face_recognition_model";

let loadPromise = null;
let faceapi = null;

/** Muat library secara lazy.
 *  face-api.js beserta tfjs ±660 KB. Kalau diimpor statis, bobot itu ikut
 *  diunduh SEMUA pegawai meski fitur wajah dimatikan. */
async function getFaceApi() {
  if (!faceapi) {
    faceapi = await import("face-api.js");
  }
  return faceapi;
}

/**
 * Muat 4 model sekali lalu cache. Aman dipanggil bersamaan — panggilan kedua
 * memakai promise yang sama, bukan memuat ulang 6 MB.
 */
export function loadFaceModels() {
  if (!loadPromise) {
    loadPromise = (async () => {
      const api = await getFaceApi();
      await api.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      await api.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
      await api.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      return true;
    })().catch((err) => {
      loadPromise = null; // gagal dimuat → boleh coba lagi
      throw err;
    });
  }
  return loadPromise;
}

const DETECTOR_OPTS = (api) => new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });

/**
 * Deteksi wajah di elemen video lalu hitung descriptor 128 angka.
 *
 * @returns {Promise<{ok: true, descriptor: number[]} | {ok: false, reason: string}>}
 *   reason: "none" | "multiple"  — dipakai UI untuk pesan spesifik.
 */
export async function captureDescriptor(videoEl) {
  if (!videoEl || videoEl.readyState < 2) return { ok: false, reason: "none" };
  const api = await getFaceApi();

  const results = await api
    .detectAllFaces(videoEl, DETECTOR_OPTS(api))
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (results.length === 0) return { ok: false, reason: "none" };
  if (results.length > 1) return { ok: false, reason: "multiple" };

  return { ok: true, descriptor: Array.from(results[0].descriptor) };
}

/**
 * Hitung jumlah wajah saja — untuk indikator live di UI tanpa menghitung
 * descriptor (jauh lebih ringan, aman dipanggil tiap ~400 ms).
 */
export async function countFaces(videoEl) {
  if (!videoEl || videoEl.readyState < 2) return 0;
  const api = await getFaceApi();
  const res = await api.detectAllFaces(videoEl, DETECTOR_OPTS(api));
  return res.length;
}

/** Jarak Euclidean antara dua descriptor 128 angka. */
export function faceDistance(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return Infinity;
  }
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

// ── Liveness: deteksi kedipan ──
// Foto diam (termasuk foto di layar HP lain) tidak bisa berkedip. Syarat
// kedipan memaksa subjek nyata di depan kamera.
const EAR_CLOSED = 0.19;  // di bawah ini mata dianggap tertutup
const EAR_OPEN = 0.24;    // di atas ini mata dianggap terbuka
const BLINK_TIMEOUT_MS = 12000;

/** Eye Aspect Ratio dari 6 titik mata face-landmark-68.
 *  titik: [kiri, atas1, atas2, kanan, bawah2, bawah1] — jarak vertikal
 *  dibagi jarak horizontal; turun drastis saat mata menutup. */
function eyeAspectRatio(pts) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const vertical = dist(pts[1], pts[5]) + dist(pts[2], pts[4]);
  const horizontal = dist(pts[0], pts[3]) * 2;
  return horizontal === 0 ? 1 : vertical / horizontal;
}

/**
 * Tunggu subjek berkedip di depan kamera.
 *
 * @returns {Promise<{ok: true} | {ok: false, reason: string}>}
 *   reason: "timeout" (tidak berkedip) | "none" (wajah hilang) | "error"
 */
export async function waitForBlink(videoEl, { timeoutMs = BLINK_TIMEOUT_MS } = {}) {
  if (!videoEl || videoEl.readyState < 2) return { ok: false, reason: "none" };
  const api = await getFaceApi();
  const started = Date.now();
  let sawOpen = false;

  while (Date.now() - started < timeoutMs) {
    let results;
    try {
      results = await api
        .detectSingleFace(videoEl, DETECTOR_OPTS(api))
        .withFaceLandmarks();
    } catch {
      return { ok: false, reason: "error" };
    }

    if (!results) {
      await new Promise((r) => setTimeout(r, 120));
      continue;
    }

    const pts = results.landmarks.getLeftEye();
    const rightPts = results.landmarks.getRightEye();
    const ear = (eyeAspectRatio(pts) + eyeAspectRatio(rightPts)) / 2;

    // Urutan wajib: terbuka dulu, baru tertutup. Kalau langsung "tertutup"
    // tanpa pernah terlihat terbuka, kemungkinan frame awal blur — bukan
    // kedipan sungguhan.
    if (ear > EAR_OPEN) sawOpen = true;
    else if (sawOpen && ear < EAR_CLOSED) return { ok: true };

    await new Promise((r) => setTimeout(r, 120));
  }

  return { ok: false, reason: "timeout" };
}

/**
 * Rata-rata beberapa descriptor sampel → satu descriptor final.
 * Tujuannya tahan perbedaan cahaya/ekspresi antar pengambilan.
 */
export function averageDescriptors(list) {
  const valid = (list || []).filter((d) => Array.isArray(d) && d.length === 128);
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];
  const out = new Array(128).fill(0);
  for (const d of valid) for (let i = 0; i < 128; i += 1) out[i] += d[i];
  for (let i = 0; i < 128; i += 1) out[i] /= valid.length;
  return out;
}

/** Hasil pencocokan siap-pakai untuk UI. */
export function evaluateMatch(input, stored) {
  const distance = faceDistance(input, stored);
  if (!Number.isFinite(distance)) {
    return { match: false, distance: null, reason: "Stored descriptor tidak valid" };
  }
  const match = distance <= FACE_THRESHOLD;
  return {
    match,
    distance: Number(distance.toFixed(4)),
    reason: match
      ? null
      : `Wajah tidak cocok (jarak ${distance.toFixed(2)}). Pastikan pencahayaan cukup dan wajah tidak tertutup.`,
  };
}

export { MODEL_VERSION };
