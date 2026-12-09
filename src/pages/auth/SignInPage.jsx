import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { signIn } from "../../services/authService";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import { getBlockDeviceType, getDeviceType, isPegawaiWebBlocked, isNativePlatform } from "../../lib/devicePlatform";
import { getCurrentVersion } from "../../services/updateService";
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
    <div className="min-h-dvh w-full flex flex-col items-center overflow-hidden" style={{ background: "#FFFFFF" }}>
      {/* KARTU LOGIN TUNGGAL — putih penuh, tanpa header biru & tanpa bottom sheet */}
      <div
        className="relative w-full max-w-[440px] flex-1 flex flex-col overflow-hidden bg-white"
      >
        {/* Di desktop (md ke atas) isi kartu dipusatkan vertikal: container
            jadi flex-col dan blok konten memakai margin auto — margin auto
            runtuh jadi 0 saat konten lebih tinggi dari layar, jadi layar
            pendek/landscape tetap bisa di-scroll dari atas (aman dari
            clipping yang terjadi kalau pakai justify-center). Di HP (<md)
            tidak berubah: tetap menempel ke atas seperti yang disetujui. */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-7 pt-6 md:flex md:flex-col">
          {/* CARD — desktop: form login & OTP dalam kartu di atas latar abu muda;
              mobile tetap full-bleed di sheet putih */}
          <div className="w-full md:my-auto">
            {/* LOGIN STEP */}
            {step === "login" && (
              <>
                <style>{LOGIN_MOTION_CSS}</style>
                <div className="relative pt-14">
                  <div className="login-illus-wrap">
                    {/* Logo e-Hadir — ganti ilustrasi undraw; SVG sama seperti WelcomePage */}
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 260" role="img" aria-label="e-Hadir"
                      className="login-illus block mx-auto mb-0 select-none"
                      style={{ width: 200, maxWidth: "70%", height: "auto" }}>
                      <defs>
                        <linearGradient id="pinMainGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#0068c4" />
                          <stop offset="65%" stopColor="#005bb5" />
                          <stop offset="100%" stopColor="#004994" />
                        </linearGradient>
                        <linearGradient id="pinHighlightGrad" x1="20%" y1="0%" x2="80%" y2="100%">
                          <stop offset="0%" stopColor="#1e88e5" stopOpacity="0.65" />
                          <stop offset="55%" stopColor="#0d74d1" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#0052a3" stopOpacity="0.1" />
                        </linearGradient>
                        <linearGradient id="brandBlueGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#0066c0" />
                          <stop offset="100%" stopColor="#0057a8" />
                        </linearGradient>
                        <clipPath id="pinClip">
                          <path d="M 102 68 C 60 68, 30 98, 30 139 C 30 176, 61 213, 102 246 C 143 213, 174 176, 174 139 C 174 98, 144 68, 102 68 Z" />
                        </clipPath>
                      </defs>
                      <g className="m-pin">
                        <path fill="url(#pinMainGrad)" fillRule="evenodd" d="M 102 68 C 60 68, 30 98, 30 139 C 30 176, 61 213, 102 246 C 138 217, 167 183, 173 149 L 124 149 C 120 156, 112 160, 102 160 C 86 160, 74 150, 73 136 L 174 136 C 173 96, 143 68, 102 68 Z M 74 119 C 77 104, 88 95, 102 95 C 116 95, 127 104, 130 119 Z" />
                        <g className="m-shine" clipPath="url(#pinClip)">
                          <path fill="url(#pinHighlightGrad)" d="M 34 166 C 66 196, 138 196, 170 166 C 155 198, 130 223, 102 246 C 74 223, 49 198, 34 166 Z" />
                        </g>
                      </g>
                      <rect className="m-dash" x="193" y="139" width="44" height="21" rx="1.5" fill="url(#brandBlueGrad)" />
                      <g className="m-word" fill="url(#brandBlueGrad)">
                        <path d="M 260 72 H 294 V 122 H 346 V 72 H 380 V 194 H 346 V 150 H 294 V 194 H 260 Z" />
                        <path fillRule="evenodd" d="M 442 99 C 472 99, 491 116, 491 146 V 194 H 460 V 182 C 453 191, 442 196, 428 196 C 405 196, 391 182, 391 163 C 391 142, 408 131, 439 131 H 459 V 128 C 459 119, 452 114, 439 114 C 427 114, 417 118, 409 124 L 397 107 C 409 101, 424 99, 442 99 Z M 437 175 C 450 175, 459 168, 459 158 V 150 H 441 C 427 150, 421 154, 421 162 C 421 170, 427 175, 437 175 Z" />
                        <path fillRule="evenodd" d="M 573 66 H 605 V 194 H 574 V 182 C 567 191, 556 196, 543 196 C 517 196, 500 176, 500 147 C 500 118, 517 99, 543 99 C 556 99, 566 104, 573 112 Z M 553 171 C 566 171, 574 161, 574 147 C 574 133, 566 124, 553 124 C 540 124, 532 133, 532 147 C 532 161, 540 171, 553 171 Z" />
                        <rect x="625" y="101" width="32" height="93" rx="1" />
                        <path d="M 677 101 H 708 V 117 C 714 105, 725 99, 739 99 C 744 99, 748 100, 751 101 V 129 C 747 128, 742 127, 736 127 C 718 127, 709 137, 709 156 V 194 H 677 Z" />
                      </g>
                      <g className="m-check" fill="url(#brandBlueGrad)">
                        <path d="M 615 70 C 619 66, 625 66, 629 70 L 641 81 C 654 64, 672 49, 691 41 C 695 39, 699 42, 697 46 C 679 60, 661 78, 646 97 C 643 101, 638 101, 635 97 L 615 77 C 612 74, 612 72, 615 70 Z" />
                        <path fill="none" stroke="url(#brandBlueGrad)" strokeWidth="6.5" strokeLinecap="round" d="M 617 44 C 629 33, 648 33, 660 44" />
                        <path fill="none" stroke="url(#brandBlueGrad)" strokeWidth="6.5" strokeLinecap="round" d="M 626 54 C 633 48, 644 48, 651 54" />
                      </g>
                    </svg>
                  </div>
                  <span aria-hidden="true" className="pointer-events-none absolute -top-8 -right-10 w-48 h-48 rounded-full"
                    style={{ background: "radial-gradient(circle, rgba(25,118,210,0.16) 0%, rgba(25,118,210,0.05) 45%, rgba(25,118,210,0) 70%)", filter: "blur(18px)" }} />
                  <p className="text-[20px] font-light tracking-tight leading-tight mt-6" style={{ color: "#3A3A38" }}>
                    Selamat datang kembali,
                  </p>
                  <h2 className="text-[22px] font-semibold tracking-tight leading-tight mt-0.5" style={{ color: "#0F172A" }}>
                    {orgName || "e-Hadir"}
                  </h2>
                </div>
                <h3 className="text-[15px] font-semibold tracking-tight mt-6 mb-3" style={{ color: "#0F172A" }}>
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
                    <label htmlFor="login-username" className="absolute -top-[7px] left-3 z-10 px-1.5 bg-white text-[12px] font-normal"
                      style={{ color: "#6B6B68" }}>
                      Username / Email
                    </label>
                    <div
                      className="flex items-center gap-2.5 rounded-[8px] border px-3.5"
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
                        placeholder="nama@email.com"
                        required
                        disabled={loading}
                        className="flex-1 min-w-0 py-3.5 bg-transparent text-sm font-normal outline-none disabled:opacity-40"
                        style={{ color: "#2F3437" }}
                      />
                    </div>
                  </div>
                  <div className="relative">
                    <label htmlFor="login-password" className="absolute -top-[7px] left-3 z-10 px-1.5 bg-white text-[12px] font-normal"
                      style={{ color: "#6B6B68" }}>
                      Password
                    </label>
                    <div
                      className="flex items-center gap-2.5 rounded-[8px] border px-3.5"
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
                        className="flex-1 min-w-0 py-3.5 bg-transparent text-sm font-normal outline-none disabled:opacity-40"
                        style={{ color: "#2F3437" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="shrink-0"
                        style={{ color: "#94A3B8" }}
                        aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  {/* Remember Me & Forgot Password Row */}
                  <div className="flex justify-between items-center py-2">
                    <label className="flex items-start gap-3 cursor-pointer group">
                      <div className="relative mt-0.5">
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
                      <div>
                        <p className="text-sm font-medium leading-tight" style={{ color: "#475569" }}>Ingat Saya</p>
                      </div>
                    </label>

                    <button
                      type="button"
                      onClick={() => alert("Silahkan hubungi Admin untuk reset password.")}
                      className="text-xs font-bold transition-colors"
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
                    className="w-full py-3.5 sm:py-4 px-8 rounded-[8px] text-white font-semibold text-sm flex items-center justify-center gap-2.5"
                    style={{ background: "#1976D2", boxShadow: "0 8px 20px -10px rgba(25,118,210,0.55)" }}
                  >
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2.5 disabled:opacity-40"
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
                  <p className="text-xs sm:text-sm mt-2" style={{ color: "#475569" }}>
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
                  <p className="text-[10px] mt-1" style={{ color: "#94A3B8" }}>{deviceInfo?.deviceName}</p>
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

            {/* Footer — di dalam blok konten supaya ikut terpusat di desktop */}
            <p className="text-center text-[10px] mt-5 tracking-[0.65px]" style={{ color: "#94A3B8" }}>
              e-Hadir v{appVersion}
              {/* Tautan bantuan: membuka diagnosa DI DALAM dokumen aplikasi ini.
                  Di iOS, PWA dan tab browser punya penyimpanan terpisah — membuka
                  tab baru akan membaca storage yang salah dan hasilnya menyesatkan. */}

            </p>
          </div>
        </div>
      </div>
        {/* Modal premium: akun disuspend */}
        {showSuspendModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 animate-fade-in">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <div className="relative z-10 w-full max-w-sm rounded-[28px] border border-white/10 p-7 text-center animate-slide-up"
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
  );
}