// src/services/attendanceservice.js
import { supabase } from "../lib/supabase";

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
    const { data, error } = await supabase.rpc('get_active_location');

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
  // Ambil server time WITA
  const { data: serverNow, error: timeErr } = await supabase.rpc("get_server_time");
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

	  const { data, error } = await supabase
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
    .single();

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

  const { data, error } = await supabase
    .from("attendance")
    .update({
      location_out: location,
      selfie_out_url: null,
    })
    .eq("user_id", userId)
    .eq("date", today)
    .select()
    .single();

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
    .select("id, date, attendance_status, is_late, late_minutes, shift_code, clock_in_time, clock_out_time, notes, location_in")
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

// ✅ Export untuk kompatibilitas
export const PUSKESMAS_LOCATION = DEFAULT_PUSKESMAS_LOCATION;
export const RADIUS_METER = DEFAULT_RADIUS_METER;