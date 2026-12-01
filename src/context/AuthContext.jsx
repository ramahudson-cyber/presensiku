import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "../lib/supabase";
import { saveProfileCache, getProfileCache, clearProfileCache } from "../services/storageService";
import { registerWebPush, attachWebPushGestureListener } from "../services/pushNotificationService";

const PROFILE_TIMEOUT_MS = 12000;

// Bungkus promise dengan timeout supaya `loading` tidak pernah menggantung.
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms)
    ),
  ]);
}

const AuthContext = createContext(null);

// Baca sesi langsung dari localStorage. Dipakai HANYA saat offline, ketika
// getSession() mengembalikan null karena access token sudah lewat masa berlaku
// dan refresh token tidak bisa diperbarui tanpa internet.
//
// Kunci Supabase berbentuk `sb-<project-ref>-auth-token`. Nilainya bisa
// berbentuk objek sesi langsung, atau dibungkus. Token di sini TIDAK
// diverifikasi ulang di klien — server tetap menolak setiap request yang
// tokennya tidak sah, jadi ini hanya menjaga tampilan tetap terbuka.
function readStoredSession() {
  try {
    const prefix = "sb-";
    const suffix = "-auth-token";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(prefix) || !key.endsWith(suffix)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const session = parsed?.access_token ? parsed : parsed?.currentSession;
      if (session?.access_token && session?.user) return session;
    }
  } catch {
    /* storage rusak/diblokir — anggap tidak ada sesi */
  }
  return null;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(null);
  const applyingSession = useRef(false);

  // Web push (PWA browser): daftarkan token browser sekali per user.
  // Chrome mobile menolak prompt izin tanpa user gesture — kalau permission
  // belum granted, registrasi ditunda ke sentuhan pertama user (listener).
  // Di APK native registerWebPush no-op (APK memakai FCM langsung).
  const webPushCleanupRef = useRef(null);
  useEffect(() => {
    if (webPushCleanupRef.current) {
      webPushCleanupRef.current();
      webPushCleanupRef.current = null;
    }
    if (!user?.id) return;
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      registerWebPush(user.id).catch(() => {});
      return;
    }
    if (Notification.permission === "denied") return;
    webPushCleanupRef.current = attachWebPushGestureListener(user.id);
    return () => {
      if (webPushCleanupRef.current) {
        webPushCleanupRef.current();
        webPushCleanupRef.current = null;
      }
    };
  }, [user?.id]);

  // Satu-satunya penulis sesi: semua path bikin loading sinkron di sini,
  // jadi handler onAuthStateChange & refreshUser tidak saling menimpa / meninggalkan spinner.
  const applySession = useCallback(async (nextSession, skipLoading) => {
    if (applyingSession.current) return;
    applyingSession.current = true;
    try {
      if (!skipLoading) setLoading(true);
      setSession(nextSession);

      if (nextSession?.user) {
        try {
          const { data: profile, error } = await withTimeout(
            supabase.from("profiles")
              .select(`*,
                organization:organizations!profiles_org_fk(id,name,slug,is_active),
                override_org:organizations!profiles_active_org_override_fkey(id,name,slug)`)
              .eq("id", nextSession.user.id)
              .maybeSingle(),
            PROFILE_TIMEOUT_MS
          );
          if (error) throw error;
          if (!profile) throw new Error("Profil pengguna tidak ditemukan");
          setProfileError(null);
          const merged = { ...nextSession.user, ...profile };
          setUser(merged);
          // Simpan agar saat offline berikutnya pegawai tetap bisa masuk.
          saveProfileCache(merged);
        } catch (error) {
          // Jaringan mati / timeout padahal sesi masih sah: pakai profil
          // terakhir yang tersimpan supaya pegawai TIDAK terlempar ke /login
          // dan absen offline tetap bisa dilakukan. Otorisasi data tetap di
          // server (RLS) — cache hanya untuk tampilan.
          const cached = getProfileCache(nextSession.user.id);
          if (cached) {
            setProfileError(null);
            setUser(cached);
          } else {
            setProfileError(error);
            setUser(null);
          }
        }
      } else {
        setProfileError(null);
        setUser(null);
      }
    } finally {
      applyingSession.current = false;
      setLoading(false);
    }
  }, []);

  // refreshUser — dipakai di halaman login & cek approval.
  // Memberi sync update ke caller + menyinkronkan semua konsumen.
  const refreshUser = useCallback(async () => {
    try {
      const { data: { session } } = await withTimeout(supabase.auth.getSession(), PROFILE_TIMEOUT_MS);
      await applySession(session, true);
      if (session?.user) {
        // Return userData gabungan biar caller bisa baca role/instansi langsung
        const { data: profile, error } = await supabase
          .from("profiles")
          .select(`*,
            organization:organizations!profiles_org_fk(id,name,slug,is_active),
            override_org:organizations!profiles_active_org_override_fkey(id,name,slug)`)
          .eq("id", session.user.id)
          .maybeSingle();
        if (error) throw error;
        if (!profile) throw new Error("Profil pengguna tidak ditemukan");
        return { ...session.user, ...profile };
      }
      return null;
    } catch (err) {
      console.error("❌ Error in refreshUser:", err);
      return null;
    }
  }, [applySession]);

  // Fallback offline: dipakai initializeAuth DAN handler SIGNED_OUT.
  // Menulis sesi + user tanpa lewat guard `applyingSession` (guard itu untuk
  // mencegah dua pemuatan profil bersamaan, bukan untuk memblokir pemulihan).
  // Profil diambil dari cache; bila tidak ada, sesi tetap dipasang supaya
  // ProtectedRoute menampilkan layar "memuat profil" alih-alih melempar ke login.
  const applyOfflineSession = useCallback(async (stored) => {
    if (!stored?.user) return false;
    setSession(stored);
    const cached = getProfileCache(stored.user.id);
    if (cached) {
      setProfileError(null);
      setUser(cached);
    } else {
      // Belum pernah sukses memuat profil di perangkat ini: tetap masuk dengan
      // data user dari token. Halaman yang butuh profil lengkap akan memuat
      // ulang sendiri saat sinyal kembali.
      setUser(stored.user);
    }
    setLoading(false);
    return true;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const initializeAuth = async () => {
      try {
        const { data: { session } } = await withTimeout(supabase.auth.getSession(), PROFILE_TIMEOUT_MS);
        if (cancelled) return;

        // Saat offline, getSession() mengembalikan null meski sesi masih
        // tersimpan: access token lewat 1 jam dan refresh gagal tanpa internet.
        // auth-js sengaja TIDAK menghapus sesi (AuthRetryableFetchError),
        // jadi baca langsung dari storage agar pegawai tidak terlempar ke login
        // dan absen offline tetap bisa dipakai.
        if (!session) {
          const offlineSession = readStoredSession();
          if (offlineSession && await applyOfflineSession(offlineSession)) return;
        }

        await applySession(session, false);
      } catch (err) {
        console.warn("⚠️ Session init failed or timed out:", err.message);
        // getSession() bisa reject saat offline — coba storage sebelum menyerah.
        if (!cancelled) {
          const offlineSession = readStoredSession();
          if (offlineSession && await applyOfflineSession(offlineSession)) return;
          setLoading(false);
        }
      }
    };

    initializeAuth();

    // Subscribe ke perubahan auth. Handler TIDAK menunggu mengatur loading abadi:
    // pakai applySession yang selalu menutup loading di `finally`.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        // Saat offline, refresh token gagal dan Supabase memancarkan
        // SIGNED_OUT meski sesi masih tersimpan di perangkat. Jangan tendang
        // pegawai ke login — biarkan sesi lokal dipakai sampai sinyal kembali.
        const offlineSession = navigator.onLine === false ? readStoredSession() : null;
        if (offlineSession) {
          applyOfflineSession(offlineSession);
          return;
        }
        setSession(null);
        setUser(null);
        setProfileError(null);
        setLoading(false);
        // Jangan tinggalkan profil akun lama di perangkat.
        clearProfileCache();
        return;
      }
      applySession(nextSession, true);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // retryProfile — muat ulang profil TANPA memaksa login ulang. Dipakai
  // ProtectedRoute ketika profil gagal dimuat (jaringan/timeout) padahal
  // sesi masih valid; dulu kondisi ini menendang pegawai ke /login sehingga
  // terasa seperti sesi hilang dan OTP diminta ulang.
  const retryProfile = useCallback(() => {
    if (session) return applySession(session, false);
  }, [session, applySession]);

  const isAuthenticated = !!session;

  // Mode akses instansi (platform switch): org target + helper kembali
  const switchedOrg = user?.override_org ?? null;

  const switchBack = useCallback(async () => {
    const { data, error } = await supabase.rpc("platform_switch_back");
    if (error) throw error;
    if (data?.success === false) throw new Error(data.error);
    await refreshUser();
    return data;
  }, [refreshUser]);

  const value = {
    user,
    session,
    loading,
    profileError,
    isAuthenticated,
    switchedOrg,
    switchBack,
    refreshUser,
    retryProfile,
    setUser,
    setSession,
    setLoading,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
