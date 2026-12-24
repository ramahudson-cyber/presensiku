// Deteksi mock/fake location untuk APK native (Android).
// Web/PWA tidak didukung deteksi plugin — validasi lokasi di web murni
// server-side (radius + velocity + sinyal integritas).
//
// PENTING (anti-fail-open): bila APK native TAPI plugin tidak tersedia/error,
// hasilnya BUKAN "aman" melainkan supported:false + needsUpdate:true. Client
// wajib memperlakukan ini sebagai sinyal mencurigakan dan mengirimkannya ke
// server; server yang menjadi otoritas akhir (lihat assert_client_integrity).

let cachedPlugin = null;

// Hasil deteksi terakhir, dibagi antar-halaman (App → Dashboard). Deteksi
// dijalankan sedini mungkin (App mount) karena Samsung mematikan service
// Mock Locations ±5 dtk setelah app-nya di-background.
let lastResult = null;

export function getLastMockResult() {
  return lastResult;
}

// Plugin native bisa menggantung (WebView macet, service tidak merespons) dan
// tidak punya timeout sendiri. Tanpa batas ini, alur absen berhenti di
// "Menyimpan..." selamanya karena saving tidak pernah direset.
// Timer di WebView bisa ditahan saat aplikasi menunggu dialog sistem, jadi
// pembatas juga memeriksa jam dinding: yang lewat batas langsung ditolak
// walaupun timer-nya baru menyala belakangan.
const withTimeout = (promise, ms, label) => {
  const started = Date.now();
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => {
      const waited = Date.now() - started;
      reject(new Error(`Timeout ${label} setelah ${Math.round(waited / 1000)} dtk`));
    }, ms)),
  ]);
};

const getPlugin = async () => {
  if (cachedPlugin) return cachedPlugin;
  const { registerPlugin } = await import("@capacitor/core");
  cachedPlugin = registerPlugin("MockLocationPlugin");
  return cachedPlugin;
};

// Proxy Capacitor punya properti .then: kalau hasil async function dipakai
// langsung, promise memanggil ".then()" milik plugin (error "not implemented").
// Selalu bungkus pemakaiannya.
const withPlugin = async (fn) => {
  const plugin = await getPlugin();
  return fn(plugin);
};

// Ambil versionCode aplikasi (dari updateService — sudah dipakai di seluruh app).
async function getAppVersionCode() {
  try {
    const { getCurrentVersion } = await import("./updateService");
    const v = getCurrentVersion();
    return v?.versionCode ?? null;
  } catch {
    return null;
  }
}

/**
 * @returns {{ supported: boolean, isMock: boolean, needsUpdate?: boolean,
 *             mockAppDetected?: boolean, lastFixMocked?: boolean,
 *             legacyMockSetting?: boolean, emulator?: boolean, rooted?: boolean,
 *             mockApps?: string[], runtime?: string, platform?: string,
 *             appVersionCode?: number, signal?: object }}
 */
export async function detectMockLocation() {
  const result = await detectMockLocationInner();
  lastResult = result;
  // DEBUG sementara: lihat hasil deteksi di logcat Android.
  console.warn("[MOCKDBG] detectMockLocation =>", JSON.stringify({
    isMock: result?.isMock, mockAppDetected: result?.mockAppDetected,
    mockAppPackage: result?.mockAppPackage, lastFixMocked: result?.lastFixMocked,
    emulator: result?.emulator, timedOut: result?.timedOut,
    permissionMissing: result?.permissionMissing, checkFailed: result?.checkFailed,
    runtime: result?.runtime, platform: result?.platform,
  }));
  return result;
}

async function detectMockLocationInner() {
  const { isNativePlatform, getIntegrityPlatform } = await import("../lib/devicePlatform");
  const native = isNativePlatform();
  // Platform OS nyata utk server ('android'), bukan 'native' — server
  // memeriksa COALESCE(platform,'')='android' untuk semua penjagaan mock.
  const platform = getIntegrityPlatform();

  if (!native) {
    // Web/PWA: tidak ada deteksi client-side. Server yang memvalidasi.
    return { supported: false, isMock: false, runtime: "web", platform };
  }

  try {
    const res = await withTimeout(withPlugin((plugin) => plugin.detect()), 8000, "detect mock location");
    if (res?.timedOut) {
      // Binder lokasi HP tidak merespons: tidak ada bukti lokasi palsu, jadi
      // absen tidak diblokir. Tapi bukan "aman" juga: sinyal ditandai supaya
      // server mencatat absen berflag dan admin bisa meninjau.
      return {
        supported: true,
        isMock: !!res?.isMock,
        timedOut: true,
        runtime: "native",
        platform,
        signal: { mock_detected: false, runtime: "native", platform, mock_check_timeout: true },
      };
    }
    // App mock yang terdaftar di sistem = sinyal mock, tidak bergantung pada
    // stream fix (yang bisa mati ±2 dtk setelah app mock di-background).
    if (res?.mockAppDetected || res?.isMock) {
      const mockApps = Array.isArray(res.mockApps) && res.mockApps.length
        ? res.mockApps
        : (res.mockAppPackage ? [res.mockAppPackage] : []);
      return {
        ...res,
        supported: true,
        isMock: true,
        mockAppDetected: !!res.mockAppDetected,
        runtime: "native",
        platform,
        signal: { mock_detected: true, runtime: "native", platform, mock_apps: mockApps.join(", ") || null },
      };
    }
    if (res?.locationPermissionGranted === false) {
      // Tanpa izin lokasi deteksi berbasis fix tidak bisa berjalan; jangan
      // diam-diam dianggap aman.
      return {
        supported: true,
        isMock: false,
        permissionMissing: true,
        runtime: "native",
        platform,
        signal: { mock_detected: false, runtime: "native", platform, permission_missing: true },
        ...res,
      };
    }
    const appVersionCode = await getAppVersionCode();
    const emulator = !!res.emulator;
    const rooted = !!res.rooted;
    const isMock = !!res.isMock || emulator;
    // Package app mock yang terdaftar di sistem (mock_location_app) — dipakai
    // untuk pesan spesifik ("matikan aplikasi X") dan sinyal mock_apps.
    const mockApps = Array.isArray(res.mockApps) && res.mockApps.length
      ? res.mockApps
      : (res.mockAppPackage ? [res.mockAppPackage] : []);
    const signal = {
      mock_detected: isMock,
      mock_apps: mockApps.length ? mockApps.join(", ") : null,
      emulator,
      rooted,
      runtime: "native",
      platform,
      app_version_code: appVersionCode,
    };
    return {
      supported: true,
      isMock,
      needsUpdate: false,
      runtime: "native",
      platform,
      appVersionCode,
      emulator,
      rooted,
      signal,
      ...res,
    };
  } catch (err) {
    console.warn("⚠️ MockLocationPlugin gagal:", err?.message);
    // Timeout/error sesaat BUKAN bukti APK lama. Hanya plugin yang benar-benar
    // tidak terdaftar ("not implemented") yang dianggap butuh update.
    const missing = /not implemented/i.test(err?.message || "");
    if (!missing) {
      return {
        supported: false,
        isMock: false,
        checkFailed: true,
        runtime: "native",
        platform,
        signal: { mock_detected: false, runtime: "native", platform, mock_check_failed: true },
      };
    }
    // Fail-SAFE: APK native tanpa plugin = indikasi APK lama/dimodifikasi.
    // Jangan anggap aman — tandai butuh update & kirim sinyal ke server.
    return {
      supported: false,
      isMock: false,
      needsUpdate: true,
      runtime: "native",
      platform,
      signal: {
        mock_detected: false,
        runtime: "native",
        platform,
        plugin_missing: true,
      },
    };
  }
}

export function mockBlockMessage(mockCheck) {
  if (mockCheck?.emulator) {
    return "Absen tidak diizinkan dari emulator. Gunakan perangkat HP asli dengan aplikasi e-Hadir.";
  }
  if (mockCheck?.mockAppDetected && Array.isArray(mockCheck.mockApps) && mockCheck.mockApps.length > 0) {
    return `Terdeteksi aplikasi lokasi palsu (${mockCheck.mockApps.join(", ")}). Matikan aplikasi tersebut lalu hubungi admin jika memang bukan milik Anda.`;
  }
  return "Terdeteksi Fake GPS! Absen ditolak.";
}
