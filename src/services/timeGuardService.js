// Sinyal waktu perangkat untuk deteksi manipulasi jam (anti-fraud absensi).
//
// Tiga lapis, dari yang paling kuat:
//   1. KERNEL (APK Android) — wallMs vs trustedWallMs dari TimeGuardPlugin.
//      trustedWallMs berasal dari jam jaringan yang tidak bisa diubah pengguna.
//   2. SESI (semua platform) — performance.now() monotonic; mendeteksi jam
//      yang diubah di tengah sesi meski tanpa plugin.
//   3. SERVER — otoritas akhir. Klien hanya melaporkan; server menolak.
//
// PENTING (anti-fail-open, sama seperti mockLocationService): bila APK native
// TAPI plugin tidak tersedia/error, hasilnya BUKAN "aman" melainkan
// supported:false + needsUpdate:true. Client wajib mengirim sinyal ini ke
// server; server yang memutuskan (lihat assert_time_integrity).

let cachedPlugin = null;

// Plugin native bisa menggantung tanpa merespons; batasi agar alur absen
// tidak menunggu selamanya.
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout ${label} setelah ${ms}ms`)), ms)),
]);

// Pasangan acuan untuk deteksi drift sesi. Diisi setiap kali jam server
// berhasil disinkronkan (get_server_time).
let sessionAnchor = null; // { serverMs, wallMs, perfMs }

const getPlugin = async () => {
  if (cachedPlugin) return cachedPlugin;
  const { registerPlugin } = await import("@capacitor/core");
  cachedPlugin = registerPlugin("TimeGuardPlugin");
  return cachedPlugin;
};

// JANGAN await getPlugin() lalu pakai hasilnya langsung: Proxy Capacitor
// punya properti .then, jadi promise menganggapnya thenable dan memanggil
// ".then()" milik plugin (error "not implemented"). Bungkus dulu.
const withPlugin = async (fn) => {
  const plugin = await getPlugin();
  return fn(plugin);
};

/**
 * Simpan acuan waktu setiap kali jam server didapat.
 * @param {number} serverMs - waktu server (ms epoch)
 */
export function setTimeAnchor(serverMs) {
  if (!Number.isFinite(serverMs)) return;
  sessionAnchor = {
    serverMs,
    wallMs: Date.now(),
    perfMs: typeof performance !== "undefined" ? performance.now() : null,
  };
}

/**
 * Deteksi jam diubah selama sesi. performance.now() monotonic, jadi:
 *   jam_wajar = serverMs + (perf_now - perf_anchor)
 * Bila Date.now() menyimpang jauh dari nilai wajar, jam berubah.
 *
 * @param {number} maxSkewMs - ambang penyimpangan yang ditoleransi
 */
export function checkSessionDrift(maxSkewMs = 5 * 60 * 1000) {
  if (!sessionAnchor || sessionAnchor.perfMs === null) {
    return { available: false, driftMs: null, suspicious: false };
  }
  const nowPerf = performance.now();
  const expected = sessionAnchor.serverMs + (nowPerf - sessionAnchor.perfMs);
  const driftMs = Date.now() - expected;
  return {
    available: true,
    driftMs,
    expectedWallMs: expected,
    suspicious: Math.abs(driftMs) > maxSkewMs,
  };
}

/**
 * Baca sinyal waktu perangkat.
 * @returns {{ supported: boolean, runtime: string, platform: string,
 *             needsUpdate?: boolean, wallMs: number|null,
 *             trustedWallMs: number|null, skewMs: number|null,
 *             autoTimeOn: boolean|null, elapsedMs?: number|null,
 *             sessionDriftMs: number|null, signal: object }}
 */
export async function readTimeSignals() {
  const { isNativePlatform, getIntegrityPlatform } = await import("../lib/devicePlatform");
  const native = isNativePlatform();
  // Platform OS nyata utk server ('android'), bukan 'native' — sinyal ini
  // disebar ke location_in dan dibaca parse_client_integrity.
  const platform = getIntegrityPlatform();
  const drift = checkSessionDrift();

  if (!native) {
    // Web/PWA: tidak ada akses jam kernel. Hanya drift sesi yang tersedia.
    return {
      supported: false,
      runtime: "web",
      platform,
      wallMs: Date.now(),
      trustedWallMs: null,
      skewMs: null,
      autoTimeOn: null,
      sessionDriftMs: drift.driftMs,
      signal: {
        runtime: "web",
        platform,
        session_drift_ms: drift.driftMs,
      },
    };
  }

  try {
    const res = await withTimeout(
      withPlugin((plugin) => plugin.read()),
      8000,
      "time guard"
    );
    const wallMs = Number(res.wallMs) || null;
    const trustedWallMs = res.trustedWallMs == null ? null : Number(res.trustedWallMs);
    // Skew = selisih jam dinding perangkat dengan jam jaringan.
    const skewMs = wallMs !== null && trustedWallMs !== null
      ? wallMs - trustedWallMs
      : null;
    const autoTimeOn = res.autoTimeOn == null ? null : Number(res.autoTimeOn) === 1;

    return {
      supported: true,
      runtime: "native",
      platform,
      needsUpdate: false,
      wallMs,
      trustedWallMs,
      skewMs,
      autoTimeOn,
      elapsedMs: res.elapsedMs == null ? null : Number(res.elapsedMs),
      uptimeMs: res.uptimeMs == null ? null : Number(res.uptimeMs),
      timeZone: res.timeZone || null,
      sdkInt: res.sdkInt == null ? null : Number(res.sdkInt),
      sessionDriftMs: drift.driftMs,
      signal: {
        runtime: "native",
        platform,
        wall_ms: wallMs,
        trusted_wall_ms: trustedWallMs,
        elapsed_ms: res.elapsedMs == null ? null : Number(res.elapsedMs),
        skew_ms: skewMs,
        auto_time_on: autoTimeOn,
        session_drift_ms: drift.driftMs,
        time_zone: res.timeZone || null,
        sdk_int: res.sdkInt == null ? null : Number(res.sdkInt),
      },
    };
  } catch (err) {
    console.warn("⚠️ TimeGuardPlugin gagal:", err?.message);
    // Timeout/error sesaat BUKAN bukti APK lama: jangan suruh pengguna update
    // hanya karena plugin lambat menjawab. Hanya plugin yang benar-benar tidak
    // ada ("not implemented") yang dianggap butuh update.
    const missing = /not implemented/i.test(err?.message || "");
    return {
      supported: false,
      runtime: "native",
      platform,
      needsUpdate: missing,
      checkFailed: !missing,
      wallMs: Date.now(),
      trustedWallMs: null,
      skewMs: null,
      autoTimeOn: null,
      sessionDriftMs: drift.driftMs,
      signal: {
        runtime: "native",
        platform,
        plugin_missing: missing,
        check_failed: !missing,
        session_drift_ms: drift.driftMs,
      },
    };
  }
}

export function timeTamperMessage(signals) {
  if (signals?.needsUpdate) {
    return "Aplikasi perlu diperbarui untuk memverifikasi waktu absensi. Perbarui e-Hadir lalu coba lagi.";
  }
  if (signals?.checkFailed) {
    return "Pemeriksaan waktu perangkat tidak selesai. Pastikan sinyal stabil lalu coba lagi.";
  }
  if (signals?.autoTimeOn === false) {
    return "Aktifkan 'Tanggal & waktu otomatis' di pengaturan HP, lalu coba absen lagi.";
  }
  return "Waktu perangkat tidak wajar. Sinkronkan tanggal & jam HP Anda (aktifkan otomatis), lalu coba lagi.";
}
