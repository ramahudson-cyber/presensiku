// Sinyal integritas perangkat & pencatatan event keamanan absensi.
//
// Penolakan absen di server memakai RAISE EXCEPTION yang me-rollback seluruh
// transaksi, sehingga percobaan fake GPS yang DITOLAK tidak tercatat di audit
// log biasa. Untuk itu client mencatat event ke tabel attendance_security_events
// lewat RPC tersendiri (SECURITY DEFINER) — best-effort, tidak pernah
// menggagalkan alur absen.

import { supabase } from "../lib/supabase";

// Panggilan plugin native / Edge Function bisa menggantung (Play Services
// tidak merespons, jaringan diam). Tanpa batas ini alur absen menunggu
// selamanya dan tombol berputar terus.
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout ${label} setelah ${ms}ms`)), ms)),
]);

/**
 * Minta verdict Play Integrity dari Edge Function (native Android saja).
 * Best-effort: bila gagal/tidak tersedia → null (server fail-closed bila
 * attendance_require_integrity=true).
 *
 * @returns {Promise<string|null>} verdict, mis. 'MEETS_DEVICE_INTEGRITY'
 */
export async function fetchIntegrityVerdict() {
  try {
    const { Capacitor, registerPlugin } = await import("@capacitor/core");
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
      return null;
    }
    const plugin = registerPlugin("PlayIntegrityPlugin");
    // Nonce wajib >= 16 byte: Integrity API menolak yang lebih pendek (error -10).
    const nonceBytes = new Uint8Array(24);
    crypto.getRandomValues(nonceBytes);
    const nonce = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const res = await withTimeout(plugin.requestToken({ nonce }), 8000, "Play Integrity");
    if (!res?.available || !res?.token) return null;

    const { data, error } = await withTimeout(supabase.functions.invoke("verify-integrity", {
      body: { integrity_token: res.token, nonce: res.nonce },
    }), 10000, "verify-integrity");
    if (error) throw error;
    return data?.verdict || null;
  } catch (err) {
    console.warn("fetchIntegrityVerdict gagal:", err?.message);
    return null;
  }
}

/**
 * Bangun objek sinyal integritas untuk disisipkan ke payload lokasi absensi.
 * Bentuk ini dibaca server oleh parse_client_integrity().
 *
 * @param {object} mockCheck hasil detectMockLocation()
 * @param {object} extra     { integrityVerdict?, deviceVisitorId? }
 */
export function buildIntegritySignal(mockCheck, extra = {}) {
  const signal = mockCheck?.signal || {};
  const isMocked = !!(mockCheck?.isMock ?? signal.mock_detected);
  return {
    mock_detected: isMocked,
    // Alias eksplisit yang dibaca server (parse_client_integrity) — kontrak API
    // absensi: is_mocked=true → backend menolak request.
    is_mocked: isMocked,
    mock_apps: signal.mock_apps || null,
    emulator: !!(mockCheck?.emulator ?? signal.emulator),
    rooted: !!(mockCheck?.rooted ?? signal.rooted),
    runtime: mockCheck?.runtime || signal.runtime || "web",
    platform: mockCheck?.platform || signal.platform || null,
    app_version_code: mockCheck?.appVersionCode ?? signal.app_version_code ?? null,
    plugin_missing: !!signal.plugin_missing,
    mock_check_timeout: !!signal.mock_check_timeout,
    mock_check_failed: !!signal.mock_check_failed,
    permission_missing: !!signal.permission_missing,
    integrity_verdict: extra.integrityVerdict || null,
    device_visitor_id: extra.deviceVisitorId || null,
  };
}

/**
 * Sisipkan sinyal integritas ke objek location sebelum dikirim ke server.
 * Server (trigger guard) yang menjadi otoritas akhir.
 *
 * `client_integrity` WAJIB tetap dikirim di sini: parse_client_integrity()
 * membaca `emulator` dan `rooted` HANYA dari p_loc->'client_integrity'.
 * Duplikasi penyimpanannya yang dihapus di sisi server (trigger), bukan di
 * payload — lihat migration 20261129030000.
 */
export function attachIntegrity(location, integritySignal) {
  if (!location) return location;
  return {
    ...location,
    runtime: integritySignal?.runtime,
    platform: integritySignal?.platform,
    app_version_code: integritySignal?.app_version_code,
    device_visitor_id: integritySignal?.device_visitor_id,
    mock_detected: integritySignal?.mock_detected,
    mock_apps: integritySignal?.mock_apps,
    integrity_verdict: integritySignal?.integrity_verdict,
    client_integrity: integritySignal,
  };
}

/**
 * Catat event keamanan absensi (best-effort). Tidak pernah throw.
 */
export async function logSecurityEvent(eventType, { severity = "warning", location = null, violations = null } = {}) {
  try {
    const { error } = await supabase.rpc("log_attendance_security_event", {
      p_event_type: eventType,
      p_severity: severity,
      p_loc: location,
      p_violations: violations,
    });
    // supabase-js tidak melempar error RPC — tanpa cek ini kegagalan hilang.
    if (error) console.warn("logSecurityEvent ditolak server:", error.message);
  } catch (err) {
    // Jangan ganggu UX absen karena logging gagal.
    console.warn("logSecurityEvent gagal:", err?.message);
  }
}
