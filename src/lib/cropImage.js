/**
 * Potong foto profil jadi persegi (lingkaran avatar) sesuai posisi
 * yang diatur pengguna di editor — bukan potongan tengah otomatis.
 *
 * Editor menampilkan gambar dengan skala "cover" di dalam frame persegi:
 *   scale = max(frame / imgW, frame / imgH)
 * dan pengguna menggesernya (offset). Persegi yang dipotong di gambar asli:
 *   sx = -offsetX / scale, sy = -offsetY / scale, size = frame / scale.
 * Offset selalu dijepit agar gambar menutupi frame, jadi persegi potong
 * tidak pernah keluar dari gambar (dijepit lagi di sini untuk aman).
 *
 * Sengaja tanpa zoom: zoom membuat foto portrait tampak seperti potongan
 * tipis ("kurus") dan membingungkan — geser posisi saja sudah cukup
 * untuk menaruh wajah di dalam lingkaran.
 */

/** Persegi sumber (piksel gambar asli) dari posisi di editor. */
export function getCropRect({ imgWidth, imgHeight, frameSize, offsetX, offsetY }) {
  const scale = Math.max(frameSize / imgWidth, frameSize / imgHeight);
  const size = frameSize / scale;
  const sx = Math.max(0, Math.min(imgWidth - size, -offsetX / scale));
  const sy = Math.max(0, Math.min(imgHeight - size, -offsetY / scale));
  return { sx, sy, size };
}

/** Gambar + persegi sumber → File JPEG persegi (outputSize × outputSize). */
export async function cropImageToFile(image, { sx, sy, size }, { outputSize = 512, quality = 0.85 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  canvas.getContext("2d").drawImage(image, sx, sy, size, size, 0, 0, outputSize, outputSize);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("Foto tidak dapat dipotong. Coba pilih foto lain.");
  return new File([blob], "avatar.jpg", { type: "image/jpeg" });
}
