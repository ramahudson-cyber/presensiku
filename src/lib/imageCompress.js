/**
 * Kompres gambar di sisi klien sebelum diunggah ke Supabase Storage.
 *
 * Alasan: setiap file yang disimpan di Supabase ikut dihitung pada kuota
 * storage, dan setiap kali ditampilkan ia diunduh ulang (egress). Foto asli
 * dari kamera HP bisa 1–2 MB padahal yang ditampilkan di aplikasi kecil.
 *
 * Dukungan HEIC (foto iPhone): semua jalur di bawah menghasilkan JPEG.
 * Ini bukan sekadar kenyamanan — HEIC asli ±2,8 MB per pegawai, sedangkan
 * JPEG 256px ±20 KB. Untuk 1000 pegawai bedanya 2,73 GB vs 19 MB, jadi
 * konversi inilah yang membuat kuota 1 GB tetap bertahan bertahun-tahun.
 *
 * @param {File} file
 * @param {{ maxSize?: number, quality?: number, maxBytes?: number }} [opts]
 *   maxSize: sisi terpanjang dalam piksel (default 1024)
 *   quality: kualitas JPEG 0–1 (default 0.75)
 *   maxBytes: batas keras ukuran hasil (opsional)
 * @returns {Promise<File>} selalu JPEG bila berhasil dikonversi
 */

/** Apakah file ini HEIC/HEIF (foto iPhone)? */
export function isHeic(file) {
  const t = (file?.type || "").toLowerCase();
  if (t.includes("heic") || t.includes("heif")) return true;
  // Sebagian perangkat melaporkan type kosong; cek dari nama file.
  return /\.(heic|heif)$/i.test(file?.name || "");
}

/** Gambar sumber → Blob JPEG berukuran maxSize. */
async function drawToJpeg(source, maxSize, quality) {
  const w0 = source.width || source.naturalWidth;
  const h0 = source.height || source.naturalHeight;
  if (!w0 || !h0) return null;
  const scale = Math.min(1, maxSize / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(source, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Decode file apa pun jadi JPEG, dua lapis sesuai kemampuan perangkat:
 *   1. Dekoder bawaan (createImageBitmap, lalu <img>+canvas). iOS Safari
 *      sudah bisa HEIC di sini → iPhone tidak mengunduh apa pun tambahan.
 *   2. heic2any (lazy ±2,6 MB) — hanya diunduh bila lapis 1 gagal DAN file
 *      HEIC. Chrome/Android tidak punya dekoder HEIC; ini yang menutupnya.
 * Library ini bagian dari bundel aplikasi, BUKAN kuota Supabase.
 */
async function decodeToJpeg(file, maxSize, quality) {
  try {
    const bitmap = await createImageBitmap(file);
    const blob = await drawToJpeg(bitmap, maxSize, quality);
    if (bitmap.close) bitmap.close();
    if (blob) return blob;
  } catch { /* coba lapis berikutnya */ }

  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("decode gagal"));
        el.src = url;
      });
      const blob = await drawToJpeg(img, maxSize, quality);
      if (blob) return blob;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch { /* coba lapis berikutnya */ }

  if (isHeic(file)) {
    const heic2any = (await import("heic2any")).default;
    const converted = await heic2any({ blob: file, toType: "image/jpeg", quality });
    const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
    const bitmap = await createImageBitmap(jpegBlob);
    const blob = await drawToJpeg(bitmap, maxSize, quality);
    if (bitmap.close) bitmap.close();
    if (blob) return blob;
  }

  return null;
}

export async function compressImage(file, { maxSize = 1024, quality = 0.75, maxBytes = 0 } = {}) {
  if (!file) return file;
  const heic = isHeic(file);
  // Beberapa pemilih HEIC melaporkan application/octet-stream; deteksi
  // ekstensi juga agar file itu tetap masuk konversi JPEG, bukan upload mentah.
  if (!file.type?.startsWith("image/") && !heic) return file;

  const guard = (out) => {
    if (maxBytes > 0 && out.size > maxBytes) {
      throw new Error(
        `Foto terlalu besar (${Math.round(out.size / 1024)} KB). Pilih foto lain atau perkecil resolusinya.`
      );
    }
    return out;
  };

  try {
    const blob = await decodeToJpeg(file, maxSize, quality);
    if (!blob) return guard(file);

    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return guard(new File([blob], name, { type: "image/jpeg" }));
  } catch (e) {
    // Jangan pernah upload HEIC mentah: bucket sengaja hanya menerima JPEG/PNG/WebP.
    if (heic) {
      throw new Error("Foto HEIC tidak dapat dikonversi di perangkat ini. Coba simpan sebagai JPEG lalu pilih ulang.");
    }
    if (e instanceof Error && e.message.startsWith("Foto terlalu besar")) throw e;
    return guard(file);
  }
}
