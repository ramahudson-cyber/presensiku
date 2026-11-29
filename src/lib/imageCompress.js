/**
 * Kompres gambar di sisi klien sebelum diunggah ke Supabase Storage.
 *
 * Alasan: setiap file yang disimpan di Supabase ikut dihitung pada kuota
 * storage, dan setiap kali ditampilkan ia diunduh ulang (egress). Foto asli
 * dari kamera HP bisa 1–2 MB padahal yang ditampilkan di aplikasi kecil.
 *
 * Satu-satunya pengecualian: `maxBytes` diberikan dan file tetap lebih besar
 * setelah dikompres (mis. HEIC iPhone yang tidak terbaca browser). Dalam
 * kasus itu fungsi MELEMPAR error — lebih baik pengguna memilih foto lain
 * daripada file 5 MB masuk storage dan memakan kuota selamanya.
 *
 * @param {File} file
 * @param {{ maxSize?: number, quality?: number, maxBytes?: number }} [opts]
 *   maxSize: sisi terpanjang dalam piksel (default 1024)
 *   quality: kualitas JPEG 0–1 (default 0.75)
 *   maxBytes: batas keras ukuran hasil (opsional)
 * @returns {Promise<File>}
 */
export async function compressImage(file, { maxSize = 1024, quality = 0.75, maxBytes = 0 } = {}) {
  if (!file || !file.type?.startsWith("image/")) return file;

  const guard = (out) => {
    if (maxBytes > 0 && out.size > maxBytes) {
      throw new Error(
        `Foto terlalu besar (${Math.round(out.size / 1024)} KB). Pilih foto lain atau perkecil resolusinya.`
      );
    }
    return out;
  };

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return guard(file);

    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return guard(new File([blob], name, { type: "image/jpeg" }));
  } catch (e) {
    // Batas ukuran tetap ditegakkan walau kompresi gagal (mis. HEIC).
    if (e instanceof Error && e.message.startsWith("Foto terlalu besar")) throw e;
    return guard(file);
  }
}