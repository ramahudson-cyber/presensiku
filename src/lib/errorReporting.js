// Pelaporan error produksi (Sentry) — disiapkan TANPA mengaktifkan.
//
// AKTIFKAN SETELAH:
//   1. npm install @sentry/react
//   2. Isi VITE_SENTRY_DSN di .env dan di Vercel (lihat docs/sentry-setup.md
//      di ~/workspace/e-hadir/ — JANGAN commit DSN asli ke repo)
//   3. Hubungkan ke ErrorBoundary dan catch clock-in/out (lihat
//      docs/sentry-setup.md untuk potongan diff-nya)
//
// Sampai langkah itu selesai, file ini AMAN diimpor maupun tidak diimpor:
// initErrorReporting() tidak melakukan apa-apa bila DSN kosong, dan
// reportError() fallback ke console.error bila Sentry belum ter-install.
// File ini SENGAJA belum diimpor file mana pun supaya build saat ini
// tidak berubah.

let sentryClient = null;
let initAttempted = false;

/**
 * Aktifkan Sentry bila VITE_SENTRY_DSN terisi. Idempotent dan tidak pernah
 * throw — gagal init hanya berarti error tetap masuk console.error.
 * @returns {Promise<boolean>} true bila Sentry aktif.
 */
export async function initErrorReporting() {
  if (initAttempted) return sentryClient !== null;
  initAttempted = true;

  const dsn = import.meta.env?.VITE_SENTRY_DSN;
  if (!dsn) return false; // belum dikonfigurasi — diam, jangan spam console

  try {
    // Dynamic import + @vite-ignore: build tetap jalan sebelum
    // @sentry/react ter-install (import statis akan merusak build).
    const Sentry = await import(/* @vite-ignore */ "@sentry/react");
    Sentry.init({ dsn });
    sentryClient = Sentry;
    return true;
  } catch (err) {
    console.error("Gagal mengaktifkan Sentry, lanjut tanpa monitoring:", err);
    return false;
  }
}

/**
 * Laporkan satu error. Dipakai ErrorBoundary (componentDidCatch) dan
 * catch clock-in/out. Aman dipanggil sebelum init / tanpa Sentry.
 */
export function reportError(error, context) {
  try {
    if (sentryClient) {
      sentryClient.captureException(error, context ? { extra: context } : undefined);
    } else {
      console.error("Error (Sentry belum aktif):", error, context || "");
    }
  } catch {
    // Pelaporan error tidak boleh menimbulkan error baru.
  }
}
