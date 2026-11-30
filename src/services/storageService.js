const KEYS = {
  CREDENTIALS: "presensiku_saved_credentials",
  BIOMETRIC_ENABLED: "presensiku_biometric_enabled",
  // Profil terakhir yang berhasil dimuat dari server. Dipakai saat offline
  // agar pegawai yang sesinya masih ada TIDAK terlempar ke halaman login
  // hanya karena permintaan profil gagal. Hanya untuk tampilan (nama, role,
  // instansi) — otorisasi data tetap di server lewat RLS.
  PROFILE_CACHE: "presensiku_profile_cache",
};

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(label ? `Timeout ${label} after ${ms}ms` : `Timeout after ${ms}ms`)), ms)
    ),
  ]);
}

export async function saveCredentials(username, password) {
  const data = { username, password, savedAt: new Date().toISOString() };
  localStorage.setItem(KEYS.CREDENTIALS, JSON.stringify(data));
}

export async function getCredentials() {
  try {
    const raw = localStorage.getItem(KEYS.CREDENTIALS);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function clearCredentials() {
  localStorage.removeItem(KEYS.CREDENTIALS);
}

export async function isBiometricEnabled() {
  return localStorage.getItem(KEYS.BIOMETRIC_ENABLED) === "true";
}

export async function setBiometricEnabled(enabled) {
  localStorage.setItem(KEYS.BIOMETRIC_ENABLED, String(enabled));
}

export async function hasSavedAccount() {
  const creds = await getCredentials();
  return !!creds?.username;
}

// ── Cache profil untuk ketahanan offline ──────────────────────────────────
// Menyimpan gabungan user+profile terakhir. Dipakai HANYA bila permintaan
// profil ke server gagal padahal sesi masih sah (mis. tidak ada sinyal),
// supaya pegawai tidak terlempar ke /login dan tetap bisa absen offline.

export function saveProfileCache(data) {
  try {
    if (!data?.id) return;
    localStorage.setItem(KEYS.PROFILE_CACHE, JSON.stringify({ data, at: Date.now() }));
  } catch {
    /* penyimpanan penuh/diblokir — abaikan */
  }
}

export function getProfileCache(userId) {
  try {
    const raw = localStorage.getItem(KEYS.PROFILE_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Tolak cache milik akun lain (mis. berganti user di perangkat yang sama).
    if (!parsed?.data?.id || parsed.data.id !== userId) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function clearProfileCache() {
  try {
    localStorage.removeItem(KEYS.PROFILE_CACHE);
  } catch {
    /* abaikan */
  }
}

export async function authenticateBiometric() {
  try {
    const { Capacitor } = await import("@capacitor/core");
    if (!Capacitor.isNativePlatform()) return true;
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    const result = await withTimeout(BiometricAuth.authenticate({
      reason: "Login ke Presensiku",
      cancelTitle: "Batal",
    }), 10000, "BiometricAuth.authenticate");
    return result.authenticated === true;
  } catch {
    return false;
  }
}
