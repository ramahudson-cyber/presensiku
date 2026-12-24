import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import {
  CheckCircle2, Loader2, ShieldAlert, Plus, Minus, Sunset
} from "lucide-react";
import LocationMap from "../../components/LocationMap";
import AttendanceResultSheet from "../../components/AttendanceResultSheet";
import AttendanceReadySheet from "../../components/AttendanceReadySheet";
import BottomSheet from "../../components/BottomSheet";
import GpsDisabledSheet from "../../components/GpsDisabledSheet";
import BottomNav from "../../components/BottomNav";
import { getCurrentPosition, isLocationDisabledError } from "../../services/geoService";
import { detectMockLocation, mockBlockMessage } from "../../services/mockLocationService";
import { readTimeSignals, setTimeAnchor, timeTamperMessage } from "../../services/timeGuardService";
import {
  savePendingCheckIn, getPendingCheckIn, clearPendingCheckIn,
  saveServerOffset, getEstimatedServerNow, getServerOffset,
} from "../../lib/offlineQueue";
import useOnlineStatus from "../../hooks/useOnlineStatus";
import { buildIntegritySignal, attachIntegrity, logSecurityEvent, fetchIntegrityVerdict } from "../../services/integrityService";
import { getPuskesmasLocation, getNearestLocation, verifyLocationServer } from "../../services/attendanceService";
import { runSupabaseRequest } from "../../lib/supabaseRequest";
import { getApprovedOvertimeSlots } from "../../services/overtimeService";
import { cancelCheckInReminder } from "../../services/pushNotificationService";
import { getMondayFirstDayOfWeek, getWitaDateKey, getWitaParts, isShiftEnded, isCheckInWindowOpen } from "../../lib/shiftTime";
import usePullToRefresh from "../../hooks/usePullToRefresh";
import PullToRefreshIndicator from "../../components/PullToRefreshIndicator";
import Skeleton from "../../components/Skeleton";
import OfflineNoticeDialog from "../../components/OfflineNoticeDialog";
import FaceVerifySheet from "../../components/FaceVerifySheet";
import { getSetting } from "../../lib/settings";
import { validateFieldReason, validateFieldCoords } from "../../lib/fieldAttendance";

const SHIFT_NAMES = { PG: "Pagi", SR: "Sore", SI: "Siang", ML: "Malam" };

function getDeviceInfoLite() {
  const ua = navigator.userAgent;
  let deviceName = "Unknown Device";
  let deviceOs = "Unknown";
  let deviceBrowser = "Unknown";

  if (/Windows/i.test(ua)) deviceOs = "Windows";
  else if (/Android/i.test(ua)) deviceOs = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) deviceOs = "iOS";
  else if (/Mac/i.test(ua)) deviceOs = "macOS";

  if (/Chrome/i.test(ua) && !/Edg|OPR/i.test(ua)) deviceBrowser = "Chrome";
  else if (/Firefox/i.test(ua)) deviceBrowser = "Firefox";
  else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) deviceBrowser = "Safari";
  else if (/Edg/i.test(ua)) deviceBrowser = "Edge";
  else if (/OPR|Opera/i.test(ua)) deviceBrowser = "Opera";

  if (/Android/i.test(ua)) {
    const m = ua.match(/Android;[^;]+;([^)]+)\)/);
    deviceName = m ? `Android ${m[1].trim()}` : "Android Device";
  } else if (/iPhone/i.test(ua)) deviceName = "iPhone";
  else if (/iPad/i.test(ua)) deviceName = "iPad";
  else deviceName = `${deviceOs} ${deviceBrowser}`;

	return deviceName;
}

function formatDistance(meters) {
  if (meters === null || meters === undefined) return "—";
  if (meters >= 1000) return (meters / 1000).toFixed(1) + " km";
  return Math.round(meters) + " m";
}

export default function AttendancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [todayAttendance, setTodayAttendance] = useState(null);
  const [todaySchedule, setTodaySchedule] = useState(null);
  const [shiftDefinition, setShiftDefinition] = useState(null);
  const [locationStatus, setLocationStatus] = useState("checking");
  const [distance, setDistance] = useState(null);
  const [currentCoords, setCurrentCoords] = useState(null);

  const [serverTime, setServerTime] = useState(null);
  // Antrean absen offline: true = ada absen tersimpan menunggu sinyal.
  const [offlineQueued, setOfflineQueued] = useState(() => !!getPendingCheckIn());
  const isOnline = useOnlineStatus();
  // Popup penjelasan saat halaman dibuka dalam keadaan offline. Ditampilkan
  // sekali per pemuatan (bukan berulang) agar tidak mengganggu.
  const [offlineNoticeOpen, setOfflineNoticeOpen] = useState(false);
  const offlineNoticeShownRef = useRef(false);
  // Apakah jam server pernah tersinkron (syarat absen offline).
  const [hasServerOffset, setHasServerOffset] = useState(() => getServerOffset() !== null);
  const [showCheckoutConfirm, setShowCheckoutConfirm] = useState(false);
  // Absen luar (Model 1): sheet form + alasan wajib saat di luar radius.
  const [fieldSheetOpen, setFieldSheetOpen] = useState(false);
  const [fieldReason, setFieldReason] = useState("");
  const [fieldError, setFieldError] = useState("");
  // Verifikasi wajah (opsional per instansi). Selama flag mati, state ini
  // tidak pernah dipakai sehingga alur absen lama berjalan apa adanya.
  const [faceGate, setFaceGate] = useState(null); // null | { mode, storedDesc }
  // Hasil verifikasi wajah yang menunggu ditulis setelah absen tersimpan.
  // Dipisah dari payload upsert supaya alur absen lama tidak berubah.
  const faceResultRef = useRef(null);
  const [serverOffset, setServerOffset] = useState(0);
  const [displayTime, setDisplayTime] = useState(new Date());

  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isFakeGPS, setIsFakeGPS] = useState(false);
  const [saving, setSaving] = useState(false);
  // Tahap proses absen saat ini ("Mengambil lokasi GPS..." dst). Ditampilkan
  // di layar supaya macet di HP bisa dilaporkan dengan tahap yang pasti.
  const [saveStage, setSaveStage] = useState("");
  // Hasil deteksi lokasi palsu terakhir dari latar belakang. Disimpan di ref
  // agar alur simpan tidak pernah menunggu deteksi native (di HP kelas bawah
  // panggilan itu bisa tertahan puluhan detik karena WebView sibuk).
  const mockCheckRef = useRef({ isMock: false, checkedAt: 0 });
  // Promise, bukan flag: caller yang await harus MENUNGGU deteksi yang sedang
  // berjalan, bukan menerima hasil basi saat refresh background kebetulan aktif.
  const mockCheckRunningRef = useRef(null);
  const refreshMockCheck = useCallback(async ({ force = false } = {}) => {
    const MOCK_MAX_AGE_MS = 120 * 1000;
    if (mockCheckRunningRef.current) return mockCheckRunningRef.current;
    if (!force && Date.now() - mockCheckRef.current.checkedAt < MOCK_MAX_AGE_MS)
      return mockCheckRef.current;
    mockCheckRunningRef.current = (async () => {
      try {
        const check = await detectMockLocation();
        mockCheckRef.current = { ...check, checkedAt: Date.now() };
        // Status di layar mengikuti hasil deteksi latar: begitu mock
        // terdeteksi (isMock), penanda "Fake GPS" langsung tampil — bukan
        // hanya saat tombol absen ditekan. Dua arah: mock dimatikan (isMock
        // false) harus melepas kunci, kalau tidak tombol absen tertahan.
        // Hasil gagal-cek (checkFailed/timedOut) tidak mengubah status.
        if (check && !check.checkFailed && !check.timedOut) {
          setIsFakeGPS(!!check.isMock);
        }
        return check;
      } catch {
        // Gagal deteksi bukan bukti aman; biarkan data lama (maks 2 menit).
        return mockCheckRef.current;
      } finally {
        mockCheckRunningRef.current = null;
      }
    })();
    return mockCheckRunningRef.current;
  }, []);
  // Detik berjalan selama menyimpan, untuk melaporkan macet dengan durasi.
  const [stageSeconds, setStageSeconds] = useState(0);
  useEffect(() => {
    if (!saving) { setStageSeconds(0); return; }
    const t = setInterval(() => setStageSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [saving]);
  // Watchdog: apa pun yang menggantung, tombol tidak boleh berputar selamanya.
  // runId mencegah proses lama (yang baru selesai setelah watchdog) menimpa
  // state proses baru yang dimulai pengguna.
  const saveWatchdogRef = useRef(null);
  const saveRunRef = useRef(0);
  const startSaveWatchdog = (runId) => {
    clearTimeout(saveWatchdogRef.current);
    saveWatchdogRef.current = setTimeout(() => {
      if (saveRunRef.current !== runId) return;
      setSaving(false);
      setSaveStage("");
      setError("Absen melebihi batas waktu. Periksa koneksi/GPS lalu coba lagi.");
    }, 45000);
  };
  const stopSaveWatchdog = () => clearTimeout(saveWatchdogRef.current);
  // M3: fetch awal status + jadwal hari ini (skeleton sampai keduanya selesai).
  const [initialLoading, setInitialLoading] = useState(true);
  // Definisi shift untuk baris absensi malam kemarin (lintas malam) —
  // dipakai menghitung batas absen pulang baris tersebut
  const [nightShiftDef, setNightShiftDef] = useState(null);
  // Jam selesai lembur APPROVED (HH:MM) untuk tanggal baris absensi ini.
  // Batas absen pulang diperpanjang bila ada lembur disetujui.
  const [overtimeSlots, setOvertimeSlots] = useState(null);
  const [deviceVisitorId, setDeviceVisitorId] = useState("");
  const [puskesmasLocation, setPuskesmasLocation] = useState({ latitude: -8.5697, longitude: 116.0821, radius_meter: 200, name: "Lokasi Absensi" });
  // Lokasi hasil pencocokan server (lokasi aktif terdekat dari posisi user)
  // — sumber nama card ungu & pin peta agar selalu mengikuti lokasi yang
  // benar-benar diverifikasi, bukan baris pertama alfabetis.
  const [matchedLocation, setMatchedLocation] = useState(null);
  const prevDistanceRef = useRef(null);
	  const zoomMapRef = useRef(null);
	  const DISTANCE_THRESHOLD = 5;
	  const [refreshing, setRefreshing] = useState(false);

  // Throttle pencatatan event keamanan: getLocation berjalan tiap 5 detik,
  // tanpa ini tabel attendance_security_events akan dibanjiri baris identik.
  const securityLogRef = useRef({});
  // Ref (bukan state) agar getLocation yang dipanggil interval 5 detik dari
  // effect deps [] tidak menangkap deviceVisitorId lama yang masih kosong.
  const deviceVisitorIdRef = useRef("");
  useEffect(() => { deviceVisitorIdRef.current = deviceVisitorId; }, [deviceVisitorId]);
  const logSecurityOnce = (key, cooldownMs, eventType, payload) => {
    const now = Date.now();
    if (now - (securityLogRef.current[key] || 0) < cooldownMs) return;
    securityLogRef.current[key] = now;
    logSecurityEvent(eventType, payload);
  };



  const [resultSheetOpen, setResultSheetOpen] = useState(false);
  const [resultType, setResultType] = useState("in");
  const [resultData, setResultData] = useState(null);
  const [showScheduleAlert, setShowScheduleAlert] = useState(false);
  // Sheet "Aktifkan Lokasi" — GPS/layanan lokasi HP mati saat absen
  const [gpsSheetOpen, setGpsSheetOpen] = useState(false);
  // Setelah user menekan "Nanti", jangan auto-buka lagi dari getLocation
  // interval 5 detik — sheet tetap muncul saat aksi eksplisit (absen/retry).
  const gpsSheetDismissedRef = useRef(false);

  const syncServerTime = async () => {
    try {
      const t0 = Date.now();
      const { data, error } = await supabase.rpc("get_server_time");
      const t1 = Date.now();
      if (error) throw error;
      const serverMs = new Date(data).getTime();
      const offset = serverMs - (t0 + (t1 - t0) / 2);
      setServerOffset(offset);
      setServerTime(new Date(serverMs));
      // Acuan deteksi manipulasi jam selama sesi (performance.now monotonic).
      setTimeAnchor(serverMs);
      // Persist agar absen offline memakai acuan jam server, bukan jam HP mentah.
      saveServerOffset(offset);
      setHasServerOffset(true);
    } catch (err) {
      console.error("Server time sync failed:", err);
    }
  };

  useEffect(() => {
    const t = setInterval(() => {
      setDisplayTime(new Date(Date.now() + serverOffset));
    }, 1000);
    return () => clearInterval(t);
  }, [serverOffset]);

  useEffect(() => {
    syncServerTime();
    getLocation();
    Promise.allSettled([fetchTodayAttendance(), fetchTodaySchedule()]).finally(() => setInitialLoading(false));
    getDeviceVisitorId();
    getPuskesmasLocation().then(loc => {
      if (loc) setPuskesmasLocation(loc);
    });
    const timeSync = setInterval(syncServerTime, 5 * 60 * 1000);
    // Deteksi lokasi palsu berjalan sendiri di latar belakang (tidak pernah
    // menahan tombol Absen). Deteksi ulang saat halaman kembali aktif.
    refreshMockCheck({ force: true });
    const mockCheckTimer = setInterval(() => refreshMockCheck({ force: true }), 60 * 1000);
    const onVisibleForMock = () => {
      if (document.visibilityState === "visible") refreshMockCheck({ force: true });
    };
    document.addEventListener("visibilitychange", onVisibleForMock);
    // Cek lokasi tiap 20 detik (dulu 5 detik). Setiap cek memanggil RPC
    // verifikasi ke Supabase — 5 detik berarti 720 request/jam per pegawai.
    // 20 detik tetap responsif tetapi memangkas 75% beban server.
    let locationCheck = setInterval(getLocation, 20 * 1000);

    // Hentikan polling saat aplikasi di latar belakang: dengan ribuan pegawai
    // yang membiarkan halaman presensi terbuka, polling "tak terlihat" adalah
    // pengganda egress terbesar. Cek lokasi sekali lagi saat kembali aktif.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        clearInterval(locationCheck);
        locationCheck = null;
      } else if (!locationCheck) {
        getLocation();
        locationCheck = setInterval(getLocation, 20 * 1000);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(timeSync);
      clearInterval(mockCheckTimer);
      if (locationCheck) clearInterval(locationCheck);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("visibilitychange", onVisibleForMock);
    };
  }, []);

  const getDeviceVisitorId = async () => {
    try {
      const FingerprintJS = (await import("@fingerprintjs/fingerprintjs")).default;
      const fp = await FingerprintJS.load();
      const result = await fp.get();
      setDeviceVisitorId(result.visitorId);
    } catch {
      setDeviceVisitorId("fallback-" + Date.now());
    }
  };

  const fetchTodayAttendance = async () => {
    try {
      const witaMs = Date.now() + serverOffset + (8 * 60 * 60 * 1000);
      const today = new Date(witaMs).toISOString().split("T")[0];
      const { data } = await supabase
        .from("attendance")
        // Kolom eksplisit: location_in/location_out tetap diambil karena
        // dipakai AttendanceResultSheet; client_integrity & device_* tidak.
        .select("id, date, clock_in_time, clock_out_time, attendance_status, is_late, late_minutes, shift_code, notes, location_in, location_out, is_field_attendance, field_reason, field_review_status")
        .eq("user_id", user.id)
        .eq("date", today)
        .maybeSingle();

      // Shift malam lintas malam: setelah tengah malam baris absensi hari
      // ini belum ada, tapi baris KEMARIN masih menunggu absen pulang
      // (clock_in terisi, clock_out kosong) — pakai baris itu agar tombol
      // "Absen Pulang" tetap tersedia sampai shift benar-benar selesai.
      let row = data;
      if (!row) {
        const yesterday = new Date(new Date(witaMs).getTime() - 86400000).toISOString().split("T")[0];
        const { data: openNight } = await supabase
          .from("attendance")
          .select("id, date, clock_in_time, clock_out_time, attendance_status, is_late, late_minutes, shift_code, notes, location_in, location_out, is_field_attendance, field_reason, field_review_status")
          .eq("user_id", user.id)
          .eq("date", yesterday)
          .not("clock_in_time", "is", null)
          .is("clock_out_time", null)
          .maybeSingle();
        if (openNight) {
          const dow = (new Date(yesterday + "T00:00:00").getDay() + 6) % 7;
          const { data: def } = await supabase
            .from("shift_schedules")
            .select("start_time, end_time, crosses_midnight")
            .eq("shift_code", openNight.shift_code)
            .eq("day_of_week", dow)
            .maybeSingle();
          if (def?.crosses_midnight) {
            row = openNight;
            setNightShiftDef({ start_time: def.start_time, end_time: def.end_time, crosses_midnight: true });
          }
        }
      }

      if (!row) setNightShiftDef(null);
      setTodayAttendance(row);

      // Lembur DISETUJUI memperpanjang batas absen pulang (jam selesai lembur
      // + 1 jam). Lookup memakai row.date — bukan tanggal WITA hari ini —
      // karena baris shift malam kemarin bertanggal kemarin.
      if (row?.date) {
        try {
          setOvertimeSlots(await getApprovedOvertimeSlots(user.id, row.date));
        } catch {
          setOvertimeSlots(null);
        }
      } else {
        setOvertimeSlots(null);
      }
    } catch (e) { console.error(e); }
  };

  const fetchTodaySchedule = async () => {
    try {
      const witaMs = Date.now() + serverOffset + (8 * 60 * 60 * 1000);
      const witaDate = new Date(witaMs);
      const today = witaDate.toISOString().split("T")[0];

      const { data: sched } = await supabase
        .from("employee_schedules")
        .select("shift_code")
        .eq("user_id", user.id)
        .eq("date", today)
        .maybeSingle();

      if (sched) {
        // limit(1): tabel shifts boleh punya baris duplikat per kode —
        // .single() akan error "multiple rows" dan nama jatuh ke kode mentah.
        const { data: shiftInfo } = await supabase
          .from("shifts")
          .select("name")
          .eq("code", sched.shift_code)
          .limit(1)
          .maybeSingle();
        const dayOfWeek = getMondayFirstDayOfWeek(today);
        const { data: definition } = await supabase
          .from("shift_schedules")
          .select("shift_code, day_of_week, start_time, end_time, crosses_midnight, is_working_day")
          .eq("shift_code", sched.shift_code)
          .eq("day_of_week", dayOfWeek)
          .maybeSingle();
        setShiftDefinition(definition || null);
        setTodaySchedule({ code: sched.shift_code, name: shiftInfo?.name || sched.shift_code });
      } else {
        // Tanpa jadwal: reset juga shiftDefinition. Kalau tidak, nilai dari
        // render sebelumnya bisa tertinggal dan dipakai menghitung deadline.
        setShiftDefinition(null);
        setTodaySchedule(null);
      }
    } catch (e) { console.error(e); }
  };

  // Tarik ke bawah di halaman absen = segarkan status absensi & jadwal hari ini
  const refreshAttendanceData = async () => {
    await Promise.all([fetchTodayAttendance(), fetchTodaySchedule()]);
  };
  const { pullDistance, isRefreshing } = usePullToRefresh(refreshAttendanceData);

  const getLocation = async () => {
    setLocationStatus("checking");
    // Jangan reset isFakeGPS di sini: flag ini diisi deteksi mock latar
    // (refreshMockCheck). Mereset tiap poll 20 dtk membuat status "Fake GPS"
    // yang baru terdeteksi langsung hilang dari layar.
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 5000);
    try {
      const loc = await getCurrentPosition();
      setCurrentCoords(loc);

      const isFake = (loc.accuracy < 3) && (loc.altitude === null || loc.altitude === 0);
      if (isFake) {
        setIsFakeGPS(true);
        setLocationStatus("invalid");
        logSecurityOnce("fake-local", 5 * 60 * 1000, "FAKE_LOCATION_REJECTED", {
          severity: "warning",
          location: { ...loc, device_visitor_id: deviceVisitorIdRef.current },
          violations: ["fake_gps_heuristic"],
        });
        setRefreshing(false);
        return;
      }

      const serverResult = await verifyLocationServer(loc.latitude, loc.longitude, loc.accuracy);
      if (serverResult) {
        // Nama & titik lokasi dari server = lokasi aktif terdekat dari posisi
        // user (bukan baris pertama alfabetis) — card ungu & pin peta ikut ini.
        if (serverResult.location_id) {
          setMatchedLocation(prev => prev?.id === serverResult.location_id ? prev : {
            id: serverResult.location_id,
            name: serverResult.location_name,
            latitude: parseFloat(serverResult.location_latitude),
            longitude: parseFloat(serverResult.location_longitude),
            radius_meter: serverResult.radius_meter,
          });
        }
        if (!serverResult.valid) {
          if (serverResult.suspicious_accuracy) {
            setIsFakeGPS(true);
            // Kasus "Akurasi GPS mencurigakan (1.0m)": sebelumnya hanya error
            // di layar pegawai. Dicatat agar admin bisa menindaklanjuti.
            logSecurityOnce("suspicious-accuracy", 5 * 60 * 1000, "SUSPICIOUS_ACCURACY", {
              severity: "warning",
              location: {
                ...loc,
                accuracy: loc.accuracy ?? serverResult.accuracy ?? null,
                device_visitor_id: deviceVisitorIdRef.current,
              },
              violations: ["suspicious_accuracy"],
            });
          }
          setLocationStatus("invalid");
          setDistance(serverResult.distance);
          setError(serverResult.error);
          setRefreshing(false);
          return;
        }
        setDistance(serverResult.distance);
        setLocationStatus("valid");
        setError("");
      } else {
        // Fallback offline/server-gagal: nilai terhadap lokasi aktif TERDEKAT
        // (bukan baris pertama alfabetis) agar label & status tidak selalu Puskesmas.
        const { location: nearest, distance: dist } = await getNearestLocation(loc.latitude, loc.longitude);
        setMatchedLocation(prev => prev?.id === nearest.id ? prev : nearest);
        const rounded = Math.round(dist);
        prevDistanceRef.current = rounded;
        setDistance(rounded);
        const isValid = rounded <= (nearest.radius_meter || 200);
        setLocationStatus(isValid ? "valid" : "invalid");
        if (isValid) setError("");
      }
    } catch (err) {
      setLocationStatus("error");
      // GPS/layanan lokasi mati → tawarkan sheet "Aktifkan Lokasi"
      // (auto saja; jika user sudah menekan "Nanti", jangan nagging)
      if (isLocationDisabledError(err) && !gpsSheetDismissedRef.current) setGpsSheetOpen(true);
    }
    setRefreshing(false);
  };

  // Sheet "Aktifkan Lokasi" → Coba Lagi: tutup sheet & ulangi pengambilan
  // lokasi (fungsi yang sama dengan auto-load saat mount).
  const handleGpsRetry = () => {
    gpsSheetDismissedRef.current = false;
    setGpsSheetOpen(false);
    getLocation();
  };

  const getTodayScheduleInfo = async (witaDate, userId) => {
    const today = witaDate.toISOString().split("T")[0];
    const { data } = await runSupabaseRequest((signal) => supabase
      .from("employee_schedules")
      .select("shift_code")
      .eq("user_id", userId)
      .eq("date", today)
      .maybeSingle()
      .abortSignal(signal));
    return data;
  };

  const getShiftSchedule = async (shiftCode, dayOfWeek) => {
    const { data } = await runSupabaseRequest((signal) => supabase
      .from("shift_schedules")
      .select("start_time, latest_check_in, crosses_midnight, is_working_day")
      .eq("shift_code", shiftCode)
      .eq("day_of_week", dayOfWeek)
      .single()
      .abortSignal(signal));
    return data;
  };

  const validateLocationOnServer = async (latitude, longitude, accuracy) => {
  const result = await verifyLocationServer(latitude, longitude, accuracy);
  if (!result) return { valid: false, error: "Gagal validasi server. Coba lagi." };
  return result;
};

  const isAlphaLocked = todayAttendance?.attendance_status === "alpha"
    || (!todayAttendance && shiftDefinition && serverTime && isShiftEnded(
      getWitaDateKey(serverTime),
      shiftDefinition,
      serverTime
    ));

  // Jendela waktu absen masuk: tombol terkunci sampai 15 menit sebelum jam
  // shift (server tetap menegakkan lewat guard — defense in depth).
  // shiftDefinition null (lembur hari libur / tanpa jadwal) → gerbang terbuka,
  // karena tidak ada jam shift yang bisa dijadikan acuan.
  const checkInGate = todayAttendance
    ? { open: true, minutesUntil: 0 }
    : isCheckInWindowOpen(shiftDefinition, serverTime || new Date(), 15);
  const gateOpensAt = (() => {
    if (checkInGate.open || !shiftDefinition?.start_time) return null;
    const match = String(shiftDefinition.start_time).match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const total = Number(match[1]) * 60 + Number(match[2]) - 15;
    const hh = String(Math.floor(((total % 1440) + 1440) % 1440 / 60)).padStart(2, "0");
    const mm = String(((total % 60) + 60) % 60).padStart(2, "0");
    return `${hh}.${mm}`;
  })();

  // Hari ini teratasi via sanggahan disetujui (record 'hadir' tanpa jam,
  // penanda notes dari RPC review_sanggahan) — absen tidak diperlukan/tertutup.
  const isSanggahCorrected = !!todayAttendance
    && !todayAttendance?.clock_in_time
    && (todayAttendance?.notes || "").toLowerCase().includes("dikoreksi via sanggahan");

  // Baris absen luar yang belum pulang: pulang tidak diblokir hanya karena
  // di luar radius (GPS pulang tetap dicatat & wajah diverifikasi).
  // Didefinisikan di sini (sebelum sheetBlockedReason) karena dipakai di sana.
  const isFieldCheckout = !!todayAttendance && !todayAttendance.clock_out_time
    && todayAttendance.attendance_status !== "izin"
    && todayAttendance.attendance_status !== "sakit"
    && !isSanggahCorrected
    && todayAttendance.is_field_attendance === true;

  // Opsi absen luar: di luar semua lokasi admin, tapi jendela absen terbuka
  // dan bukan fake GPS — jalan buntu diganti tombol "Absen dari Lokasi Lain".
  const showFieldOption = !todayAttendance && locationStatus === "invalid"
    && !isFakeGPS && checkInGate.open && !isAlphaLocked && !!serverTime;

  // ── Batas absen pulang 1 jam + kompensasi telat ──
  // endAt = jam selesai shift (baris malam kemarin: besok pagi);
  // deadline = endAt + 1 jam; target kompensasi = endAt + menit telat.
  const activeCheckoutDef = todayAttendance?.date === (serverTime ? getWitaDateKey(serverTime) : "")
    ? shiftDefinition
    : nightShiftDef;
  const endAtMs = (() => {
    if (!todayAttendance || !activeCheckoutDef?.end_time || !todayAttendance.date) return null;
    const dParts = String(todayAttendance.date).split("-").map(Number);
    const m = String(activeCheckoutDef.end_time).match(/^(\d{1,2}):(\d{2})/);
    if (!m || dParts.length !== 3) return null;
    let ms = Date.UTC(dParts[0], dParts[1] - 1, dParts[2], Number(m[1]), Number(m[2])) - 8 * 3600 * 1000;
    const st = String(activeCheckoutDef.start_time || "").match(/^(\d{1,2}):(\d{2})/);
    if (activeCheckoutDef.crosses_midnight && st) {
      const startMin = Number(st[1]) * 60 + Number(st[2]);
      if ((Number(m[1]) * 60 + Number(m[2])) <= startMin) ms += 86400000;
    }
    return ms;
  })();
  // Lembur disetujui memperpanjang batas pulang: deadline = jam selesai lembur
  // + 1 jam, bila lebih lambat dari deadline shift. Server menegakkan aturan
  // yang sama lewat effective_checkout_deadline() dan (untuk baris tanpa
  // jadwal) lewat cabang OLD.shift_code IS NULL di guard.
  //   plain = slot sehari (end > start); pada shift malam, slot yang selesai
  //           sebelum jam mulai shift terjadi setelah tengah malam → +1 hari;
  //   cross = slot lintas tengah malam (end <= start) → selalu selesai besok.
  const overtimeEndAtMs = (() => {
    if (!overtimeSlots || !todayAttendance?.date) return null;
    const dParts = String(todayAttendance.date).split("-").map(Number);
    if (dParts.length !== 3) return null;
    const toMs = (hhmm) => {
      const m = String(hhmm).match(/^(\d{1,2}):(\d{2})/);
      if (!m) return null;
      return Date.UTC(dParts[0], dParts[1] - 1, dParts[2], Number(m[1]), Number(m[2])) - 8 * 3600 * 1000;
    };
    const st = String(activeCheckoutDef?.start_time || "").match(/^(\d{1,2}):(\d{2})/);
    const startMin = st ? Number(st[1]) * 60 + Number(st[2]) : null;

    let plainMs = null;
    if (overtimeSlots.plain) {
      plainMs = toMs(overtimeSlots.plain);
      const pm = String(overtimeSlots.plain).match(/^(\d{1,2}):(\d{2})/);
      if (plainMs !== null && activeCheckoutDef?.crosses_midnight && st && pm
        && (Number(pm[1]) * 60 + Number(pm[2])) <= startMin) {
        plainMs += 86400000;
      }
    }
    let crossMs = null;
    if (overtimeSlots.cross) {
      crossMs = toMs(overtimeSlots.cross);
      if (crossMs !== null) crossMs += 86400000;
    }
    if (plainMs === null && crossMs === null) return null;
    if (plainMs === null) return crossMs;
    if (crossMs === null) return plainMs;
    return Math.max(plainMs, crossMs);
  })();
  // Absensi lembur tanpa jadwal (shiftDefinition null): deadline sepenuhnya
  // dari slot lembur, sebab tidak ada jam selesai shift sebagai dasar.
  const effectiveEndAtMs = (endAtMs !== null && overtimeEndAtMs !== null)
    ? Math.max(endAtMs, overtimeEndAtMs)
    : (overtimeEndAtMs ?? endAtMs);
  const effectiveCheckoutDeadlineMs = effectiveEndAtMs !== null
    ? effectiveEndAtMs + 3600000
    : null;
  const checkoutLateBlocked = effectiveCheckoutDeadlineMs !== null
    && !!serverTime
    && serverTime.getTime() > effectiveCheckoutDeadlineMs;
  const overtimeExtendsDeadline = overtimeEndAtMs !== null
    && endAtMs !== null
    && overtimeEndAtMs > endAtMs;
  const makeupTargetMs = (endAtMs !== null && todayAttendance?.is_late)
    ? endAtMs + (todayAttendance.late_minutes || 0) * 60000
    : null;
  const fmtJamTitik = (ms) => ms == null ? "-" : new Date(ms).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar" });

  // ── Data panel kesiapan absen ──
  // Semua nilai diturunkan dari state yang sudah diambil dari Supabase
  // (employee_schedules, shift_schedules, shifts, attendance, overtime_requests)
  // dan dari verifikasi lokasi server — tidak ada angka contoh.
  // syncTimeStr dideklarasikan di sini karena dipakai blok di bawah dan
  // kartu jam; const bersifat temporal-dead-zone, dan dulu sempat dipakai
  // sebelum deklarasinya sehingga halaman gagal render.
  const syncTimeStr = serverTime ? serverTime.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Makassar" }) : null;
  const shiftLabel = todaySchedule
    ? `${todaySchedule.name || SHIFT_NAMES[todaySchedule.code] || todaySchedule.code}`
    : "";
  // "07.30 – 11.00" dari shift_schedules hari ini (HH:MM:SS → HH.MM)
  const hhmm = (t) => {
    const m = String(t || "").match(/^(\d{1,2}):(\d{2})/);
    return m ? `${m[1].padStart(2, "0")}.${m[2]}` : null;
  };
  const shiftStartStr = hhmm(shiftDefinition?.start_time);
  const shiftEndStr = hhmm(shiftDefinition?.end_time);
  const shiftRangeStr = shiftStartStr && shiftEndStr ? `${shiftStartStr} – ${shiftEndStr}` : null;

  // Sisa waktu sampai jendela absen tutup = jam selesai shift hari ini.
  // Dihitung dari selisih waktu server (bukan jam perangkat) agar konsisten
  // dengan guard yang menolak absen lewat jam selesai.
  const windowRemainingStr = (() => {
    if (!serverTime || !shiftDefinition?.end_time) return null;
    const m = String(shiftDefinition.end_time).match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const p = getWitaParts(serverTime);
    if (!p) return null;
    const endMin = Number(m[1]) * 60 + Number(m[2]);
    const nowMin = p.hour * 60 + p.minute;
    let diff = endMin - nowMin;
    // Shift lintas malam: jam selesai lebih kecil dari jam sekarang → besok
    if (shiftDefinition.crosses_midnight && diff < 0) diff += 1440;
    if (diff <= 0) return null;
    const h = Math.floor(diff / 60);
    const mi = diff % 60;
    return h > 0 ? `${h} j ${mi} m` : `${mi} m`;
  })();

  const locName = matchedLocation?.name || puskesmasLocation.name || "Lokasi presensi";
  const radiusM = matchedLocation?.radius_meter ?? puskesmasLocation.radius_meter ?? null;
  const accuracyM = currentCoords?.accuracy != null ? Math.round(currentCoords.accuracy) : null;
  const withinRadius = locationStatus === "valid";

  // Satu alasan saja yang ditampilkan (yang paling menghalangi lebih dulu),
  // supaya pegawai tidak menebak dari beberapa pesan sekaligus.
  const sheetBlockedReason = (() => {
    if (isFakeGPS) return "Terdeteksi lokasi palsu atau akurasi GPS mencurigakan. Matikan aplikasi fake GPS lalu coba lagi.";
    if (!serverTime) return "Menunggu sinkronisasi jam server. Tombol aktif setelah waktu server terbaca.";
    if (isAlphaLocked) return "Absensi ditutup karena jadwal hari ini sudah berstatus Alpha.";
    if (locationStatus === "error") return "Lokasi belum terbaca. Aktifkan GPS lalu muat ulang halaman.";
    if (locationStatus === "invalid" && !isFieldCheckout) {
      if (showFieldOption) return "Anda di luar radius lokasi presensi. Gunakan tombol \"Absen dari Lokasi Lain\" di atas untuk tetap absen.";
      return `Anda di luar radius ${radiusM ? radiusM + " m" : ""} dari ${locName}. Mendekat ke titik absensi untuk mengaktifkan tombol.`;
    }
    if (!todayAttendance && !shiftDefinition) return "Tidak ada jadwal shift hari ini.";
    if (!checkInGate.open) return `Waktu absen belum dibuka. Tombol aktif pukul ${gateOpensAt} Wita (${checkInGate.minutesUntil} menit lagi).`;
    if (checkoutLateBlocked) return "Batas absen pulang sudah lewat, sehingga absen pulang tidak bisa dicatat lagi.";
    if (locationStatus === "checking" && !todayAttendance) return "Memverifikasi posisi Anda ke server…";
    return "";
  })();

  const isCheckoutMode = !!todayAttendance && !todayAttendance.clock_out_time
    && todayAttendance.attendance_status !== "izin"
    && todayAttendance.attendance_status !== "sakit"
    && !isSanggahCorrected;

  // Hari yang sudah tuntas (izin/sakit/koreksi sanggahan/sudah absen pulang)
  // tidak menampilkan panel absen — kartu statusnya sudah menjelaskan.
  const hideReadySheet = !!todayAttendance && (
    todayAttendance.attendance_status === "izin"
    || todayAttendance.attendance_status === "sakit"
    || isSanggahCorrected
    || !!todayAttendance.clock_out_time
  );

  const sheetRows = (() => {
    if (isCheckoutMode) {
      return [
        {
          icon: "clock", label: "Waktu masuk", mono: true,
          value: todayAttendance.clock_in_time ? fmtJamTitik(new Date(todayAttendance.clock_in_time).getTime()) + " Wita" : "—",
          badge: todayAttendance.is_late ? `Telat ${todayAttendance.late_minutes || 0} mnt` : "Tepat waktu",
          badgeTone: todayAttendance.is_late ? "amber" : "green",
        },
        {
          icon: "pin", label: "Lokasi & jarak",
          value: locName,
          badge: distance != null
            ? `${formatDistance(distance)} · ${withinRadius ? "dalam" : "luar"} radius ${radiusM != null ? radiusM + " m" : ""}`.trim()
            : undefined,
          badgeTone: withinRadius ? "green" : "red",
        },
        effectiveCheckoutDeadlineMs !== null
          ? {
              icon: "timer", label: "Batas absen pulang", mono: true,
              value: `${fmtJamTitik(effectiveCheckoutDeadlineMs)} Wita`,
              badge: overtimeExtendsDeadline ? "diperpanjang lembur" : "1 jam setelah shift",
              badgeTone: overtimeExtendsDeadline ? "amber" : "neutral",
            }
          : { icon: "clock", label: "Shift", value: shiftLabel || "Tanpa jadwal" },
        makeupTargetMs != null
          ? { icon: "timer", label: "Pulang minimal", mono: true, value: `${fmtJamTitik(makeupTargetMs)} Wita`, badge: `hapus telat ${todayAttendance.late_minutes || 0} mnt`, badgeTone: "amber" }
          : null,
      ].filter(Boolean);
    }
    return [
      {
        icon: "pin", label: "Lokasi & jarak",
        value: locName,
        badge: distance != null
            ? `${formatDistance(distance)} · ${withinRadius ? "dalam" : "luar"} radius ${radiusM != null ? radiusM + " m" : ""}`.trim()
            : undefined,
        badgeTone: withinRadius ? "green" : "red",
      },
      shiftRangeStr
        ? { icon: "clock", label: "Jam shift hari ini", mono: true, value: `${shiftRangeStr} Wita`, badge: shiftLabel, badgeTone: "neutral" }
        : { icon: "clock", label: "Shift hari ini", value: shiftLabel || "Tanpa jadwal" },
      effectiveCheckoutDeadlineMs !== null
        ? {
            icon: "timer", label: "Batas absen pulang", mono: true,
            value: `${fmtJamTitik(effectiveCheckoutDeadlineMs)} Wita`,
            badge: overtimeExtendsDeadline ? "diperpanjang lembur" : "1 jam setelah shift",
            badgeTone: overtimeExtendsDeadline ? "amber" : "neutral",
          }
        : null,
    ].filter(Boolean);
  })();

  const sheetDetail = (() => {
    const out = [];
    // Radius TIDAK diulang di sini: baris "Lokasi & jarak" sudah menampilkan
    // "42 m / 200 m", jadi menyebut radius lagi hanya mengulang fakta yang sama.
    if (accuracyM != null) out.push({ label: "Akurasi GPS", value: `±${accuracyM} m`, mono: true });
    if (shiftDefinition?.start_time) {
      const startM = String(shiftDefinition.start_time).match(/^(\d{1,2}):(\d{2})/);
      if (startM) {
        const total = Number(startM[1]) * 60 + Number(startM[2]) - 15;
        const hh = String(Math.floor((((total % 1440) + 1440) % 1440) / 60)).padStart(2, "0");
        const mm = String(((total % 60) + 60) % 60).padStart(2, "0");
        out.push({ label: "Jendela absen", value: `${hh}.${mm} – ${shiftEndStr || "—"}`, mono: true });
      }
    }
    out.push({ label: "Toleransi telat", value: "0 menit", mono: true });
    if (shiftLabel) out.push({ label: "Shift", value: `${shiftLabel} · ${todaySchedule?.code || ""}`.trim() });
    if (todayAttendance?.shift_code) out.push({ label: "Kode shift tercatat", value: todayAttendance.shift_code, mono: true });
    if (todayAttendance?.schedule_match === false) out.push({ label: "Kecocokan jadwal", value: "Tidak cocok", mono: false });
    // "Sinkron server" sengaja tidak dicantumkan: kartu jam di atas sudah
    // menampilkannya, jadi mengulang di sini hanya menambah baris tanpa
    // informasi baru.
    return out;
  })();

  const sheetTitle = (() => {
    if (todayAttendance?.clock_out_time) return "Absensi hari ini selesai";
    if (isCheckoutMode) return "Siap absen pulang";
    // Urutan cek mengikuti tingkat penghalang: status hari ini lebih final
    // daripada masalah lokasi, jadi judul tidak boleh berbunyi "Siap absen"
    // saat absen sudah ditutup (alpha) atau belum dibuka.
    if (isAlphaLocked) return "Absen masuk ditutup";
    if (checkoutLateBlocked) return "Batas absen lewat";
    if (!serverTime) return "Menyiapkan presensi";
    if (isFakeGPS || locationStatus === "invalid") return "Lokasi belum valid";
    if (locationStatus === "error") return "Lokasi belum terbaca";
    if (!todayAttendance && !shiftDefinition) return "Belum ada jadwal hari ini";
    if (!checkInGate.open) return "Absen belum dibuka";
    return "Siap absen masuk";
  })();

  const sheetSubtitle = (() => {
    if (isCheckoutMode) {
      const inTime = todayAttendance?.clock_in_time ? fmtJamTitik(new Date(todayAttendance.clock_in_time).getTime()) : null;
      return inTime ? <>Masuk <b>{inTime}</b> · {shiftLabel || "Tanpa jadwal"}</> : <>{shiftLabel || "Tanpa jadwal"}</>;
    }
    if (todaySchedule && shiftRangeStr) {
      return <><b>{shiftLabel}</b> · {shiftRangeStr} Wita</>;
    }
    if (todayAttendance?.shift_code) return <>Shift {SHIFT_NAMES[todayAttendance.shift_code] || todayAttendance.shift_code}</>;
    return <>Belum ada jadwal untuk hari ini</>;
  })();

  const sheetWindowLabel = (() => {
    if (isCheckoutMode) {
      return effectiveCheckoutDeadlineMs !== null
        ? `Ditutup pukul ${fmtJamTitik(effectiveCheckoutDeadlineMs)} Wita`
        : null;
    }
    if (shiftDefinition?.end_time) return `Ditutup pukul ${shiftEndStr} Wita`;
    return null;
  })();

  // Kirim antrean absen offline. Dipanggil otomatis saat sinyal kembali,
  // dan saat halaman dibuka. Server tetap yang memutuskan (batas 24 jam,
  // jendela shift, radius, integritas waktu).
  const userId = user?.id;
  const flushOfflineQueue = useCallback(async () => {
    const queued = getPendingCheckIn();
    if (!queued || !userId) return;

    try {
      const payload = {
        user_id: userId,
        date: queued.date,
        clock_in_time: queued.recorded_at,
        clock_out_time: null,
        location_in: {
          latitude: queued.latitude,
          longitude: queued.longitude,
          accuracy: queued.accuracy,
          altitude: queued.altitude,
          distance_from_puskesmas: queued.distance_from_puskesmas,
          device_visitor_id: queued.device_visitor_id,
          offline_recorded: true,
        },
        location_out: null,
        selfie_in_url: null,
        selfie_out_url: null,
        attendance_status: "hadir",
        shift_code: queued.shift_code,
        is_late: false,
        late_minutes: 0,
        schedule_match: true,
        recorded_at: queued.recorded_at,
        offline_recorded: true,
      };

      const { data, error } = await supabase
        .from("attendance")
        .upsert(payload, { onConflict: "user_id,date" })
        .select()
        .single();

      if (error) throw error;

      clearPendingCheckIn();
      setOfflineQueued(false);
      setTodayAttendance(data);
      toast.success("Absen offline terkirim dan tercatat.", { position: "bottom-center" });
      cancelCheckInReminder(new Date(data.clock_in_time), data.shift_code || "OT").catch(() => {});
    } catch (err) {
      // Ditolak server (bukan masalah jaringan) → jangan menggantung selamanya.
      const msg = err?.message || "";
      const isNetwork = /fetch|network|timeout|Failed to fetch/i.test(msg);
      if (!isNetwork) {
        clearPendingCheckIn();
        setOfflineQueued(false);
        toast.error("Absen offline tidak dapat diterima: " + msg, {
          position: "bottom-center", autoClose: 9000,
        });
      }
      // Bila masih masalah jaringan: biarkan di antrean, coba lagi nanti.
    }
  }, [userId]);

  // Kirim ulang saat sinyal kembali.
  useEffect(() => {
    if (isOnline && offlineQueued) {
      flushOfflineQueue();
    }
  }, [isOnline, offlineQueued, flushOfflineQueue]);

  // Popup "Sedang Offline" saat halaman dibuka tanpa koneksi.
  // Hanya sekali per pemuatan; menutup dengan "Mengerti" tidak memunculkannya lagi.
  useEffect(() => {
    if (!isOnline && !offlineNoticeShownRef.current) {
      offlineNoticeShownRef.current = true;
      setOfflineNoticeOpen(true);
    }
  }, [isOnline]);

  // Tulis hasil verifikasi wajah SETELAH absen tersimpan. Best-effort:
  // kegagalan di sini tidak boleh membatalkan absen yang sudah sah.
  // Dipisah dari payload upsert supaya alur absen lama tidak berubah.
  const persistFaceResult = async (userId) => {
    const r = faceResultRef.current;
    if (!r) return;
    faceResultRef.current = null;
    try {
      await supabase
        .from("attendance")
        .update({
          face_verified: r.match,
          face_distance: r.distance,
          face_fail_reason: r.reason || null,
        })
        .eq("user_id", userId)
        .eq("date", getWitaDateKey());
    } catch { /* best-effort */ }
  };

  // ── Gerbang verifikasi wajah ─────────────────────────────────────────────
  // Satu pemeriksaan di DEPAN alur absen. Bila fitur dimatikan (default),
  // fungsi ini langsung meloloskan dan alur lama berjalan apa adanya —
  // tidak ada validasi lama yang dibedah.
  const passFaceGate = async (mode) => {
    let enabled = false;
    try {
      enabled = (await getSetting("face_recognition_enabled", "false")) === "true";
    } catch {
      enabled = false; // ragu = jangan halangi absen
    }
    if (!enabled) return true;

    // Absen offline tidak mungkin memverifikasi wajah (butuh kamera + model);
    // jangan sampai fitur ini mematikan kemampuan absen tanpa sinyal.
    if (!isOnline) return true;

    let storedDesc = null;
    try {
      const { data } = await supabase
        .from("face_enrollments")
        .select("descriptor")
        .eq("user_id", user.id)
        .maybeSingle();
      storedDesc = data?.descriptor || null;
    } catch {
      return true; // gagal baca data wajah ≠ alasan menolak absen
    }

    if (!storedDesc) {
      setError("Daftarkan wajah Anda dulu di menu Profil → Daftar Wajah.");
      navigate("/employee/face-enrollment");
      return false;
    }

    // Tunggu verifikasi lewat sheet.
    return new Promise((resolve) => {
      setFaceGate({
        mode,
        storedDesc,
        resolve,
      });
    });
  };

  // Absen luar (isField): lewati validasi radius server — GPS + alasan
  // dicatat sebagai bukti dan masuk antrean review admin (pending).
  // Perhitungan telat/status hadir tetap sama seperti absen biasa.
  const handleCheckIn = async ({ isField = false, fieldReason: reason = "", onFieldSuccess } = {}) => {
    // Kunci di awal: tanpa ini tap berulang memulai beberapa alur paralel
    // (wajah, GPS, simpan) dan tombol tampak hanya berputar.
    if (saving) return;
    setError("");
    setSuccessMsg("");
    if (isAlphaLocked) {
      setError("Absensi ditutup. Jadwal hari ini sudah berstatus Alpha.");
      return;
    }
    if (isField) {
      const reasonErr = validateFieldReason(reason);
      if (reasonErr) { setFieldError(reasonErr); return; }
    }
    // Gerbang wajah: dijalankan di DEPAN, sebelum validasi & penyimpanan lama.
    // Kalau flag mati, fungsi ini langsung meloloskan tanpa efek samping.
    if (!(await passFaceGate("checkin"))) return;
    const runId = ++saveRunRef.current;
    setSaving(true);
    startSaveWatchdog(runId);
    try {
      // Posisi segar diambil DULU: deteksi mock membaca fix yang benar-benar
      // diterima aplikasi, jadi fix mock yang baru masuk harus sudah ada.
      setSaveStage("Mengambil lokasi GPS...");
      const freshLoc = await getCurrentPosition();
      setSaveStage("Memeriksa lokasi palsu...");
      // Tunggu deteksi segar: alur lama memakai hasil background (maks. 2 menit
      // basi) tanpa di-await, sehingga mock yang baru diaktifkan lolos absen.
      // Plugin native dijamin menjawab <=5 dtk (watchdog MockLocationPlugin).
      const mockCheck = await refreshMockCheck({ force: true });
      setSaveStage("Memeriksa integritas perangkat...");
      const integrityVerdict = await fetchIntegrityVerdict();
      const integritySignal = buildIntegritySignal(mockCheck, { deviceVisitorId, integrityVerdict });
      if (mockCheck.isMock) {
        setIsFakeGPS(true);
        setError(mockBlockMessage(mockCheck));
        // Catat percobaan (server akan menolak insert; event terpisah agar terekam).
        // Sertakan koordinat terakhir yang diketahui agar kolom lat/lng/accuracy terisi.
        logSecurityEvent("MOCK_REJECTED", {
          severity: mockCheck.emulator ? "critical" : "warning",
          location: { ...integritySignal, ...freshLoc },
          violations: mockCheck.emulator ? ["emulator"] : ["mock_location"],
        });
        setSaving(false);
        return;
      }
      if (mockCheck.needsUpdate) {
        setIsFakeGPS(true);
        setError("Aplikasi e-Hadir Anda perlu diperbarui untuk melanjutkan absen. Silakan update ke versi terbaru.");
        logSecurityOnce("app-integrity", 5 * 60 * 1000, "APP_INTEGRITY_MISSING", {
          severity: "warning",
          location: { ...integritySignal, ...(currentCoords || {}) },
          violations: ["plugin_missing"],
        });
        setSaving(false);
        return;
      }

      // Integritas waktu perangkat: deteksi jam HP dimundurkan/dimajukan.
      // Sinyal juga dikirim ke server (server = otoritas akhir); pemeriksaan
      // di sini hanya agar pegawai dapat pesan cepat tanpa round-trip.
      setSaveStage("Memeriksa jam perangkat...");
      const timeSignals = await readTimeSignals();
      if (timeSignals.needsUpdate) {
        setIsFakeGPS(true);
        setError(timeTamperMessage(timeSignals));
        logSecurityOnce("time-guard-missing", 5 * 60 * 1000, "TIME_CHECK_PLUGIN_MISSING", {
          severity: "warning",
          location: { ...(currentCoords || {}), ...timeSignals.signal },
          violations: ["plugin_missing"],
        });
        setSaving(false);
        return;
      }
      if (timeSignals.checkFailed) {
        // Timeout sesaat bukan pelanggaran: jangan blokir absen, cukup catat.
        // Eventnya terpisah dari TIME_TAMPER_REJECTED (manipulasi jam yang
        // terbukti), supaya panel admin tidak menuduh pegawai jujur.
        logSecurityOnce("time-guard-failed", 5 * 60 * 1000, "TIME_CHECK_FAILED", {
          severity: "info",
          location: { ...(currentCoords || {}), ...timeSignals.signal },
          violations: ["check_failed"],
        });
      }
      if (timeSignals.skewMs !== null && Math.abs(timeSignals.skewMs) > 5 * 60 * 1000) {
        setIsFakeGPS(true);
        setError(timeTamperMessage(timeSignals));
        logSecurityEvent("TIME_TAMPER_REJECTED", {
          severity: "critical",
          location: { ...(currentCoords || {}), ...timeSignals.signal },
          violations: [`clock_skew_${Math.round(Math.abs(timeSignals.skewMs) / 60000)}_menit`],
        });
        setSaving(false);
        return;
      }

      const isFake = (freshLoc.accuracy < 3) && (freshLoc.altitude === null || freshLoc.altitude === 0);
      if (isFake) {
        setIsFakeGPS(true);
        setError("Terdeteksi Fake GPS! Absen ditolak.");
        logSecurityEvent("FAKE_LOCATION_REJECTED", {
          severity: "warning",
          location: { ...freshLoc, device_visitor_id: deviceVisitorId },
          violations: ["fake_gps_heuristic"],
        });
        setSaving(false);
        return;
      }

      // Validasi SERVER sebelum absen — dilewati untuk absen luar (itulah
      // inti fitur ini): GPS + alasan sudah dicatat sebagai bukti, dan
      // admin meninjau belakangan. Pemeriksaan fake GPS & integritas waktu
      // di atas tetap berjalan untuk kedua jalur.
      let locCheck;
      if (isField) {
        // Jarak ke lokasi terdekat hanya info — tanpa lokasi aktif pun absen
        // luar tetap jalan (itulah inti fitur ini). getNearestLocation
        // melempar bila tidak ada lokasi aktif, jadi tangkap di sini.
        let dist = null;
        try {
          const { distance } = await getNearestLocation(freshLoc.latitude, freshLoc.longitude);
          dist = Math.round(distance);
        } catch { /* tanpa lokasi aktif: jarak tidak diketahui */ }
        locCheck = { distance: dist };
      } else {
        const serverCheck = await validateLocationOnServer(freshLoc.latitude, freshLoc.longitude, freshLoc.accuracy);
        if (!serverCheck.valid) {
          setError(serverCheck.error || "Anda di luar radius absen. Silakan mendekat ke titik absensi.");
          setIsFakeGPS(!!serverCheck.suspicious_accuracy);
          if (serverCheck.suspicious_accuracy) {
            logSecurityEvent("SUSPICIOUS_ACCURACY", {
              severity: "warning",
              location: { ...freshLoc, device_visitor_id: deviceVisitorId },
              violations: ["suspicious_accuracy"],
            });
          }
          setSaving(false);
          return;
        }
        locCheck = serverCheck;
      }

      setCurrentCoords(freshLoc);
      setDistance(locCheck.distance);
      if (!isField) setLocationStatus("valid");

      const deviceName = getDeviceInfoLite();

      // Ambil jam server. Bila gagal karena jaringan, absen disimpan ke
      // antrean perangkat dan terkirim otomatis saat sinyal kembali —
      // dengan recorded_at sebagai waktu kejadian (server yang menghormati).
      let now = null;
      try {
        const { data: serverNow, error: timeErr } = await runSupabaseRequest((signal) =>
          supabase.rpc("get_server_time").abortSignal(signal));
        if (timeErr) throw timeErr;
        now = new Date(serverNow);
      } catch {
        // Absen luar butuh koneksi: bukti GPS + alasan harus tercatat dengan
        // jam server, jadi tidak boleh masuk antrean offline.
        if (isField) {
          setError("Absen dari lokasi lain membutuhkan koneksi internet. Coba lagi saat ada sinyal.");
          setSaving(false);
          return;
        }
        // Tanpa offset tersimpan, jam perangkat belum terkalibrasi sama sekali
        // → jangan mencatat absen dengan jam yang tidak bisa dipercaya.
        const estimated = getEstimatedServerNow();
        if (estimated === null) {
          setError(
            "Tidak ada koneksi dan jam server belum pernah tersinkron. " +
            "Buka aplikasi sekali saat ada sinyal, lalu absen offline bisa dipakai."
          );
          setSaving(false);
          return;
        }
        const queued = {
          date: getWitaDateKey(new Date(estimated)),
          recorded_at: new Date(estimated).toISOString(),
          shift_code: todaySchedule?.code || null,
          latitude: freshLoc.latitude,
          longitude: freshLoc.longitude,
          accuracy: freshLoc.accuracy,
          altitude: freshLoc.altitude,
          distance_from_puskesmas: locCheck.distance,
          device_visitor_id: deviceVisitorId,
          device_name: deviceName,
          queued_at: new Date().toISOString(),
        };
        if (!savePendingCheckIn(queued)) {
          setError("Gagal menyimpan absen di perangkat. Penyimpanan penuh atau diblokir.");
          setSaving(false);
          return;
        }
        setOfflineQueued(true);
        toast.info("Absen tersimpan di perangkat. Akan terkirim otomatis saat sinyal kembali.", {
          position: "bottom-center",
          autoClose: 5000,
        });
        setSaving(false);
        return;
      }

      const witaMs = now.getTime() + (8 * 60 * 60 * 1000);
      const witaDate = new Date(witaMs);
      const today = witaDate.toISOString().split("T")[0];

      setSaveStage("Memuat jadwal shift...");
	      const schedule = await getTodayScheduleInfo(witaDate, user.id);
	      const shiftCode = schedule?.shift_code || null;
	      if (!shiftCode) {
	        // Tanpa jadwal: absen hanya boleh bila ada lembur DISETUJUI hari ini
	        // (mis. lembur hari libur). Kehadiran ini yang membuat uang lembur
	        // masuk slip gaji, jadi server mengizinkannya lewat jalur khusus.
        const { data: otRows } = await runSupabaseRequest((signal) => supabase
          .from("overtime_requests")
          .select("id")
          .eq("user_id", user.id)
          .eq("date", today)
          .eq("status", "approved")
          .limit(1)
          .abortSignal(signal));

	        if (!otRows?.length) {
	          setError("Tidak ada jadwal kerja hari ini");
	          // Absen luar: tutup sheet supaya popup jadwal tampil di depan
	          // dan tidak tertutup sheet pengisian alasan (sheet z-9999,
	          // popup z-50). Popup HARUS tampil — itu penjelasannya.
	          if (isField) setFieldSheetOpen(false);
	          setShowScheduleAlert(true);
	          setSaving(false);
	          return;
	        }
	      }

      const pgDayOfWeek = (witaDate.getUTCDay() + 6) % 7;
      // Tanpa jadwal (lembur hari libur): tidak ada definisi shift untuk dicek,
      // telat dihitung server dari jam mulai lembur terawal. Nilai lokal di
      // bawah hanya default — dialog hasil memakai baris yang dikembalikan server.
      const shiftSchedule = shiftCode ? await getShiftSchedule(shiftCode, pgDayOfWeek) : null;

      const witaHour = witaDate.getUTCHours();
      const witaMinute = witaDate.getUTCMinutes();
      const totalWitaMinutes = witaHour * 60 + witaMinute;

      let isLate = false;
      let lateMinutes = 0;
      let status = "hadir";

      if (shiftSchedule?.start_time) {
        let effectiveStart = shiftSchedule.start_time;
        let effectiveLatest = shiftSchedule.latest_check_in;

        // Fallback kalo start_time '00:00' (non-working day), ambil jam asli dari hari kerja
        if (effectiveStart === '00:00' || !shiftSchedule.is_working_day) {
          const { data: workingSched } = await runSupabaseRequest((signal) => supabase
            .from("shift_schedules")
            .select("start_time, latest_check_in")
            .eq("shift_code", shiftCode)
            .eq("is_working_day", true)
            .limit(1)
            .maybeSingle()
            .abortSignal(signal));

          if (workingSched) {
            effectiveStart = workingSched.start_time;
            effectiveLatest = workingSched.latest_check_in || workingSched.start_time;
          }
        }

        const [sh, sm] = effectiveStart.split(":").map(Number);
        const shiftStartMinutes = sh * 60 + sm;
        const [lh, lm] = (effectiveLatest || effectiveStart).split(":").map(Number);
        const lateThreshold = lh * 60 + lm;

        isLate = totalWitaMinutes > lateThreshold;
        lateMinutes = isLate ? totalWitaMinutes - shiftStartMinutes : 0;
        status = isLate ? "terlambat" : "hadir";

      }

      const payload = {
        user_id: user.id,
        date: today,
        clock_in_time: now.toISOString(),
        clock_out_time: null,
        location_in: attachIntegrity({
          latitude: freshLoc.latitude,
          longitude: freshLoc.longitude,
          accuracy: freshLoc.accuracy,
          altitude: freshLoc.altitude,
          distance_from_puskesmas: locCheck.distance,
          // Sinyal waktu perangkat — dibaca server lewat evaluate_time_integrity.
          ...timeSignals.signal,
        }, integritySignal),
        location_out: null,
        selfie_in_url: null,
        selfie_out_url: null,
        attendance_status: status,
        shift_code: shiftCode,
        // Absen luar: bukti GPS + alasan, status review pending sampai admin
        // meninjau. Telat/status hadir di atas tetap dihitung dari shift.
        ...(isField ? {
          is_field_attendance: true,
          field_reason: reason.trim(),
          field_latitude: freshLoc.latitude,
          field_longitude: freshLoc.longitude,
          field_accuracy: freshLoc.accuracy,
          field_review_status: "pending",
        } : {}),
        // Jalur lembur tanpa jadwal: schedule_match=false. Nilai is_late/status
        // di atas hanya default — server menimpanya dengan telat vs jam mulai
        // lembur terawal (migration 20261129000000).
        schedule_match: !!schedule,
        is_late: isLate,
        late_minutes: lateMinutes,
        notes: null,
        device_visitor_id: deviceVisitorId,
        device_name: deviceName,
      };

      setSaveStage("Menyimpan absen...");
      const { data: inserted, error } = await runSupabaseRequest((signal) => supabase
        .from("attendance")
        .upsert(payload, { onConflict: "user_id,date" })
        .select()
        .single()
        .abortSignal(signal));

      if (error) throw error;

      persistFaceResult(user.id);

      setTodayAttendance(inserted);
      setResultData(inserted);
      setResultType("in");
      setResultSheetOpen(true);
      if (isField && onFieldSuccess) onFieldSuccess();
      // Sudah absen masuk → pengingat masuk yang mungkin sudah terjadwal
      // (mis. absen 10 menit lebih awal) tidak boleh muncul.
      cancelCheckInReminder(now, inserted?.shift_code || "OT").catch(() => {});
    } catch (err) {
      if (isLocationDisabledError(err)) {
        // Lokasi belum aktif: sheet sendiri yang menjelaskan — hindari
        // pesan error generik yang membingungkan. Aksi eksplisit user,
        // jadi tampil walau sebelumnya "Nanti".
        gpsSheetDismissedRef.current = false;
        setError("Lokasi belum aktif");
        setGpsSheetOpen(true);
      } else {
        // Tahap ikut ditampilkan: kalau macet, user bisa melaporkan tahapnya.
        setError("Gagal absen: " + (err.message || "") + (saveStage ? ` (tahap: ${saveStage})` : ""));
      }
    } finally {
      // Proses lama yang selesai setelah watchdog tidak boleh menimpa proses baru.
      if (saveRunRef.current === runId) {
        stopSaveWatchdog();
        setSaving(false);
        setSaveStage("");
      }
    }
  };

  // Sheet "Absen dari Lokasi Lain" → validasi alasan + GPS, lalu jalankan
  // handleCheckIn jalur luar. Sheet hanya tertutup bila absen berhasil
  // (onFieldSuccess); bila gagal, sheet tetap terbuka dan error tampil di
  // dalam sheet (state `error` yang sama).
  const handleFieldCheckIn = async () => {
    const coordsErr = validateFieldCoords(currentCoords);
    if (coordsErr) { setFieldError(coordsErr); return; }
    const reasonErr = validateFieldReason(fieldReason);
    if (reasonErr) { setFieldError(reasonErr); return; }
    setFieldError("");
    setError("");
    await handleCheckIn({
      isField: true,
      fieldReason,
      onFieldSuccess: () => { setFieldSheetOpen(false); setFieldReason(""); },
    });
  };

  const handleCheckOut = async () => {
    if (saving) return;
    setError("");
    setSuccessMsg("");
    if (!(await passFaceGate("checkout"))) return;
    const runId = ++saveRunRef.current;
    setSaving(true);
    startSaveWatchdog(runId);
    try {
      // Posisi segar diambil DULU: deteksi mock membaca fix yang benar-benar
      // diterima aplikasi, jadi fix mock yang baru masuk harus sudah ada.
      setSaveStage("Mengambil lokasi GPS...");
      const freshLoc = await getCurrentPosition();
      setSaveStage("Memeriksa lokasi palsu...");
      // Tunggu deteksi segar: alur lama memakai hasil background (maks. 2 menit
      // basi) tanpa di-await, sehingga mock yang baru diaktifkan lolos absen.
      // Plugin native dijamin menjawab <=5 dtk (watchdog MockLocationPlugin).
      const mockCheck = await refreshMockCheck({ force: true });
      setSaveStage("Memeriksa integritas perangkat...");
      const integrityVerdict = await fetchIntegrityVerdict();
      const integritySignal = buildIntegritySignal(mockCheck, { deviceVisitorId, integrityVerdict });
      if (mockCheck.isMock) {
        setIsFakeGPS(true);
        setError(mockBlockMessage(mockCheck));
        logSecurityEvent("MOCK_REJECTED", {
          severity: mockCheck.emulator ? "critical" : "warning",
          location: integritySignal,
          violations: mockCheck.emulator ? ["emulator"] : ["mock_location"],
        });
        setSaving(false);
        return;
      }
      if (mockCheck.needsUpdate) {
        setIsFakeGPS(true);
        setError("Aplikasi e-Hadir Anda perlu diperbarui untuk melanjutkan absen. Silakan update ke versi terbaru.");
        logSecurityOnce("app-integrity", 5 * 60 * 1000, "APP_INTEGRITY_MISSING", {
          severity: "warning",
          location: { ...integritySignal, ...(currentCoords || {}) },
          violations: ["plugin_missing"],
        });
        setSaving(false);
        return;
      }

      const isFake = (freshLoc.accuracy < 3) && (freshLoc.altitude === null || freshLoc.altitude === 0);
      if (isFake) {
        setIsFakeGPS(true);
        setError("Terdeteksi Fake GPS! Absen pulang ditolak.");
        logSecurityEvent("FAKE_LOCATION_REJECTED", {
          severity: "warning",
          location: { ...freshLoc, device_visitor_id: deviceVisitorId },
          violations: ["fake_gps_heuristic"],
        });
        setSaving(false);
        return;
      }

      // Validasi SERVER sebelum absen pulang — dilewati bila baris hari ini
      // adalah absen luar (GPS pulang tetap dicatat di location_out).
      const isFieldCheckout = !!todayAttendance?.is_field_attendance;
      let locCheck;
      if (isFieldCheckout) {
        // Sama seperti absen masuk luar: jarak hanya info, tanpa lokasi aktif
        // pun pulang tetap jalan.
        let dist = null;
        try {
          const { distance } = await getNearestLocation(freshLoc.latitude, freshLoc.longitude);
          dist = Math.round(distance);
        } catch { /* tanpa lokasi aktif: jarak tidak diketahui */ }
        locCheck = { distance: dist };
      } else {
        const serverCheck = await validateLocationOnServer(freshLoc.latitude, freshLoc.longitude, freshLoc.accuracy);
        if (!serverCheck.valid) {
          setError(serverCheck.error || "Anda di luar radius absen. Tidak bisa absen pulang.");
          setIsFakeGPS(!!serverCheck.suspicious_accuracy);
          if (serverCheck.suspicious_accuracy) {
            logSecurityEvent("SUSPICIOUS_ACCURACY", {
              severity: "warning",
              location: { ...freshLoc, device_visitor_id: deviceVisitorId },
              violations: ["suspicious_accuracy"],
            });
          }
          setSaving(false);
          return;
        }
        locCheck = serverCheck;
      }

      setCurrentCoords(freshLoc);
      setDistance(locCheck.distance);
      if (!isFieldCheckout) setLocationStatus("valid");

      const deviceName = getDeviceInfoLite();

      const { data: serverNow, error: timeErr } = await runSupabaseRequest((signal) =>
        supabase.rpc("get_server_time").abortSignal(signal));
      if (timeErr) throw timeErr;
      const now = new Date(serverNow);

      setSaveStage("Menyimpan absen pulang...");
      const { data: updated, error } = await runSupabaseRequest((signal) => supabase
        .from("attendance")
        .update({
          clock_out_time: now.toISOString(),
          location_out: attachIntegrity({
            latitude: freshLoc.latitude,
            longitude: freshLoc.longitude,
            accuracy: freshLoc.accuracy,
            altitude: freshLoc.altitude,
            distance_from_puskesmas: locCheck.distance,
          }, integritySignal),
          selfie_out_url: null,
          device_visitor_id: deviceVisitorId,
          device_name: deviceName,
        })
        .eq("id", todayAttendance.id)
        .select()
        .single()
        .abortSignal(signal));

      if (error) throw error;

      persistFaceResult(user.id);

      setTodayAttendance(updated);
      setResultData(updated);
      setResultType("out");
      setResultSheetOpen(true);
    } catch (err) {
      if (isLocationDisabledError(err)) {
        gpsSheetDismissedRef.current = false;
        setError("Lokasi belum aktif");
        setGpsSheetOpen(true);
      } else {
        setError("Gagal absen pulang: " + (err.message || "") + (saveStage ? ` (tahap: ${saveStage})` : ""));
      }
    } finally {
      if (saveRunRef.current === runId) {
        stopSaveWatchdog();
        setSaving(false);
        setSaveStage("");
      }
    }
  };

  // Jam server WITA (format langsung pakai timezone Asia/Makassar, bukan hack +8 jam)
  const witaClockStr = displayTime.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Makassar" });

  const radiusBg = currentCoords
    ? { latitude: currentCoords.latitude, longitude: currentCoords.longitude }
    : puskesmasLocation;

  return (
    <div className="fixed inset-0 z-10 top-[var(--header-h,0px)] lg:ml-[280px] overflow-hidden bg-slate-50">
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      {/* Tahap proses absen: kalau macet, tahap terakhir + durasinya terlihat. */}
      {saving && saveStage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-24px)] max-w-md pointer-events-none"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
        >
          <div className="flex items-center gap-2 rounded-2xl px-3.5 py-2.5 bg-white text-slate-900 text-xs font-semibold shadow-lg border border-slate-200">
            <span className="w-3 h-3 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin shrink-0" />
            <span className="flex-1">{saveStage}</span>
            <span className="tabular-nums text-slate-500">{stageSeconds}s</span>
          </div>
        </div>
      )}

      {/* Banner status offline: absen tetap bisa, tersimpan di perangkat */}
      {(!isOnline || offlineQueued) && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-24px)] max-w-md"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
        >
          <div
            className="flex items-start gap-2 rounded-2xl px-3.5 py-2.5"
            style={{
              background: offlineQueued ? "rgba(16,185,129,0.96)" : "rgba(245,158,11,0.96)",
              color: "#fff", boxShadow: "0 2px 8px rgba(15,23,42,0.18)",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 mt-0.5">
              {offlineQueued
                ? <><path d="M20 6L9 17l-5-5" /></>
                : <><path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M5 12.5a10 10 0 0 1 4-2.5" /><path d="M2 8.5a15 15 0 0 1 4-2.4" /></>}
            </svg>
            <div className="flex-1 min-w-0">
              <p className="text-[11.5px] font-extrabold leading-snug m-0">
                {offlineQueued ? "Absen tersimpan di perangkat" : "Mode offline"}
              </p>
              <p className="text-[11px] font-medium leading-snug m-0 mt-0.5" style={{ opacity: 0.92 }}>
                {offlineQueued
                  ? (isOnline ? "Mengirim ke server…" : "Akan terkirim otomatis saat sinyal kembali.")
                  : "Absen masuk tetap bisa — tersimpan lalu terkirim saat sinyal kembali."}
              </p>
            </div>
            {offlineQueued && isOnline && (
              <button
                type="button" aria-label="Kirim antrean offline sekarang" onClick={flushOfflineQueue}
                className="shrink-0 self-center rounded-full px-2.5 py-1 text-[11px] font-extrabold"
                style={{ background: "rgba(255,255,255,0.22)", color: "#fff", border: "none", fontFamily: "inherit" }}
              >
                Kirim
              </button>
            )}
          </div>
        </div>
      )}

      {/* Ambient Glow Orbs */}
      <div className="absolute top-[-120px] right-[-80px] w-[300px] h-[300px] bg-[radial-gradient(circle,rgba(47,139,248,0.08)_0%,transparent_70%)] rounded-full pointer-events-none z-[1]"></div>
      <div className="absolute bottom-[-100px] left-[-60px] w-[250px] h-[250px] bg-[radial-gradient(circle,rgba(74,222,128,0.05)_0%,transparent_70%)] rounded-full pointer-events-none z-[1]"></div>

      {/* Map Fullscreen */}
      <div className="absolute inset-0 z-0">
          {currentCoords ? (
            <LocationMap
              userLocation={{ latitude: currentCoords.latitude, longitude: currentCoords.longitude }}
              puskesmasLocation={{
                latitude: matchedLocation?.latitude ?? puskesmasLocation.latitude,
                longitude: matchedLocation?.longitude ?? puskesmasLocation.longitude,
                radius_meter: matchedLocation?.radius_meter ?? puskesmasLocation.radius_meter,
              }}
              distance={distance}
              status={locationStatus}
              fullscreen={true}
              onMapReady={(m) => zoomMapRef.current = m}
            />
        ) : (
          <div className="w-full h-full relative overflow-hidden bg-slate-100">
            <div aria-hidden="true" className="skeleton-block absolute inset-0" style={{ borderRadius: 0, opacity: 0.55 }} />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shadow-md">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2F8BF8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </div>
              <p className="text-xs font-semibold text-slate-600">Mendapatkan lokasi...</p>
            </div>
          </div>
        )}
      </div>

      {/* Overlay Content */}
      <div className="absolute inset-0 z-10 flex flex-col pt-8 sm:pt-12 px-4 pb-4 pointer-events-none">
        {/* Header Ink & Lime — netral gelap + aksen lime, sudut bawah 32px, satu busur */}
        <div className="pointer-events-auto -mx-4 -mt-8 sm:-mt-12">
          <div className="hero-card-bg text-white relative overflow-hidden px-5 pt-8 sm:pt-12 pb-5"
            style={{ background: "#18181B", borderRadius: "0 0 32px 32px", boxShadow: "0 14px 36px -14px rgba(24,24,27,0.55)" }}>
            {/* Busur tunggal tipis di sudut kanan atas */}
            <svg className="absolute inset-0 pointer-events-none" viewBox="0 0 390 200" preserveAspectRatio="none" aria-hidden="true">
              <circle cx="398" cy="-52" r="132" fill="none" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.4" />
            </svg>
            <div className="relative">
              {/* Back + Presensi Title + pill radius */}
              <div className="flex items-center gap-2.5">
                <button onClick={() => navigate(-1)} aria-label="Kembali" className="-ml-2 active:scale-90 transition-transform min-w-11 min-h-11 flex items-center justify-center">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="text-white"><path d="M15 19l-7-7 7-7" /></svg>
                </button>
                <h1 className="text-[17px] font-bold text-white leading-none">Presensi</h1>
                <div className={`ml-auto flex items-center gap-1.5 h-[26px] px-2.5 rounded-full shrink-0 whitespace-nowrap ${
                  locationStatus === "valid"
                    ? "bg-white border border-white"
                    : locationStatus === "invalid"
                    ? "bg-red-500/25 border border-red-300/50"
                    : "bg-white/15 border border-white/25"
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${
                    locationStatus === "valid" ? "bg-emerald-500 shadow-[0_1px_2px_rgba(16,185,129,0.08)] animate-breathe" :
                    locationStatus === "invalid" ? "bg-red-300" : "bg-white/50"
                  }`}></span>
                  <span className={`text-[10.5px] font-extrabold uppercase tracking-[0.3px] ${
                    locationStatus === "valid" ? "text-[#18181B]" :
                    locationStatus === "invalid" ? "text-red-100" :
                    "text-white/70"
                  }`}>
                    {locationStatus === "valid" ? "Dalam Radius" :
                     locationStatus === "invalid" ? "Luar Radius" :
                     locationStatus === "checking" ? "Cek..." :
                     "Error"}
                  </span>
                </div>
              </div>

              {/* Lokasi presensi — satu baris penuh */}
              <div className="flex items-center gap-2.5 mt-3">
                <div className="w-8 h-8 rounded-[10px] bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round">
                    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/>
                    <circle cx="12" cy="10" r="3"/>
                  </svg>
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-white tracking-tight leading-tight truncate">{matchedLocation?.name || puskesmasLocation.name || "Lokasi Presensi"}</p>
                  <p className="text-[10.5px] font-semibold text-white/60 mt-0.5">Lokasi presensi</p>
                </div>
              </div>

              {/* Jam Server — WITA, tick per detik; sinkron di kanan bawah */}
              <div className="flex items-end justify-between gap-3 mt-3.5 pt-3 border-t border-white/20">
                <div className="flex items-baseline gap-1 font-mono tabular-nums tracking-tight text-white leading-none">
                  <span className="text-[40px] font-semibold">{witaClockStr.slice(0, 5)}</span>
                  <span className="text-[17px] font-medium opacity-60">{witaClockStr.slice(5)}</span>
                  <span className="ml-1.5 text-[9.5px] font-extrabold tracking-[0.16em] opacity-60">WITA</span>
                </div>
                <div className="flex items-center gap-1.5 pb-1">
                  {serverTime ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-green-yellow shadow-[0_1px_2px_rgba(173,255,47,0.08)] animate-breathe"></span>
                      <span className="text-[10.5px] font-semibold text-white/70 whitespace-nowrap">Tersinkron {syncTimeStr}</span>
                    </>
                  ) : (
                    <>
                      <Loader2 size={10} className="animate-spin text-white/70" />
                      <span className="text-[10.5px] font-semibold text-white/70 whitespace-nowrap">Sinkronisasi...</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="pointer-events-auto space-y-2">

          {/* Status IZIN/SAKIT — pengganti fingerprint saat cuti khusus */}
          {todayAttendance && (todayAttendance.attendance_status === "izin" || todayAttendance.attendance_status === "sakit") && (
            <div className="pointer-events-auto flex flex-col items-center gap-3 mt-auto pb-16">
              <div className="w-[120px] h-[120px] rounded-full bg-gradient-to-br from-[#2F8BF8] via-[#1F74E0] to-[#1D6FD0] flex flex-col items-center justify-center shadow-[0_1px_2px_rgba(47,139,248,0.08)]">
                <span className="text-[22px] font-extrabold tracking-wide text-white hero-card-bg">
                  {todayAttendance.attendance_status === "izin" ? "IZIN" : "SAKIT"}
                </span>
                <span className="text-[11px] text-white/70 mt-0.5">Disetujui</span>
              </div>
              <span className="text-[12px] font-semibold text-black text-center">
                {todayAttendance.attendance_status === "izin"
                  ? "Anda dalam status izin hari ini"
                  : "Anda dalam status sakit hari ini"} — tidak perlu absen
              </span>
            </div>
          )}

          {/* Status SANGGAH — pengganti fingerprint saat hari ini teratasi sanggahan */}
          {isSanggahCorrected && (
            <div className="pointer-events-auto flex flex-col items-center gap-3 mt-auto pb-16">
              <div className="w-[120px] h-[120px] rounded-full bg-gradient-to-br from-[#2F8BF8] via-[#1F74E0] to-[#1D6FD0] flex flex-col items-center justify-center shadow-[0_1px_2px_rgba(47,139,248,0.08)]">
                <span className="text-[22px] font-extrabold tracking-wide text-white hero-card-bg">
                  Koreksi
                </span>
                <span className="text-[11px] text-white/70 mt-0.5">Disetujui</span>
              </div>
              <span className="text-[12px] font-semibold text-black text-center">
                Absensi hari ini telah dikoreksi — tidak perlu absen
              </span>
            </div>
          )}

          {/* Error banner — disembunyikan saat opsi absen luar tampil (kecuali fake GPS),
              karena kartu absen luar sudah menjelaskan situasinya dengan benar; teks merah
              yang melayang di atas peta justru terlihat seperti label rusak. */}
          {error && !(showFieldOption && !isFakeGPS) && (
            <div className="px-3 py-2 rounded-xl">
              <p className="text-[11px] text-red-600 font-medium">{error}</p>
            </div>
          )}
          {successMsg && (
            <div className="px-3 py-2 rounded-xl flex items-center gap-2">
              <CheckCircle2 size={12} className="text-green-yellow shrink-0" />
              <p className="text-[11px] text-green-600">{successMsg}</p>
            </div>
          )}
          {isFakeGPS && (
            <div className="px-3 py-2 rounded-xl flex items-center gap-2">
              <ShieldAlert size={12} className="text-red-400 shrink-0" />
              <p className="text-[11px] text-red-600 font-medium">Terdeteksi Fake GPS! Absen ditolak.</p>
            </div>
          )}

          {/* Opsi absen luar: di luar radius, tapi tetap bisa absen dari sini */}
          {showFieldOption && (
            <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-3.5 mt-3">
              <p className="text-[13px] font-extrabold text-slate-900">Anda di luar lokasi presensi</p>
              <p className="text-[12px] text-slate-500 leading-relaxed mt-1">
                Absen dari lokasi lain tetap bisa — GPS dan alasan Anda dicatat, lalu admin meninjau. Bila ditolak, status berubah menjadi Alpha.
              </p>
              <button
                type="button"
                onClick={() => { setError(""); setFieldError(""); setFieldSheetOpen(true); }}
                className="mt-3 w-full min-h-11 py-3 rounded-full text-white text-sm font-bold transition-all active:scale-[0.98] cursor-pointer"
                style={{ background: "linear-gradient(145deg, #32ACFB 0%, #2F8BF8 50%, #1F74E0 100%)", boxShadow: "0 1px 2px rgba(47,139,248,0.12)" }}
              >
                Absen dari Lokasi Lain
              </button>
            </div>
          )}
	        </div>


	        {/* Zoom controls */}
	        <div className="absolute bottom-28 right-4 flex flex-col gap-2 pointer-events-auto z-20">
	          <button onClick={() => zoomMapRef.current?.zoomIn()} aria-label="Perbesar peta"
	            className="w-11 h-11 rounded-xl bg-white/80 backdrop-blur-xl border border-black/10 flex items-center justify-center shadow-sm hover:bg-white transition-all">
	            <Plus size={16} className="text-black" />
	          </button>
	          <button onClick={() => zoomMapRef.current?.zoomOut()} aria-label="Perkecil peta"
	            className="w-11 h-11 rounded-xl bg-white/80 backdrop-blur-xl border border-black/10 flex items-center justify-center shadow-sm hover:bg-white transition-all">
	            <Minus size={16} className="text-black" />
	          </button>
	        </div>
	      </div>
	
	          {/* ── Panel kesiapan absen — data dari DB, sidik jari di tepi atas ── */}
          {initialLoading ? (
            <div className="absolute inset-x-4 bottom-5 z-20 rounded-[24px] bg-white px-5 pb-5 pt-5" role="status" aria-label="Memuat status absensi"
              style={{ border: "1px solid rgba(31,41,55,0.08)", boxShadow: "0 8px 30px -14px rgba(15,23,42,0.35)" }}>
              <div className="flex items-center gap-3">
                <Skeleton width={44} height={44} radius={999} />
                <div className="flex-1" style={{ display: "grid", gap: 8 }}>
                  <Skeleton width="55%" height={13} />
                  <Skeleton width="80%" height={10} />
                </div>
              </div>
              <div className="mt-4" style={{ display: "grid", gap: 10 }}>
                <Skeleton width="100%" height={12} />
                <Skeleton width="70%" height={12} />
              </div>
              <Skeleton width="100%" height={48} radius={999} style={{ marginTop: 16 }} />
            </div>
          ) : !hideReadySheet && (
            <AttendanceReadySheet
              mode={isCheckoutMode ? "checkout" : "checkin"}
              title={sheetTitle}
              subtitle={sheetSubtitle}
              windowLabel={sheetWindowLabel}
              windowRemaining={windowRemainingStr}
              windowNote={isCheckoutMode && overtimeExtendsDeadline ? `Batas pulang diperpanjang karena lembur disetujui sampai ${fmtJamTitik(overtimeEndAtMs)} Wita.` : null}
              rows={sheetRows}
              checkInLabel={todayAttendance?.clock_in_time
                ? fmtJamTitik(new Date(todayAttendance.clock_in_time).getTime()) + " Wita"
                : null}
              checkInStatus={todayAttendance?.clock_in_time
                ? (todayAttendance.is_late ? `Terlambat ${todayAttendance.late_minutes || 0} menit` : "Tepat Waktu")
                : "Belum absen"}
              checkOutLabel={todayAttendance?.clock_out_time
                ? fmtJamTitik(new Date(todayAttendance.clock_out_time).getTime()) + " Wita"
                : null}
              detail={sheetDetail}
              deviceLabel={isFakeGPS ? "Lokasi palsu terdeteksi" : locationStatus === "valid" ? "GPS asli terdeteksi" : "Menunggu verifikasi lokasi"}
              deviceTone={isFakeGPS ? "red" : locationStatus === "valid" ? "green" : "amber"}
              deviceNote={isFakeGPS ? "Matikan aplikasi mock location, lalu muat ulang halaman." : null}
              note={isCheckoutMode && overtimeExtendsDeadline && !checkoutLateBlocked ? "Jangan lupa absen pulang — uang lembur hangus bila tidak ada absen pulang hari ini." : null}
              noteTone={isCheckoutMode && overtimeExtendsDeadline ? "neutral" : "green"}
              blockedReason={sheetBlockedReason}
              closedLabel={(isAlphaLocked || checkoutLateBlocked) ? "Ditutup" : null}
              saving={saving}
              fabLabel={isCheckoutMode ? "Absen pulang sekarang" : "Absen masuk sekarang"}
              onAction={isCheckoutMode ? () => setShowCheckoutConfirm(true) : handleCheckIn}
              disabled={isAlphaLocked || !checkInGate.open || checkoutLateBlocked || (locationStatus !== "valid" && !isFieldCheckout) || isFakeGPS || !serverTime}
              hideFab={showFieldOption}
            />
          )}


      {/* Bottom Sheet */}
      <div className="relative z-20">
        <AttendanceResultSheet
          open={resultSheetOpen}
          onClose={() => {
            setResultSheetOpen(false);
          }}
          data={resultData}
          type={resultType}
          shiftName={todaySchedule?.name}
          locationName={matchedLocation?.name || puskesmasLocation.name}
          endAtMs={endAtMs}
          makeupTargetMs={makeupTargetMs}
        />
      </div>

      {/* ── KONFIRMASI ABSEN PULANG — modal premium, cegah salah ketuk ── */}
      <BottomSheet
        open={showCheckoutConfirm}
        onClose={() => { if (!saving) setShowCheckoutConfirm(false); }}
        dismissible={!saving}
      >
        <div className="pb-2">
          <div className="flex flex-col items-center text-center gap-3 mb-4">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-white hero-card-bg"
              style={{ background: 'linear-gradient(145deg, #32ACFB 0%, #2F8BF8 50%, #1F74E0 100%)', boxShadow: '0 1px 2px rgba(47,139,248,0.12)' }}>
              <Sunset size={28} />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Absen Pulang Sekarang?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed max-w-[280px]">
                Pastikan pekerjaan Anda sudah selesai. Absen pulang tidak dapat diubah setelah disimpan.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 mb-5">
            <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3 text-center">
              <p className="text-[11px] font-bold tracking-wider text-slate-500">Waktu Wita</p>
              <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">{syncTimeStr || "--:--"}</p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lokasi</p>
              <p className={`text-sm font-bold mt-0.5 ${isFakeGPS ? "text-red-500" : locationStatus === "valid" ? "text-emerald-600" : "text-amber-600"}`}>
                {isFakeGPS ? "Fake GPS!" : locationStatus === "valid" ? "Dalam Radius" : isFieldCheckout ? "Luar · absen luar" : "Periksa Lokasi"}
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              aria-label="Batalkan absen pulang"
              onClick={() => setShowCheckoutConfirm(false)}
              disabled={saving}
              className="flex-1 py-3 rounded-full border border-gray-300 text-gray-600 text-sm font-semibold transition-all active:scale-95 hover:bg-gray-50 disabled:opacity-50"
            >Batal</button>
            <button
              aria-label="Ya, absen pulang sekarang"
              onClick={() => { setShowCheckoutConfirm(false); handleCheckOut(); }}
              disabled={saving}
              className="flex-1 py-3 rounded-full text-white text-sm font-bold transition-all active:scale-95 disabled:opacity-50"
              style={{ background: 'linear-gradient(145deg, #32ACFB 0%, #2F8BF8 50%, #1F74E0 100%)', boxShadow: '0 1px 2px rgba(47,139,248,0.12)' }}
            >
              {saving ? "Menyimpan..." : "Ya, Absen Pulang"}
            </button>
          </div>
        </div>
      </BottomSheet>
      {/* ── SHEET ABSEN LUAR — di luar radius lokasi presensi ── */}
      <BottomSheet
        open={fieldSheetOpen}
        onClose={() => { if (!saving) setFieldSheetOpen(false); }}
        title="Absen dari Lokasi Lain"
        subtitle="GPS + alasan dicatat sebagai bukti dan menunggu tinjauan admin"
        dismissible={!saving}
      >
        <div className="pb-2">
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5">
            <p className="text-[11px] font-bold tracking-wider text-slate-500">LOKASI SAAT INI</p>
            {currentCoords ? (
              <>
                <p className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  {currentCoords.latitude.toFixed(5)}, {currentCoords.longitude.toFixed(5)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Akurasi ±{accuracyM != null ? accuracyM : "—"} m
                  {distance != null ? ` · ${formatDistance(distance)} dari ${locName}` : ""}
                </p>
              </>
            ) : (
              <p className="text-sm font-semibold text-slate-500 mt-1">GPS belum terbaca. Aktifkan GPS lalu coba lagi.</p>
            )}
          </div>

          <label htmlFor="field-reason" className="block text-[11px] font-bold tracking-wider text-slate-500 mt-4 mb-1.5">
            KEPERLUAN / TUJUAN <span className="text-red-500">*</span>
          </label>
          <textarea
            id="field-reason"
            value={fieldReason}
            onChange={(e) => setFieldReason(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Contoh: Kunjungan klien di Jakarta"
            className="w-full rounded-2xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 resize-none"
          />
          <p className="text-[11px] text-slate-400 mt-1 text-right">{fieldReason.trim().length}/500</p>

          {(fieldError || error) && (
            <p className="text-[12px] text-red-600 font-medium mt-2">{fieldError || error}</p>
          )}
          <p className="text-[11px] text-slate-500 leading-relaxed mt-3">
            Absen tercatat sebagai hadir dan menunggu tinjauan admin. Bila ditolak, status berubah menjadi Alpha.
          </p>

          <div className="flex gap-3 mt-4">
            <button
              aria-label="Batalkan absen dari lokasi lain"
              onClick={() => setFieldSheetOpen(false)}
              disabled={saving}
              className="flex-1 py-3 rounded-full border border-gray-300 text-gray-600 text-sm font-semibold transition-all active:scale-95 hover:bg-gray-50 disabled:opacity-50"
            >Batal</button>
            <button
              aria-label="Ya, absen masuk dari lokasi lain"
              onClick={handleFieldCheckIn}
              disabled={saving || !currentCoords}
              className="flex-1 py-3 rounded-full text-white text-sm font-bold transition-all active:scale-95 disabled:opacity-50"
              style={{ background: "linear-gradient(145deg, #32ACFB 0%, #2F8BF8 50%, #1F74E0 100%)", boxShadow: "0 1px 2px rgba(47,139,248,0.12)" }}
            >
              {saving ? "Menyimpan..." : "Ya, Absen Masuk"}
            </button>
          </div>
        </div>
      </BottomSheet>

	      <BottomNav hidden={true} />

      {/* ── SHEET AKTIFKAN LOKASI — GPS/layanan lokasi mati ── */}
      <GpsDisabledSheet
        open={gpsSheetOpen}
        onClose={() => { gpsSheetDismissedRef.current = true; setGpsSheetOpen(false); }}
        onRetry={handleGpsRetry}
      />

      {/* ── POPUP TENGAH: halaman dibuka tanpa koneksi ── */}
      <OfflineNoticeDialog
        open={offlineNoticeOpen}
        onClose={() => setOfflineNoticeOpen(false)}
        hasQueued={offlineQueued}
        canQueue={hasServerOffset}
      />

      {/* ── Verifikasi wajah (hanya muncul bila flag instansi aktif) ── */}
      {faceGate && (
        <FaceVerifySheet
          open
          mode={faceGate.mode}
          storedDesc={faceGate.storedDesc}
          onClose={() => {
            faceGate.resolve(false);
            setFaceGate(null);
          }}
          onPass={({ distance }) => {
            faceResultRef.current = { match: true, distance, reason: null };
            faceGate.resolve(true);
            setFaceGate(null);
          }}
        />
      )}

{/* Premium Schedule Alert */}
      {showScheduleAlert && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
             onClick={() => setShowScheduleAlert(false)}>
          <div className="relative w-full max-w-sm rounded-3xl bg-white border border-slate-200 overflow-hidden shadow-[0_2px_4px_rgba(15,23,42,0.08)] animate-slide-up"
               onClick={e => e.stopPropagation()}>
            {/* Gradient orbs */}
            <div className="absolute top-[-60px] right-[-60px] w-[180px] h-[180px] rounded-full bg-[radial-gradient(circle,rgba(47,139,248,0.10)_0%,transparent_70%)] pointer-events-none"></div>
            <div className="absolute bottom-[-40px] left-[-40px] w-[120px] h-[120px] rounded-full bg-[radial-gradient(circle,rgba(74,222,128,0.08)_0%,transparent_70%)] pointer-events-none"></div>

            {/* Close button */}
            <div className="absolute top-4 right-4 z-10">
              <button onClick={() => setShowScheduleAlert(false)} aria-label="Tutup peringatan jadwal"
                className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center hover:bg-slate-200 transition-all group">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" className="group-hover:stroke-slate-800 transition-colors">
                  <line x1="18" y1="6" x2="6" y2="18"/>
                  <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>

            {/* Content */}
            <div className="relative px-7 pt-12 pb-7 flex flex-col items-center text-center">
              {/* Icon */}
              <div className="relative mb-5">
                <div className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ boxShadow: '0 1px 2px rgba(47,139,248,0.12)', animationDuration: '2s' }}></div>
                <div className="relative w-20 h-20 rounded-2xl flex items-center justify-center bg-[linear-gradient(135deg,rgba(47,139,248,0.15)_0%,rgba(31,116,224,0.1)_100%)] border border-[rgba(47,139,248,0.25)]">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#2F8BF8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ filter: 'drop-shadow(0 1px 2px rgba(47,139,248,0.12))' }}>
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                    <line x1="16" y1="2" x2="16" y2="6"/>
                    <line x1="8" y1="2" x2="8" y2="6"/>
                    <line x1="3" y1="10" x2="21" y2="10"/>
                    <line x1="10" y1="13" x2="14" y2="17"/>
                    <line x1="14" y1="13" x2="10" y2="17"/>
                  </svg>
                </div>
              </div>

              {/* Title */}
              <h2 className="text-xl font-extrabold text-slate-800 mb-1.5 tracking-tight">
                Tidak Ada Jadwal Hari Ini
              </h2>

              {/* Description */}
              <p className="text-sm text-slate-500 leading-relaxed mb-6 max-w-[260px]">
                Kamu belum memiliki jadwal shift untuk hari ini. Silakan hubungi admin untuk mendapatkan jadwal.
              </p>

              {/* Tutup button */}
              <button onClick={() => setShowScheduleAlert(false)} aria-label="Tutup"
                className="w-full py-3.5 px-6 rounded-xl text-white font-bold text-sm tracking-wide shadow-lg active:scale-[0.97] transition-all duration-150 bg-[linear-gradient(135deg,#2F8BF8,#1F74E0,#1D6FD0)] hover:shadow-[0_1px_2px_rgba(47,139,248,0.08)] hover:scale-[1.02]">
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
	    </div>
  );
}

function formatTimeSimple(isoString) {
  if (!isoString) return "-";
  return new Date(isoString).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}
