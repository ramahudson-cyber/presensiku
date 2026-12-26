import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { signIn } from "../../services/authService";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import { getBlockDeviceType, getDeviceType, isPegawaiWebBlocked, isNativePlatform } from "../../lib/devicePlatform";
import { getCurrentVersion } from "../../services/updateService";
import LogoEHadir from "../../components/LogoEHadir";
import AuthSplitLayout from "../../components/AuthSplitLayout";
import {
  getDeviceInfo,
  checkDeviceBinding,
  checkDeviceRequestStatus,
  sendOtpEmail,
  verifyOtp,
  createDeviceRequest,
  recordSelfDevice,
} from "../../services/deviceService";
import {
  saveCredentials, getCredentials, clearCredentials,
  isBiometricEnabled, setBiometricEnabled, authenticateBiometric,
} from "../../services/storageService";
import {
  AlertCircle, Mail, Clock, RefreshCw, ArrowLeft, Loader2, Eye, EyeOff, ShieldCheck, XCircle
} from "lucide-react";

// Motion premium halaman login: ilustrasi masuk halus lalu mengapung
// pelan selamanya; cincin cahaya bernapas di belakangnya. Semua properti
// transform/opacity agar tetap di compositor (tanpa layout shift).
const LOGIN_MOTION_CSS = `
  .login-illus-wrap {
    position: relative;
    display: grid;
    place-items: center;
  }
  .login-illus-wrap::before {
    content: "";
    position: absolute;
    width: 62%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(25,118,210,0.13) 0%, rgba(25,118,210,0.04) 55%, rgba(25,118,210,0) 72%);
    filter: blur(14px);
    animation: loginHalo 5.5s ease-in-out infinite;
    pointer-events: none;
  }
  .login-illus {
    position: relative;
    animation:
      loginIllusIn 0.9s cubic-bezier(.16,1,.3,1) both,
      loginFloat 6s ease-in-out 0.9s infinite;
    will-change: transform;
  }
  @keyframes loginIllusIn {
    0%   { opacity: 0; transform: translateY(18px) scale(.94); }
    60%  { opacity: 1; transform: translateY(-3px) scale(1.012); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes loginFloat {
    0%, 100% { transform: translateY(0); }
    50%      { transform: translateY(-7px); }
  }
  @keyframes loginHalo {
    0%, 100% { opacity: .55; transform: scale(1); }
    50%      { opacity: 1; transform: scale(1.08); }
  }
  @media (prefers-reduced-motion: reduce) {
    .login-illus, .login-illus-wrap::before { animation: none !important; }
    .login-illus { opacity: 1 !important; transform: none !important; }
  }
`;

export default function SignInPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [useBiometric, setUseBiometric] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState("");
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState("");

  const [step, setStep] = useState("login");
  const [otpCode, setOtpCode] = useState("");
  const [deviceInfo, setDeviceInfo] = useState(null);
  const [userEmail, setUserEmail] = useState("");
  const [, setDeviceDebug] = useState("");
  const [userName, setUserName] = useState("");
  // Nama pegawai untuk sapaan "Selamat datang kembali". Sebelum login nama
  // asli belum diketahui; sumbernya cache sesi terakhir di perangkat ini.
  const [orgName, setOrgName] = useState("");
  const [userId, setUserId] = useState("");
  const appVersion = getCurrentVersion().version;

  const navigate = useNavigate();
  const { refreshUser, isAuthenticated, setLoading: setAuthLoading, loading: authLoading } = useAuth();

  useEffect(() => {
    const kick = setTimeout(async () => {
      try {
        // Nama pegawai yang terakhir login di perangkat ini (cache lokal).
        // Tidak memakai nama lokasi: sapaan harus menyebut orangnya.
        const raw = localStorage.getItem("presensiku:lastUser");
        const cached = raw ? JSON.parse(raw) : null;
        if (cached?.full_name) { setOrgName(cached.full_name); return; }

        // Fallback: sesi Supabase yang masih tersimpan (mis. sesi kedaluwarsa
        // tapi profil masih ada di storage) — hanya untuk membaca nama.
        const keys = Object.keys(localStorage).filter((k) => /^sb-/.test(k));
        for (const k of keys) {
          try {
            const parsed = JSON.parse(localStorage.getItem(k));
            const name = parsed?.user?.user_metadata?.full_name;
            if (name) { setOrgName(name); return; }
          } catch { /* lanjut */ }
        }
      } catch { /* sapaan opsional — jangan blokir login */ }
    }, 0);
    return () => clearTimeout(kick);
  }, []);

  const redirectAfterLogin = (profile) => {
    if (profile?.role !== "super_admin" && profile?.password_changed !== true) {
      navigate("/ubah-password", { replace: true });
      return true;
    }
    redirectByRole(profile?.role);
    return false;
  };

  useEffect(() => {
    (async () => {
      const creds = await getCredentials();
      if (creds?.username) {
        setUsername(creds.username);
        setPassword(creds.password || "");
        setRememberMe(true);
        const bio = await isBiometricEnabled();
        setUseBiometric(bio);
      }
      setInitialized(true);
    })();
  }, []);

  useEffect(() => {
    if (!initialized) return;
    if (isAuthenticated) return;
    if (step !== "login") return;
    if (!useBiometric) return;
    if (!isNativePlatform()) return;
    if (!username || !password) return;

    const doBioLogin = async () => {
      try {
        const bioResult = await authenticateBiometric();
        if (bioResult) {
          document.querySelector("form")?.requestSubmit();
        }
      } catch {
        // biometrik batal/gagal → biarkan pengguna login manual
      }
    };
    doBioLogin();
  }, [initialized, useBiometric, step, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  const redirectByRole = (role) => {
    if (role === "pegawai") navigate("/employee", { replace: true });
    else navigate("/admin", { replace: true });
  };

  const resolveEmail = async (input) => {
    const value = input.trim();
    if (!value) throw new Error("Username atau email wajib diisi");

    let identifier = value;
    let slug = null;
    // username@slug-instansi tetap memakai namespace; email kontak berdomain
    // titik dikirim utuh agar resolver dapat memetakan ke auth_email sintetis.
    const atCount = (value.match(/@/g) || []).length;
    if (atCount === 1 && !/\.[a-z]{2,}$/i.test(value)) {
      const sep = value.indexOf("@");
      identifier = value.slice(0, sep);
      slug = value.slice(sep + 1);
      if (!identifier || !slug) throw new Error("Format login: username@kode-instansi");
    }

    const { data, error } = await supabase.rpc("resolve_login_identity", {
      p_username: identifier,
      p_org_slug: slug,
    });
    if (error || !data) {
      if (error) console.error("resolveEmail error:", error);
      throw new Error(error?.message || "Akun tidak ditemukan. Hubungi admin.");
    }
    return data;
  };

  function withTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(label ? `Timeout ${label} after ${ms}ms` : `Timeout after ${ms}ms`)), ms)
      ),
    ]);
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || authLoading) return; // cegah double-submit / race
    setError("");
    setLoading(true);

    try {
      await withTimeout((async () => {
      setLoadingText("Memverifikasi akun...");
      const email = await resolveEmail(username);

      setLoadingText("Masuk ke sistem...");
      await signIn(email, password);

      setLoadingText("Memuat data pengguna...");
      const [
        { data: { user: authUser } },
        { data: profile }
      ] = await Promise.all([
        withTimeout(supabase.auth.getUser(), 15000, "getUser"),
        withTimeout(supabase.from("profiles").select("*").eq("id", (await supabase.auth.getUser()).data.user.id).single(), 15000, "getProfile")
      ]);

      if (!authUser) throw new Error("No session");
      if (!profile) throw new Error("No profile");

      const deviceType = getDeviceType();
      if (isPegawaiWebBlocked(profile.role, deviceType)) {
        await supabase.auth.signOut();
        await clearCredentials();
        await setBiometricEnabled(false);
        setAuthLoading(false);
        setLoading(false);
        navigate(`/block?device=${getBlockDeviceType(deviceType)}`, { replace: true });
        return;
      }

      // Instansi disuspend oleh super admin → tolak login
      if (profile.organization_id && profile.role !== "super_admin") {
        const { data: org } = await supabase
          .from("organizations")
          .select("is_active")
          .eq("id", profile.organization_id)
          .maybeSingle();
        if (org && org.is_active === false) {
          await supabase.auth.signOut();
          await clearCredentials();
          await setBiometricEnabled(false);
          setAuthLoading(false);
          setLoading(false);
          setShowSuspendModal(true);
          return;
        }
      }

      // Simpan nama pegawai agar sapaan di kunjungan berikutnya menyebut
      // orangnya, bukan nama lokasi.
      try {
        if (profile.full_name) {
          localStorage.setItem("presensiku:lastUser", JSON.stringify({ full_name: profile.full_name }));
        }
      } catch { /* cache opsional */ }

      await withTimeout((async () => {
        if (rememberMe) {
          await saveCredentials(username, password);
          if (isNativePlatform()) {
            await setBiometricEnabled(useBiometric);
          }
        } else {
          await clearCredentials();
          await setBiometricEnabled(false);
        }
      })(), 15000, "credentialOps");

      setUserEmail(profile.email || email);
      setUserName(profile.full_name || username);
      setUserId(authUser.id);

      // Catat login untuk SEMUA role (termasuk admin yang melewati device
      // binding) supaya jejak "login dari perangkat mana" terbaca di Audit Log.
      const ua = navigator.userAgent;
      const deviceLabel = /Android/i.test(ua) ? "Android"
        : /iPhone|iPad|iPod/i.test(ua) ? "iOS"
        : /Windows/i.test(ua) ? "Windows"
        : /Mac/i.test(ua) ? "macOS"
        : "Web";
      const browserLabel = /Edg/i.test(ua) ? "Edge"
        : /OPR|Opera/i.test(ua) ? "Opera"
        : /Chrome/i.test(ua) ? "Chrome"
        : /Firefox/i.test(ua) ? "Firefox"
        : /Safari/i.test(ua) ? "Safari"
        : "Unknown";
      supabase.rpc("log_audit", {
        p_action: "LOGIN",
        p_description: `Login sebagai ${profile.role} dari ${deviceLabel} (${browserLabel})`,
        p_entity_type: "profiles",
        p_entity_id: authUser.id,
      }).then(({ error }) => {
        if (error) console.warn("Audit login gagal:", error.message);
      });

      // Admin & super_admin skip device binding and OTP entirely.
      if (profile.role === "super_admin" || profile.role === "admin") {
        // Tetap catat perangkatnya agar panel Device Terdaftar tidak kosong.
        getDeviceInfo().then(recordSelfDevice).catch(() => {});
        setLoadingText("Memuat dashboard...");
        await withTimeout(refreshUser(), 15000, "refreshUser");
        setAuthLoading(false); // tutup spinner global sebelum navigasi
        await new Promise((r) => setTimeout(r, 0)); // pastikan AuthContext re-render loading=false
        if (redirectAfterLogin(profile)) return;
        return;
      }

      const deviceInfoResult = await getDeviceInfo();
      setDeviceInfo(deviceInfoResult);

      setLoadingText("Memeriksa perangkat...");
      const deviceCheck = await withTimeout(checkDeviceBinding(authUser.id, deviceInfoResult), 15000, "checkDeviceBinding");

      const isDeviceError = deviceCheck.message && deviceCheck.message.startsWith("Gagal cek device");
      if (isDeviceError) {
        const debugText = `DEVICE ERROR: ${deviceCheck.message}\nvisitorId: ${deviceInfoResult?.visitorId}\nimei: ${deviceInfoResult?.imei}\ndeviceType: ${deviceInfoResult?.deviceType}`;
        setDeviceDebug(debugText);
      } else {
        setDeviceDebug("");
      }

      if (deviceCheck.canLogin && !deviceCheck.requiresOtp) {
        if (isDeviceError) {
          setError(`DEVICE BINDING ERROR — ${deviceCheck.message}`);
          setLoading(false);
          return;
        }
        setLoadingText("Memuat dashboard...");
        await withTimeout(refreshUser(), 15000, "refreshUser");
        setAuthLoading(false);
        await new Promise((r) => setTimeout(r, 0));
        if (redirectAfterLogin(profile)) return;
        return;
      }

      setLoadingText("Cek status persetujuan...");
      const reqStatus = await withTimeout(checkDeviceRequestStatus(authUser.id, deviceInfoResult.visitorId), 15000, "checkDeviceRequestStatus");

      if (reqStatus.hasRequest) {
        if (reqStatus.status === "pending") {
          setStep("pending");
          setLoading(false);
          return;
        }
        if (reqStatus.status === "approved") {
          await withTimeout(refreshUser(), 15000, "refreshUser");
          setAuthLoading(false);
          await new Promise((r) => setTimeout(r, 0));
          redirectAfterLogin(profile);
          return;
        }
        if (reqStatus.status === "rejected") {
          setError("Device DITOLAK. Hubungi admin.");
          await supabase.auth.signOut();
          setLoading(false);
          return;
        }
      }

      setLoadingText("Mengirim kode OTP...");
      const otpResult = await withTimeout(sendOtpEmail(profile.email || email, profile.full_name || username), 20000, "sendOtpEmail");
      if (!otpResult.success) {
        setError("Gagal mengirim OTP: " + (otpResult.error || "Cek koneksi internet"));
        setLoading(false);
        return;
      }
      setStep("otp");
    })(), 90000);
    } catch (err) {
      console.error("[Login] ERROR:", err);
      setDeviceDebug(`[${err.name}] ${err.message}`);
      // Pesan "Load failed" / "Failed to fetch" / "NetworkError" berasal dari
      // permintaan yang tidak pernah sampai ke server (tidak ada sinyal).
      const rawMsg = err.message || "";
      const offline = navigator.onLine === false
        || /load failed|failed to fetch|networkerror|network request failed/i.test(rawMsg);
      const msg = offline
        ? "Tidak ada koneksi internet. Login pertama memang butuh internet — sambungkan dulu, lalu setelah berhasil masuk Anda bisa memakai aplikasi tanpa sinyal."
        : rawMsg.includes("Invalid login credentials")
          ? "Username/email atau password salah."
          : rawMsg.includes("Timeout")
            ? "Login timeout — periksa koneksi internet"
            : rawMsg.includes("Email not confirmed")
              ? "Email belum diverifikasi. Periksa email Anda."
              : rawMsg.includes("rate limit")
                ? "Terlalu banyak percobaan. Tunggu beberapa saat."
                : rawMsg || "Terjadi kesalahan. Coba lagi.";
      setError(msg);
    } finally {
      setLoading(false);
      setLoadingText("");
      setAuthLoading(false);

    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    setLoadingText("Memverifikasi OTP...");
    try {
      const result = await verifyOtp(otpCode);
      if (!result.isValid) {
        setError(result.message || "Kode OTP salah");
        setLoading(false);
        return;
      }
      setLoadingText("Mendaftarkan perangkat...");
      const reqResult = await createDeviceRequest(deviceInfo);
      if (!reqResult.success) {
        setError("Gagal membuat device request.");
        setLoading(false);
        return;
      }
      setStep("pending");
    } catch {
      setError("Terjadi kesalahan.");
    } finally {
      setLoading(false);
      setLoadingText("");
      setAuthLoading(false);
    }
  };

  const checkApprovalStatus = async () => {
    setLoading(true);
    setLoadingText("Memeriksa status...");
    try {
      const status = await checkDeviceRequestStatus(userId, deviceInfo.visitorId);
      if (status.status === "approved") {
        await refreshUser();
        setAuthLoading(false);
        await new Promise((r) => setTimeout(r, 0));
        const { data: profile } = await supabase.from("profiles").select("role, password_changed").eq("id", userId).single();
        if (profile) {
          if (redirectAfterLogin(profile)) return;
          return;
        }
        navigate("/login", { replace: true });
      } else if (status.status === "rejected") {
        setError("DITOLAK. Hubungi admin.");
        await supabase.auth.signOut();
        setStep("login");
      } else {
        setError("Masih menunggu approval admin.");
      }
    } catch {
      setError("Gagal cek status.");
    } finally {
      setLoading(false);
      setLoadingText("");
      setAuthLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setLoading(true);
    setError("");
    setLoadingText("Mengirim ulang OTP...");
    try {
      const res = await sendOtpEmail(userEmail, userName);
      if (!res.success) {
        setError("Gagal kirim ulang: " + (res.error || "Cek koneksi internet"));
      }
    } catch {
      setError("Gagal kirim ulang.");
    } finally {
      setLoading(false);
      setLoadingText("");
    }
  };

  const handleCancel = async () => {
    await supabase.auth.signOut();
    setStep("login");
    setOtpCode("");
    setDeviceInfo(null);
    setError("");
  };

  return (
    <AuthSplitLayout>
    <div className="auth-split-login-root h-dvh md:h-auto md:min-h-dvh w-full flex flex-col items-center overflow-hidden" style={{ background: "var(--login-page-bg, #FFFFFF)" }}>
      {/* KARTU LOGIN TUNGGAL — putih penuh, tanpa header biru & tanpa bottom sheet */}
      <div
        className="auth-split-login-card relative w-full max-w-[440px] flex-1 flex flex-col overflow-hidden bg-white"
      >
        {/* Konten dipusatkan vertikal dengan margin auto: runtuh jadi 0 saat
            konten lebih tinggi dari layar, jadi layar pendek/landscape tetap
            bisa di-scroll dari atas (aman dari clipping justify-center).
            pb menyisakan ruang untuk footer versi yang menempel di bawah. */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col"
          style={{
            paddingTop: "env(safe-area-inset-top, 0px)",
            paddingBottom: "env(safe-area-inset-bottom, 0px)",
            paddingLeft: "env(safe-area-inset-left, 0px)",
            paddingRight: "env(safe-area-inset-right, 0px)",
          }}>
          {/* CARD — desktop: form login & OTP dalam kartu di atas latar abu muda;
              mobile tetap full-bleed di sheet putih */}
          <div className="w-full max-w-sm mx-auto px-5 sm:px-6 my-auto pt-6">
            {/* LOGIN STEP */}
            {step === "login" && (
              <>
                <style>{LOGIN_MOTION_CSS}</style>
                <div className="relative pt-4 sm:pt-8">
                  <div className="login-illus-wrap">
                    <LogoEHadir variant="light" className="login-illus block mx-auto mb-0 select-none w-[180px] sm:w-[200px] max-w-[70%] h-auto" />
                  </div>
                  <span aria-hidden="true" className="pointer-events-none absolute -top-8 -right-10 w-40 h-40 sm:w-48 sm:h-48 rounded-full overflow-hidden"
                    style={{ background: "radial-gradient(circle, rgba(25,118,210,0.16) 0%, rgba(25,118,210,0.05) 45%, rgba(25,118,210,0) 70%)", filter: "blur(18px)" }} />
                  <p className="text-lg sm:text-xl font-light tracking-tight leading-tight mt-4 sm:mt-6" style={{ color: "#3A3A38" }}>
                    Selamat datang kembali,
                  </p>
                  <h2 className="text-xl sm:text-[22px] font-semibold tracking-tight leading-tight mt-0.5 break-words" style={{ color: "#0F172A" }}>
                    {orgName || "e-Hadir"}
                  </h2>
                </div>
                <h3 className="text-sm sm:text-[15px] font-semibold tracking-tight mt-4 sm:mt-6 mb-2.5 sm:mb-3" style={{ color: "#0F172A" }}>
                  Masuk
                </h3>
                {error && (
                  <div className="mb-4 p-3 rounded-[14px] flex items-start gap-2.5"
                    style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}>
                    <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: "#EF4444" }} />
                    <p className="text-xs sm:text-sm" style={{ color: "#B91C1C" }}>{error}</p>
                  </div>
                )}
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="relative">
                    {/* Label mengapung di garis atas field; bg solid + z-10 +
                        pointer-events-none agar tidak pernah menutupi input
                        walau font sistem HP diperbesar. */}
                    <label htmlFor="login-username" className="absolute -top-[7px] left-2.5 z-10 px-1.5 bg-white text-xs font-normal leading-none pointer-events-none"
                      style={{ color: "#6B6B68" }}>
                      Username / Email
                    </label>
                    <div
                      className="flex items-center gap-2.5 rounded-[8px] border px-3"
                      style={{ background: "#FFFFFF", borderColor: "#EAEAEA" }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                        <path d="M4 6h16v12H4z" />
                        <path d="m4 7 8 6 8-6" />
                      </svg>
                      <input
                        id="login-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="username atau email"
                        required
                        disabled={loading}
                        className="flex-1 min-w-0 min-h-12 py-3 bg-transparent text-base font-normal outline-none disabled:opacity-40"
                        style={{ color: "#2F3437" }}
                      />
                    </div>
                  </div>
                  <div className="relative">
                    <label htmlFor="login-password" className="absolute -top-[7px] left-2.5 z-10 px-1.5 bg-white text-xs font-normal leading-none pointer-events-none"
                      style={{ color: "#6B6B68" }}>
                      Password
                    </label>
                    <div
                      className="flex items-center gap-2.5 rounded-[8px] border pl-3 pr-1"
                      style={{ background: "#FFFFFF", borderColor: "#EAEAEA" }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                        <rect x="4" y="10" width="16" height="10" rx="2" />
                        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                      </svg>
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan password"
                        required
                        disabled={loading}
                        className="flex-1 min-w-0 min-h-12 py-3 bg-transparent text-base font-normal outline-none disabled:opacity-40"
                        style={{ color: "#2F3437" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="month-flat shrink-0 w-11 h-11 grid place-items-center"
                        style={{ color: "#94A3B8" }}
                        aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  {/* Remember Me & Forgot Password Row */}
                  <div className="flex items-center justify-between gap-2 flex-wrap py-1">
                    <label className="flex items-center gap-2.5 cursor-pointer group min-h-11">
                      <div className="relative">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="peer sr-only"
                        />
                        {/* Warna kotak memakai inline style yang digerakkan state.
                            Kelas .bg-white dan .bg-electric-violet punya spesifisitas
                            sama, dan urutan CSS di bundle membuat .bg-white menang —
                            jadi kelas saling menimpa dan kotak selalu putih. */}
                        <div
                          className="w-[18px] h-[18px] rounded-[6px] border transition-all duration-200"
                          style={
                            rememberMe
                              ? { background: "#2F8BF8", borderColor: "#2F8BF8" }
                              : { background: "#FFFFFF", borderColor: "#CBD5E1" }
                          }
                        />
                        <svg
                          className={`absolute inset-0 w-[18px] h-[18px] transition-opacity duration-200 pointer-events-none ${
                            rememberMe ? "opacity-100" : "opacity-0"
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="#FFFFFF"
                          strokeWidth={3}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <p className="text-sm font-medium leading-tight" style={{ color: "#475569" }}>Ingat Saya</p>
                    </label>

                    <button
                      type="button"
                      onClick={() => alert("Silahkan hubungi Admin untuk reset password.")}
                      className="month-flat text-xs font-bold transition-colors min-h-11 px-1"
                      style={{ color: "#2F8BF8" }}
                    >
                      Lupa password?
                    </button>
                  </div>

                  {/* Biometric Checkbox (only if Remember Me enabled) */}
                  {rememberMe && isNativePlatform() && (
                    <label className="flex items-start gap-3 cursor-pointer group mb-4">
                      <div className="relative mt-0.5">
                        <input
                          type="checkbox"
                          checked={useBiometric}
                          onChange={(e) => setUseBiometric(e.target.checked)}
                          className="sr-only"
                        />
                        {/* Inline style digerakkan state — kelas .bg-white menang
                            atas .bg-electric-violet pada urutan CSS bundle. */}
                        <div
                          className="w-[18px] h-[18px] rounded-[6px] border transition-all duration-200"
                          style={
                            useBiometric
                              ? { background: "#2F8BF8", borderColor: "#2F8BF8" }
                              : { background: "#FFFFFF", borderColor: "#CBD5E1" }
                          }
                        />
                        <svg
                          className={`absolute inset-0 w-[18px] h-[18px] transition-opacity duration-200 pointer-events-none ${
                            useBiometric ? "opacity-100" : "opacity-0"
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="#FFFFFF"
                          strokeWidth={3}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <div>
                        <p className="text-sm font-medium leading-tight flex items-center gap-1.5" style={{ color: "#475569" }}>
                          <ShieldCheck size={14} style={{ color: "#2F8BF8" }} />
                          Gunakan Sidik Jari
                        </p>
                      </div>
                    </label>
                  )}

                  {/* Note for Ingat Saya removed from checkbox label */}

                  <div
                    className="w-full rounded-[8px] text-white font-semibold text-sm flex items-center justify-center"
                    style={{ background: "#1976D2", boxShadow: "0 8px 20px -10px rgba(25,118,210,0.55)" }}
                  >
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-12 py-3 px-6 flex items-center justify-center gap-2.5 disabled:opacity-40"
                      style={{ background: "transparent", border: 0, color: "#FFFFFF", font: "inherit", cursor: loading ? "default" : "pointer" }}
                    >
                      {loading ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          {loadingText || "Memproses..."}
                        </>
                      ) : (
                        "Masuk"
                      )}
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* OTP STEP */}
            {step === "otp" && (
              <>
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-[16px] mb-4"
                    style={{ background: "#EEF6FF", border: "1px solid rgba(47,139,248,0.16)" }}>
                    <Mail size={20} style={{ color: "#2F8BF8" }} />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight" style={{ color: "#0F172A" }}>
                    Verifikasi OTP
                  </h2>
                  <p className="text-xs sm:text-sm mt-2 break-all" style={{ color: "#475569" }}>
                    Kode dikirim ke {userEmail}
                  </p>
                  <div className="mt-3 p-2.5 rounded-[12px]" style={{ background: "#FEFCE8", border: "1px solid #FDE68A" }}>
                    <p className="text-[10px]" style={{ color: "#92400E" }}>
                      Tidak terima email? Periksa folder spam, atau gunakan tombol kirim ulang di bawah.
                    </p>
                  </div>
                </div>
                {error && (
                  <div className="mb-4 p-3 rounded-[14px] flex items-start gap-2.5"
                    style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}>
                    <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: "#EF4444" }} />
                    <p className="text-xs sm:text-sm" style={{ color: "#B91C1C" }}>{error}</p>
                  </div>
                )}
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <input
                    type="text"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").substring(0, 6))}
                    placeholder="000000"
                    required
                    maxLength={6}
                    disabled={loading}
                    className="w-full py-4 sm:py-5 rounded-[16px] text-center text-xl sm:text-2xl font-mono tracking-[0.5em] outline-none disabled:opacity-40"
                    style={{ background: "#FAFAFC", border: "1px solid rgba(31,41,55,0.08)", color: "#0F172A" }}
                  />
                  <button
                    type="submit"
                    disabled={loading || otpCode.length !== 6}
                    className="w-full py-3.5 sm:py-4 px-8 rounded-full text-white font-bold text-sm flex items-center justify-center gap-2.5 disabled:opacity-40 transition-all"
                    style={{ background: "linear-gradient(135deg, #39C0DF 0%, #2F8BF8 55%, #4A7CFB 100%)" }}
                  >
                    {loading ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        {loadingText || "Memproses..."}
                      </>
                    ) : (
                      "Verifikasi"
                    )}
                  </button>
                </form>
                <div className="mt-4 flex items-center justify-between">
                  <button
                    onClick={handleCancel}
                    className="text-xs font-semibold flex items-center gap-1.5"
                    style={{ color: "#94A3B8" }}
                  >
                    <ArrowLeft size={12} /> Kembali
                  </button>
                  <button
                    onClick={handleResendOtp}
                    disabled={loading}
                    className="text-xs font-semibold flex items-center gap-1.5"
                    style={{ color: "#2F8BF8" }}
                  >
                    <RefreshCw size={12} /> Kirim ulang
                  </button>
                </div>
              </>
            )}

            {/* PENDING STEP */}
            {step === "pending" && (
              <>
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-[16px] mb-4"
                    style={{ background: "#EEF6FF", border: "1px solid rgba(47,139,248,0.16)" }}>
                    <Clock size={20} style={{ color: "#2F8BF8" }} />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight" style={{ color: "#0F172A" }}>
                    Menunggu Approval
                  </h2>
                  <p className="text-xs sm:text-sm mt-2" style={{ color: "#475569" }}>OTP terverifikasi</p>
                </div>
                <div className="p-3.5 rounded-[14px] mb-4" style={{ background: "#FAFAFC", border: "1px solid rgba(31,41,55,0.08)" }}>
                  <p className="text-xs" style={{ color: "#475569" }}>
                    Status: <span className="font-bold" style={{ color: "#2F8BF8" }}>Pending</span>
                  </p>
                  <p className="text-[10px] mt-1 truncate" style={{ color: "#94A3B8" }}>{deviceInfo?.deviceName}</p>
                </div>
                {error && (
                  <div className="mb-4 p-3 rounded-[14px] flex items-start gap-2.5"
                    style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}>
                    <AlertCircle size={15} className="shrink-0 mt-0.5" style={{ color: "#EF4444" }} />
                    <p className="text-xs sm:text-sm" style={{ color: "#B91C1C" }}>{error}</p>
                  </div>
                )}
                <div className="space-y-3">
                  <button
                    onClick={checkApprovalStatus}
                    disabled={loading}
                    className="w-full py-3.5 sm:py-4 px-8 rounded-full text-white font-bold text-sm flex items-center justify-center gap-2.5 disabled:opacity-40"
                    style={{ background: "linear-gradient(135deg, #39C0DF 0%, #2F8BF8 55%, #4A7CFB 100%)" }}
                  >
                    {loading ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        {loadingText || "Memproses..."}
                      </>
                    ) : (
                      "Cek Status"
                    )}
                  </button>
                  <button
                    onClick={handleCancel}
                    className="w-full py-3.5 px-8 rounded-full text-sm font-semibold transition-all"
                    style={{ background: "#FFFFFF", border: "1px solid rgba(31,41,55,0.12)", color: "#475569" }}
                  >
                    Logout
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Footer versi — menempel di dasar layar: ruang kosong dihabiskan
              margin auto blok di atasnya, jadi tidak menggantung di tengah */}
          <p className="text-center text-[10px] pt-6 pb-4 tracking-[0.65px] shrink-0" style={{ color: "#94A3B8" }}>
            e-Hadir v{appVersion}
          </p>
        </div>
      </div>
        {/* Modal premium: akun disuspend */}
        {showSuspendModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 animate-fade-in">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <div className="relative z-10 w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] border border-white/10 p-7 text-center animate-slide-up"
              style={{ background: 'linear-gradient(160deg, #2A1745 0%, #17102B 100%)', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}>
              <div className="w-14 h-14 rounded-full bg-rose-500/15 flex items-center justify-center mx-auto mb-4">
                <XCircle size={28} className="text-rose-400" />
              </div>
              <h3 className="text-lg font-bold text-pure-white">Akun Disuspend</h3>
              <p className="text-sm text-slate-mist mt-2 leading-relaxed">
                Akun Anda sedang di suspend dan tidak bisa login.
              </p>
              <button
                onClick={() => setShowSuspendModal(false)}
                className="mt-6 w-full py-3 rounded-full bg-electric-violet text-pure-white text-sm font-bold hover:brightness-110 active:brightness-90 transition-all"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
    </div>
    </AuthSplitLayout>
  );
}