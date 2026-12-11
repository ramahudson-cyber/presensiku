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
  await loadFaceModels();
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
  await loadFaceModels();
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

// ── Liveness pasif: gerakan alami wajah ──
// Foto diam (dicetak atau di layar HP lain) tidak bergerak. Wajah asli,
// sekalipun ditahan diam, selalu bergeser sedikit karena napas dan goyangan
// tubuh. Jadi: amati landmark wajah selama ±1,5 detik; kalau titik tengah
// wajah bergerak melebihi ambang, anggap orang nyata.
// Alasan mengganti deteksi kedipan (2026-12-11): kedipan butuh sampling
// ~10 frame/detik, tapi face-api.js di HP murah hanya ~2–3 frame/detik,
// sehingga kedipan (100–300 ms) sering lolos di antara dua frame dan
// pengguna menunggu sampai timeout 12 detik lalu terlambat absen.
// shortcut: foto yang sengaja digoyang-goyangkan di depan kamera bisa lolos
// (gerak kaku); upgrade ke model liveness ML bila perlu perlindungan lebih.
// Yang dicegah di sini adalah foto diam — serangan paling umum untuk titip
// absen. Pencocokan descriptor + GPS + HP terdaftar tetap menjadi lapisan identitas.
const LIVENESS_DURATION_MS = 1500;  // lama pengamatan
const LIVENESS_SAMPLE_GAP_MS = 100; // jeda antar sampel (deteksi sendiri sudah makan waktu)
const LIVENESS_MIN_SAMPLES = 3;     // sampel valid minimal agar dinilai
const MOVE_THRESHOLD = 0.02;        // perpindahan titik tengah / jarak antar mata

/** Satu sampel: titik tengah 68 landmark + jarak antar mata (skala). */
function sampleFace(landmarks) {
  const pos = landmarks.positions;
  if (!pos || pos.length === 0) return null;
  let cx = 0;
  let cy = 0;
  for (const p of pos) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pos.length;
  cy /= pos.length;
  const eyeDist = eyeDistance(landmarks);
  if (!Number.isFinite(eyeDist) || eyeDist <= 0) return null;
  return { cx, cy, eyeDist };
}

/** Jarak antara titik tengah mata kiri dan kanan. */
function eyeDistance(landmarks) {
  const center = (pts) => {
    let x = 0;
    let y = 0;
    for (const p of pts) {
      x += p.x;
      y += p.y;
    }
    return { x: x / pts.length, y: y / pts.length };
  };
  const l = center(landmarks.getLeftEye());
  const r = center(landmarks.getRightEye());
  return Math.hypot(l.x - r.x, l.y - r.y);
}

/**
 * Nilai sampel liveness (fungsi murni, bisa diuji tanpa kamera).
 * moveNorm = rentang gerak titik tengah dibagi jarak antar mata.
 *
 * @returns {{ok: boolean, reason: string|null, moveNorm: number}}
 *   reason: "none" (wajah kurang terdeteksi) | "static" (wajah diam) | null
 */
export function analyzeLivenessSamples(samples) {
  const valid = (samples || []).filter(
    (s) =>
      s &&
      Number.isFinite(s.cx) &&
      Number.isFinite(s.cy) &&
      Number.isFinite(s.eyeDist) &&
      s.eyeDist > 0
  );
  if (valid.length < LIVENESS_MIN_SAMPLES) return { ok: false, reason: "none", moveNorm: 0 };
  const scale = valid[0].eyeDist;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of valid) {
    if (s.cx < minX) minX = s.cx;
    if (s.cx > maxX) maxX = s.cx;
    if (s.cy < minY) minY = s.cy;
    if (s.cy > maxY) maxY = s.cy;
  }
  const moveNorm = Math.max(maxX - minX, maxY - minY) / scale;
  if (moveNorm > MOVE_THRESHOLD) return { ok: true, reason: null, moveNorm };
  return { ok: false, reason: "static", moveNorm };
}

/**
 * Amati wajah sebentar lalu nilai apakah ada gerakan alami.
 *
 * @returns {Promise<{ok: boolean, reason: string|null, moveNorm: number}>}
 *   reason: "none" | "static" | "error"
 */
export async function checkPassiveLiveness(videoEl, { durationMs = LIVENESS_DURATION_MS } = {}) {
  if (!videoEl || videoEl.readyState < 2) return { ok: false, reason: "none", moveNorm: 0 };
  await loadFaceModels();
  const api = await getFaceApi();
  const started = Date.now();
  const samples = [];

  while (Date.now() - started < durationMs) {
    let result;
    try {
      result = await api
        .detectSingleFace(videoEl, DETECTOR_OPTS(api))
        .withFaceLandmarks();
    } catch {
      return { ok: false, reason: "error", moveNorm: 0 };
    }
    if (result) {
      const s = sampleFace(result.landmarks);
      if (s) samples.push(s);
    }
    if (Date.now() - started < durationMs) {
      await new Promise((r) => setTimeout(r, LIVENESS_SAMPLE_GAP_MS));
    }
  }

  return analyzeLivenessSamples(samples);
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
