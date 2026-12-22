// src/services/attendanceservice.js
import { supabase } from "../lib/supabase";
import { runSupabaseRequest } from "../lib/supabaseRequest";

// ✅ Fallback default (dipakai kalau gagal fetch dari DB)
const DEFAULT_PUSKESMAS_LOCATION = {
  latitude: -8.5697,
  longitude: 116.0821,
  name: "Lokasi Absensi",
};
const DEFAULT_RADIUS_METER = 200;

/**
 * Ambil SEMUA lokasi aktif dari database (multi-lokasi).
 * get_active_location mengembalikan SETOF — jangan hanya pakai baris pertama.
 * @returns {Promise<Array<{id, latitude, longitude, name, radius_meter}>>}
 */
export async function getActiveLocations() {
  try {
    const { data, error } = await runSupabaseRequest((signal) =>
      supabase.rpc('get_active_location').abortSignal(signal));

    if (error) throw error;

    if (data && data.length > 0) {
      return data.map((loc) => ({
        id: loc.id,
        latitude: parseFloat(loc.latitude),
        longitude: parseFloat(loc.longitude),
        name: loc.name,
        radius_meter: loc.radius_meter,
      }));
    }

    return [{ ...DEFAULT_PUSKESMAS_LOCATION, radius_meter: DEFAULT_RADIUS_METER }];
  } catch (err) {
    console.error("❌ Gagal fetch daftar lokasi dari DB, pakai default:", err.message);
    return [{ ...DEFAULT_PUSKESMAS_LOCATION, radius_meter: DEFAULT_RADIUS_METER }];
  }
}

/**
 * Ambil lokasi puskesmas aktif dari database
 * Kompatibilitas: lokasi pertama dari daftar aktif (urutan name ASC dari server).
 * Untuk penilaian jarak yang benar, pakai getNearestLocation().
 * @returns {Promise<{latitude, longitude, name, radius_meter}>}
 */
export async function getPuskesmasLocation() {
  const locations = await getActiveLocations();
  return locations[0];
}

/**
 * Cari lokasi aktif TERDEKAT dari posisi user (Haversine).
 * Client mirror dari match_attendance_location di server — server tetap
 * otoritas final, fungsi ini hanya untuk tampilan & pra-cek yang jujur.
 * @returns {Promise<{location, distance}>}
 */
export async function getNearestLocation(userLat, userLon) {
  const locations = await getActiveLocations();
  let best = locations[0];
  let bestDistance = calculateDistance(userLat, userLon, best.latitude, best.longitude);
  for (let i = 1; i < locations.length; i++) {
    const d = calculateDistance(userLat, userLon, locations[i].latitude, locations[i].longitude);
    if (d < bestDistance) {
      best = locations[i];
      bestDistance = d;
    }
  }
  return { location: best, distance: bestDistance };
}

/**
 * Ambil radius meter
 */
export async function getRadiusMeter() {
  const loc = await getPuskesmasLocation();
  return loc.radius_meter;
}

/**
 * Hitung jarak dalam meter (Haversine formula)
 */
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Cek apakah user dalam radius lokasi aktif TERDEKAT
 * + ANTI FAKE GPS DETECTION
 * Bentuk return dipertahankan; ditambah matchedLocation (lokasi yang dinilai).
 */
export async function isWithinRadius(userLat, userLon, accuracy, altitude) {
  const { location: nearest, distance } = await getNearestLocation(userLat, userLon);

  // === ANTI FAKE GPS HEURISTIK ===
  // 1. Akurasi terlalu sempurna (< 5 meter) = curiga Fake GPS
  // 2. Altitude null/0 = curiga Fake GPS (GPS asli biasanya punya ketinggian)
  const isSuspiciousAccuracy = accuracy && accuracy < 5;
  const isSuspiciousAltitude = altitude === null || altitude === 0 || altitude === undefined;
  const isFakeGPS = isSuspiciousAccuracy || isSuspiciousAltitude;

  return {
    withinRadius: distance <= nearest.radius_meter,
    distance: Math.round(distance),
    puskesmasName: nearest.name,
    radius: nearest.radius_meter,
    matchedLocation: nearest,
    isFakeGPS: isFakeGPS,
    accuracy: accuracy,
    altitude: altitude,
  };
}

/**
 * Ambil absensi hari ini
 */
export async function getTodayAttendance(userId) {
  const today = new Date().toISOString().split("T")[0];
  const { data, error } = await supabase
    .from("attendance")
    .select("*")
    .eq("user_id", userId)
    .eq("date", today)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Clock In — otomatis hitung terlambat dari shift schedule
 */
export async function clockIn(userId, location) {
  // Ambil server time WITA (timeout + retry 1x bila jaringan gagal)
  const { data: serverNow, error: timeErr } = await runSupabaseRequest((signal) =>
    supabase.rpc("get_server_time").abortSignal(signal));
  if (timeErr) throw timeErr;
  const now = new Date(serverNow);
  const witaMs = now.getTime() + (8 * 60 * 60 * 1000);
  const witaDate = new Date(witaMs);
  const today = witaDate.toISOString().split("T")[0];

  // Ambil jadwal shift hari ini
  let isLate = false;
  let lateMinutes = 0;
  let attendanceStatus = "hadir";
  let shiftCode = null;

  const { data: schedule } = await supabase
    .from("employee_schedules")
    .select("shift_code")
    .eq("user_id", userId)
    .eq("date", today)
    .maybeSingle();

	  if (!schedule?.shift_code) {
	    throw new Error("Tidak ada jadwal kerja hari ini");
	  }

  shiftCode = schedule.shift_code;
  const dayOfWeek = (witaDate.getUTCDay() + 6) % 7; // Senin=0

  const { data: shiftSched } = await supabase
    .from("shift_schedules")
    .select("start_time, latest_check_in, is_working_day")
    .eq("shift_code", shiftCode)
    .eq("day_of_week", dayOfWeek)
    .single();

  if (shiftSched?.start_time) {
    let effectiveStart = shiftSched.start_time;
    let effectiveLatest = shiftSched.latest_check_in;

    // Fallback kalo start_time '00:00' (non-working day), ambil jam asli dari hari kerja
    if (effectiveStart === '00:00' || !shiftSched.is_working_day) {
      const { data: workingSched } = await supabase
        .from("shift_schedules")
        .select("start_time, latest_check_in")
        .eq("shift_code", shiftCode)
        .eq("is_working_day", true)
        .limit(1)
        .maybeSingle();

      if (workingSched) {
        effectiveStart = workingSched.start_time;
        effectiveLatest = workingSched.latest_check_in || workingSched.start_time;
      }
    }

    const witaHour = witaDate.getUTCHours();
    const witaMinute = witaDate.getUTCMinutes();
    const totalWitaMinutes = witaHour * 60 + witaMinute;

    const [lh, lm] = (effectiveLatest || effectiveStart).split(":").map(Number);
    const lateThreshold = lh * 60 + lm;

    isLate = totalWitaMinutes > lateThreshold;
    const [sh, sm] = effectiveStart.split(":").map(Number);
    lateMinutes = isLate ? totalWitaMinutes - (sh * 60 + sm) : 0;
	    attendanceStatus = isLate ? "terlambat" : "hadir";
	  }

	  let { data, error } = await runSupabaseRequest((signal) => supabase
    .from("attendance")
    .insert({
      user_id: userId,
      date: today,
      clock_in_time: now.toISOString(),
      clock_out_time: null,
      location_in: location,
      selfie_in_url: null,
      attendance_status: attendanceStatus,
      shift_code: shiftCode,
      is_late: isLate,
      late_minutes: lateMinutes,
      schedule_match: !!schedule,
    })
    .select()
    .single()
    .abortSignal(signal));

  // Bila insert pertama ternyata berhasil tapi responsnya hilang, retry
  // menabrak UNIQUE(user_id, date) — baris sudah tercatat, anggap sukses.
  if (error?.code === "23505") {
    const { data: existing, error: fetchErr } = await supabase
      .from("attendance")
      .select()
      .eq("user_id", userId)
      .eq("date", today)
      .single();
    if (!fetchErr && existing) {
      data = existing;
      error = null;
    }
  }

  if (error) throw error;

  await supabase.rpc('log_audit', {
    p_action: 'CLOCK_IN',
    p_description: `Clock in berhasil`,
    p_entity_type: 'attendance',
    p_entity_id: data.id,
    p_metadata: { location, server_time: data.clock_in_time, is_late: isLate, late_minutes: lateMinutes }
  }).catch(() => {});

  return data;
}

/**
 * Clock Out
 */
export async function clockOut(userId, location) {
  const today = new Date().toISOString().split("T")[0];

  const { data, error } = await runSupabaseRequest((signal) => supabase
    .from("attendance")
    .update({
      location_out: location,
      selfie_out_url: null,
    })
    .eq("user_id", userId)
    .eq("date", today)
    .select()
    .single()
    .abortSignal(signal));

  if (error) throw error;

  await supabase.rpc('log_audit', {
    p_action: 'CLOCK_OUT',
    p_description: `Clock out berhasil`,
    p_entity_type: 'attendance',
    p_entity_id: data.id,
    p_metadata: { location, server_time: data.clock_out_time }
  }).catch(() => {});

  return data;
}

/**
 * Riwayat absensi.
 * Kolom eksplisit: JSONB `client_integrity` + `location_out` tidak diambil
 * karena tidak dipakai halaman ini. `location_in` diambil karena sheet
 * detail (EmployeeHistoryAll) membaca `location_in.matched_location_name`.
 */
export async function getAttendanceHistory(userId, limit = 30, dateFrom, dateTo) {
  let query = supabase
    .from("attendance")
    .select("id, date, attendance_status, is_late, late_minutes, shift_code, clock_in_time, clock_out_time, notes, location_in, is_field_attendance, field_reason, field_review_status, field_latitude, field_longitude")
    .eq("user_id", userId)
    .order("date", { ascending: false });

  if (dateFrom && dateTo) {
    query = query.gte("date", dateFrom).lte("date", dateTo);
  } else {
    query = query.limit(limit);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

/**
 * Jam server sebagai Date (fallback jam perangkat bila RPC mengembalikan null).
 * Sama dengan pola `new Date(data || Date.now())` yang dipakai halaman.
 */
export async function getServerTime() {
  const { data, error } = await supabase.rpc("get_server_time");
  if (error) throw error;
  return new Date(data || Date.now());
}

/** Status hari ini dari RPC get_today_status (absen hari ini + jadwal + baris kemarin). */
export async function getTodayStatus(userId) {
  const { data, error } = await supabase.rpc("get_today_status", { p_user: userId });
  if (error) throw error;
  return data || {};
}

/** Jadwal shift satu pegawai pada rentang tanggal (date, shift_code). */
export async function getMySchedules(userId, dateFrom, dateTo) {
  const { data, error } = await supabase
    .from("employee_schedules")
    .select("date, shift_code")
    .eq("user_id", userId)
    .gte("date", dateFrom)
    .lte("date", dateTo);
  if (error) throw error;
  return data || [];
}

/** Jadwal shift semua pegawai pada rentang tanggal (user_id, date, shift_code). */
export async function getSchedulesInRange(dateFrom, dateTo) {
  const { data, error } = await supabase
    .from("employee_schedules")
    .select("user_id, date, shift_code")
    .gte("date", dateFrom)
    .lte("date", dateTo);
  if (error) throw error;
  return data || [];
}

/** Semua aturan shift (dipakai riwayat, dashboard, pantauan hari ini). */
export async function getShiftSchedules() {
  const { data, error } = await supabase
    .from("shift_schedules")
    .select("shift_code, day_of_week, start_time, end_time, crosses_midnight, is_working_day");
  if (error) throw error;
  return data || [];
}

/** Master shift instansi (code, name, is_active), urut kode. */
export async function getShiftsMaster() {
  const { data, error } = await supabase
    .from("shifts")
    .select("code, name, is_active")
    .order("code");
  if (error) throw error;
  return data || [];
}

/** Absensi satu pegawai pada rentang tanggal (kolom ringkas untuk statistik bulan). */
export async function getMonthAttendance(userId, dateFrom, dateTo) {
  const { data, error } = await supabase
    .from("attendance")
    .select("date, attendance_status, shift_code")
    .eq("user_id", userId)
    .gte("date", dateFrom)
    .lte("date", dateTo);
  if (error) throw error;
  return data || [];
}

/** Satu halaman absensi semua pegawai pada rentang tanggal, join profil.
 * Status "sanggah" adalah turunan dari notes (bukan kolom) sehingga tidak
 * bisa difilter di server — pemanggil menyaringnya sendiri dari halaman. */
export async function getAttendancePage({ dateFrom, dateTo, page = 1, pageSize = 50, status = "" }) {
  const from = Math.max(0, (page - 1) * pageSize);
  let query = supabase
    .from("attendance")
    .select("id, user_id, date, attendance_status, is_late, late_minutes, clock_in_time, clock_out_time, notes, shift_code, location_in, offline_recorded, synced_at, is_field_attendance, field_reason, field_review_status, field_latitude, field_longitude, field_accuracy, field_reviewed_at, field_review_note, profiles(full_name, position, avatar_url)", { count: "exact" })
    .gte("date", dateFrom)
    .lte("date", dateTo)
    .order("date", { ascending: false })
    .order("clock_in_time", { ascending: false })
    .range(from, from + pageSize - 1);
  if (status && status !== "sanggah") query = query.eq("attendance_status", status);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

/** Absensi semua pegawai pada rentang tanggal, join profil (riwayat admin).
 * Diambil per halaman 500 lewat getAttendancePage — tanpa cap 1000 diam-diam.
 * Full fetch dipertahankan karena halaman menggabungkan baris alpha turunan
 * dari jadwal (urut gabungan tidak bisa dipaginasi server-side begitu saja). */
export async function getAttendanceRange(dateFrom, dateTo) {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total) {
    const { rows, total: t } = await getAttendancePage({ dateFrom, dateTo, page, pageSize: 500 });
    total = t;
    all.push(...rows);
    if (rows.length === 0) break;
    page += 1;
  }
  return all;
}

/** Absensi hari ini semua pegawai, join profil (panel pantauan hari ini). */
export async function getTodayAttendanceDetailed(date) {
  const { data, error } = await supabase
    .from("attendance")
    .select("user_id, attendance_status, clock_in_time, clock_out_time, notes, location_in, face_verified, face_distance, face_fail_reason, is_field_attendance, field_review_status, profiles(full_name, position, avatar_url)")
    .eq("date", date);
  if (error) throw error;
  return data || [];
}

/** Daftar anggota (id, nama, jabatan, avatar) — untuk nama baris turunan. */
export async function getProfilesBasic() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, position, avatar_url");
  if (error) throw error;
  return data || [];
}

/** Absensi semua pegawai pada tanggal-tanggal tertentu (status ringkas). */
export async function getAttendanceForDates(dates) {
  const { data, error } = await supabase
    .from("attendance")
    .select("user_id, attendance_status, date")
    .in("date", dates);
  if (error) throw error;
  return data || [];
}

/** Jumlah anggota (count exact). */
export async function getProfilesCount() {
  const { count, error } = await supabase
    .from("profiles")
    .select("id", { count: "exact" });
  if (error) throw error;
  return count || 0;
}

/** Absensi terbaru hari ini (limit N, join profil) — tabel "terbaru" kepala unit. */
export async function getTodayAttendanceRecent(date, limit = 8) {
  const { data, error } = await supabase
    .from("attendance")
    .select("*, profiles(full_name, position)")
    .eq("date", date)
    .order("clock_in_time", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

/**
 * Detail shift pribadi pada satu tanggal: kode + nama + jam.
 * Null bila tidak ada jadwal hari itu.
 */
export async function getMyShiftDetail(userId, date, dayOfWeek) {
  const { data: sched, error } = await supabase
    .from("employee_schedules")
    .select("shift_code")
    .eq("user_id", userId)
    .eq("date", date)
    .maybeSingle();
  if (error) throw error;
  if (!sched) return null;
  const [{ data: shiftInfo }, { data: scheduleDetail }] = await Promise.all([
    supabase.from("shifts").select("name").eq("code", sched.shift_code).single(),
    supabase.from("shift_schedules")
      .select("start_time, end_time, latest_check_in, is_working_day")
      .eq("shift_code", sched.shift_code)
      .eq("day_of_week", dayOfWeek)
      .single(),
  ]);
  return {
    code: sched.shift_code,
    name: shiftInfo?.name || sched.shift_code,
    ...scheduleDetail,
  };
}

/** Aturan shift satu kode, baris paling awal (start_time) — untuk header profil. */
export async function getShiftScheduleByCode(shiftCode) {
  const { data, error } = await supabase
    .from("shift_schedules")
    .select("shift_code, start_time, end_time")
    .eq("shift_code", shiftCode)
    .order("start_time")
    .limit(1);
  if (error) throw error;
  return data?.[0] || null;
}

/** Jumlah kehadiran per tanggal (hadir/terlambat) untuk grafik 7 hari. */
export async function getWeeklyAttendance(dates) {
  const { data, error } = await supabase
    .from("attendance")
    .select("date")
    .in("date", dates)
    .in("attendance_status", ["hadir", "terlambat"]);
  if (error) throw error;
  return data || [];
}

/**
 * Validasi lokasi di SERVER via RPC
 * Klien KIRIM koordinat → Server VALIDASI radius → Kembalikan hasil
 * Tidak bisa diakali dengan manipulasi client-side
 */
export async function verifyLocationServer(latitude, longitude, accuracy) {
  try {
    const { data, error } = await supabase.rpc('verify_attendance_location', {
      p_latitude: latitude,
      p_longitude: longitude,
      p_accuracy: accuracy,
    });
    if (error) throw error;
    return data;
  } catch (err) {
    console.error("Server location verification failed:", err);
    return null;
  }
}

// ── Absen luar (Model 1) — tinjauan admin ──────────────────────────────────
// Kolom field di-select eksplisit di atas (getAttendanceHistory /
// getAttendancePage) supaya riwayat pegawai & admin bisa menampilkan badge
// "Luar" + status review tanpa query tambahan.

const FIELD_SELECT = "id, user_id, date, clock_in_time, clock_out_time, attendance_status, is_late, late_minutes, shift_code, location_in, location_out, selfie_in_url, selfie_out_url, face_verified, face_distance, is_field_attendance, field_reason, field_latitude, field_longitude, field_accuracy, field_review_status, field_reviewed_at, field_review_note, profiles(full_name, position, avatar_url)";

/** Satu halaman absen luar (admin), pending dulu, terbaru dulu. */
export async function getFieldAttendancePage({ status = "pending", page = 1, pageSize = 50 } = {}) {
  const from = Math.max(0, (page - 1) * pageSize);
  let query = supabase
    .from("attendance")
    .select(FIELD_SELECT, { count: "exact" })
    .eq("is_field_attendance", true)
    .order("date", { ascending: false })
    .order("clock_in_time", { ascending: false })
    .range(from, from + pageSize - 1);
  if (status) query = query.eq("field_review_status", status);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

/** Jumlah absen luar per status review — untuk kartu KPI admin. */
export async function getFieldAttendanceCounts() {
  const results = await Promise.all(
    ["pending", "approved", "rejected"].map((st) =>
      supabase.from("attendance").select("id", { count: "exact", head: true })
        .eq("is_field_attendance", true).eq("field_review_status", st)
    )
  );
  const counts = {};
  ["pending", "approved", "rejected"].forEach((st, i) => {
    const { count, error } = results[i];
    if (error) throw error;
    counts[st] = count ?? 0;
  });
  counts.total = counts.pending + counts.approved + counts.rejected;
  return counts;
}

// RPC mengembalikan { success, error?, message? } (pola callLeaveRpc).
export async function reviewFieldAttendance(id, { status, note = null } = {}) {
  if (!id || typeof id !== "string") throw new Error("ID absensi tidak valid");
  if (!["approved", "rejected"].includes(status)) throw new Error("Status review tidak valid");
  if (status === "rejected" && !(note || "").trim()) throw new Error("Alasan penolakan wajib diisi");
  const { data, error } = await runSupabaseRequest((signal) => supabase
    .rpc("review_field_attendance", {
      p_attendance_id: id,
      p_status: status,
      p_note: (note || "").trim() || null,
    })
    .abortSignal(signal));
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal meninjau absen luar");
  return data;
}

// ✅ Export untuk kompatibilitas
export const PUSKESMAS_LOCATION = DEFAULT_PUSKESMAS_LOCATION;
export const RADIUS_METER = DEFAULT_RADIUS_METER;