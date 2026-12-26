// Keputusan guard lokasi palsu di layar awal — fungsi murni agar bisa diuji
// tanpa HP. Dipakai useMockLocationGuard (App-level, sebelum login).
//
// Aturan pemilik aplikasi: app mock yang SEKADAR terpilih di Opsi Pengembang
// tidak boleh memblokir pegawai. Yang memblokir hanya lokasi palsu yang
// benar-benar dipancarkan (fixMocked dari listener Location.isMock()).

/**
 * @param {{fixMocked?: boolean, mockAppRegistered?: boolean,
 *          listenerActive?: boolean, locationPermissionGranted?: boolean}} flag
 *   hasil native readMockFlag. null bila pemanggilan gagal/timeout.
 * @returns {{isMock: boolean, checkFailed: boolean, reason: string}}
 */
export function decideMockGuard(flag) {
  if (!flag) return { isMock: false, checkFailed: true, reason: "check_failed" };
  // Bukti langsung: lokasi palsu benar-benar diterima aplikasi.
  if (flag.fixMocked) return { isMock: true, checkFailed: false, reason: "mock_location" };
  // Tidak ada bukti, tapi pemeriksaan fix tidak bisa berjalan (izin lokasi
  // ditolak / semua provider mati). Jangan dilaporkan "bersih" — bukan aman.
  if (!flag.listenerActive) {
    return {
      isMock: false,
      checkFailed: true,
      reason: flag.locationPermissionGranted === false
        ? "permission_missing"
        : "listener_unavailable",
    };
  }
  return { isMock: false, checkFailed: false, reason: "clean" };
}

/**
 * App mock terpilih tapi belum ada fix mock masuk → beri kesempatan fix
 * datang sebelum dinyatakan aman. Tidak perlu menunggu bila izin ditolak
 * (fix tak akan pernah datang).
 */
export function shouldAwaitFix(flag) {
  return !!flag && flag.mockAppRegistered && !flag.fixMocked
    && flag.locationPermissionGranted !== false;
}
