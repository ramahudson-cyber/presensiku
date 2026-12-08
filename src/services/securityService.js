// src/services/securityService.js
import { supabase } from "../lib/supabase";

const EVENTS_SELECT = "id, user_id, created_at, event_type, severity, platform, signal, violations, accuracy, latitude, longitude, device_visitor_id, app_version_code, runtime";
const FLAGGED_SELECT = "id, user_id, date, clock_in_time, clock_out_time, attendance_status, device_name, device_visitor_id, client_integrity, integrity_verdict, location_in";

/** Satu halaman event keamanan absensi pada rentang waktu (ISO), terbaru dulu. */
export async function getSecurityEventsPage({ fromIso, toIso, page = 1, pageSize = 50, eventType = "", severity = "" } = {}) {
  const from = Math.max(0, (page - 1) * pageSize);
  let query = supabase
    .from("attendance_security_events")
    .select(EVENTS_SELECT, { count: "exact" })
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (eventType) query = query.eq("event_type", eventType);
  if (severity) query = query.eq("severity", severity);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

/** Event keamanan absensi pada rentang waktu (ISO), terbaru dulu.
 * Dipakai saat pencarian nama aktif — nama tidak ada di tabel ini, jadi
 * pencarian disaring di client atas seluruh hasil (diambil per halaman). */
export async function getSecurityEvents(fromIso, toIso) {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total) {
    const { rows, total: t } = await getSecurityEventsPage({ fromIso, toIso, page, pageSize: 500 });
    total = t;
    all.push(...rows);
    if (rows.length === 0) break;
    page += 1;
  }
  return all;
}

/** Satu halaman baris absensi bertanda mock-GPS pada rentang tanggal. */
export async function getMockFlaggedAttendancePage({ dateFrom, dateTo, page = 1, pageSize = 50 } = {}) {
  const from = Math.max(0, (page - 1) * pageSize);
  const { data, count, error } = await supabase
    .from("attendance")
    .select(FLAGGED_SELECT, { count: "exact" })
    .eq("mock_flag", true)
    .gte("date", dateFrom)
    .lte("date", dateTo)
    .order("date", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

/** Baris absensi bertanda mock-GPS pada rentang tanggal (mode pencarian nama). */
export async function getMockFlaggedAttendance(dateFrom, dateTo) {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total) {
    const { rows, total: t } = await getMockFlaggedAttendancePage({ dateFrom, dateTo, page, pageSize: 500 });
    total = t;
    all.push(...rows);
    if (rows.length === 0) break;
    page += 1;
  }
  return all;
}

/** Ringkasan keamanan (kolom minimal, tanpa JSONB signal) — untuk kartu
 * ringkasan, agar paginasi daftar tidak merusak angka "hari ini / terlibat". */
export async function getSecurityEventsSummary(fromIso, toIso) {
  const all = [];
  let page = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("attendance_security_events")
      .select("id, user_id, created_at, severity")
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: false })
      .range(page * 500, page * 500 + 499);
    if (error) throw error;
    all.push(...(data || []));
    if ((data || []).length < 500) break;
    page += 1;
  }
  return all;
}

/** user_id unik dari absen berflag pada rentang tanggal (kolom minimal,
 * untuk kartu "Pegawai Terlibat" tanpa mengunduh seluruh baris berflag). */
export async function getFlaggedUserIds(dateFrom, dateTo) {
  const ids = new Set();
  let page = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("attendance")
      .select("user_id")
      .eq("mock_flag", true)
      .gte("date", dateFrom)
      .lte("date", dateTo)
      .range(page * 500, page * 500 + 499);
    if (error) throw error;
    (data || []).forEach((r) => r.user_id && ids.add(r.user_id));
    if ((data || []).length < 500) break;
    page += 1;
  }
  return [...ids];
}
