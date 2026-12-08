// src/services/overtimeService.js
// Wrapper RPC sistem lembur. Semua tulisan lewat RPC SECURITY DEFINER —
// angka uang dihitung di server, klien tidak pernah mengirim nominal.
import { supabase } from "../lib/supabase";
import { compressImage } from "../lib/imageCompress";
import { getSetting, setSettingValue } from "../lib/settings";
import { getWitaDateKey } from "../lib/shiftTime";

const OVERTIME_BUCKET = "overtime";

// ---- Settings lembur (custom oleh admin per instansi) ----------------
export const DEFAULT_OVERTIME_CONFIG = {
  rate_per_hour: 15000,
  min_minutes: 30,
  max_hours_per_day: 4,
};

export async function getOvertimeConfig() {
  const [rate, minMin, maxHours] = await Promise.all([
    getSetting("overtime_rate_per_hour", String(DEFAULT_OVERTIME_CONFIG.rate_per_hour)),
    getSetting("overtime_min_minutes", String(DEFAULT_OVERTIME_CONFIG.min_minutes)),
    getSetting("overtime_max_hours_per_day", String(DEFAULT_OVERTIME_CONFIG.max_hours_per_day)),
  ]);
  const num = (v, d) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };
  return {
    rate_per_hour: num(rate, DEFAULT_OVERTIME_CONFIG.rate_per_hour),
    min_minutes: num(minMin, DEFAULT_OVERTIME_CONFIG.min_minutes),
    max_hours_per_day: num(maxHours, DEFAULT_OVERTIME_CONFIG.max_hours_per_day),
  };
}

export async function saveOvertimeConfig({ rate_per_hour, min_minutes, max_hours_per_day }) {
  await setSettingValue("overtime_rate_per_hour", String(rate_per_hour), "overtime");
  await setSettingValue("overtime_min_minutes", String(min_minutes), "overtime");
  await setSettingValue("overtime_max_hours_per_day", String(max_hours_per_day), "overtime");
}

// ---- Helper: pastikan hasil RPC sukses, else throw pesan Indonesia ----
function unwrap(data) {
  if (data?.success === false) throw new Error(data.error || "Gagal memproses lembur");
  return data;
}

// ---- Pegawai ----------------------------------------------------------
export async function createOvertimeRequest({ date, start_time, end_time, reason, attachmentUrl }) {
  const params = {
    p_date: date,
    p_start_time: start_time,
    p_end_time: end_time,
    p_reason: reason || null,
  };
  // Kirim argumen foto hanya bila ada. Pengajuan tanpa foto tetap memakai
  // RPC lama (4 arg), jadi tidak bergantung pada migration baru.
  if (attachmentUrl) params.p_attachment_url = attachmentUrl;
  const { data, error } = await supabase.rpc("create_overtime_request", params);
  if (error) throw error;
  return unwrap(data);
}

// Upload foto dokumentasi lembur ke bucket 'overtime' (folder per user).
// Kompres dulu agar kuota storage tidak cepat penuh.
// Anti-boros egress: nama file selalu unik + objek tidak pernah ditimpa,
// sehingga aman di-cache CDN setahun penuh (cacheControl 1 tahun) —
// dilihat berapa kali pun oleh siapa pun, origin tidak diunduh ulang.
export async function uploadOvertimeEvidence(userId, file) {
  if (!userId) throw new Error("Pengguna belum terautentikasi");
  const compressed = await compressImage(file, { maxSize: 1024, quality: 0.75, maxBytes: 512 * 1024 });
  const ext = compressed.name.split(".").pop()?.toLowerCase() || "jpg";
  const suffix = Math.random().toString(36).slice(2, 8);
  const path = `${userId}/${Date.now()}-${suffix}.${ext}`;
  const { error } = await supabase.storage
    .from(OVERTIME_BUCKET)
    .upload(path, compressed, {
      upsert: false,
      contentType: compressed.type || "image/jpeg",
      cacheControl: "31536000",
    });
  if (error) {
    const msg = /size|too large/i.test(error.message)
      ? "Ukuran foto melebihi 5MB"
      : /mime|type/i.test(error.message)
        ? "Format foto tidak didukung (JPG/PNG/WebP)"
        : error.message;
    throw new Error(msg);
  }
  const { data: { publicUrl } } = supabase.storage.from(OVERTIME_BUCKET).getPublicUrl(path);
  return publicUrl;
}

export async function getMyOvertimeRequests() {
  const { data, error } = await supabase
    .from("overtime_requests")
    .select("id, date, start_time, end_time, reason, requested_hours, approved_hours, pay_rate_per_hour, pay_amount, pay_mode, fixed_amount, status, rejection_reason, attachment_url, created_at")
    .order("date", { ascending: false })
    .order("start_time", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data || [];
}

/**
 * Status bukti kehadiran untuk setiap tanggal lembur.
 *
 * Server membayar lembur (migration 20261130010000):
 *   - tidak ada absen masuk   → tidak dibayar (Rp0)
 *   - ada masuk, tanpa pulang → HANGUS (Rp0); kembali setelah koreksi
 *                               "Tidak Absen Pulang" disetujui admin
 *   - ada masuk + pulang      → dibayar penuh (dikurangi potongan telat)
 *
 * PENTING: tanggal yang BELUM TERJADI tidak boleh dinilai "absent". Lembur
 * yang dijadwalkan besok belum tentu tidak dikerjakan — menandainya tidak
 * dibayar akan menyesatkan. Tanggal seperti itu berstatus "pending".
 *
 * Return: Map<date, "full" | "no_checkout" | "absent" | "pending">
 */
export async function getOvertimePayEvidence(userId, dates, todayWita = null) {
  const list = [...new Set((dates || []).filter(Boolean))];
  if (!userId || list.length === 0) return new Map();

  const today = todayWita || getWitaDateKey(new Date());

  const { data, error } = await supabase
    .from("attendance")
    .select("date, clock_in_time, clock_out_time")
    .eq("user_id", userId)
    .in("date", list);
  if (error) throw error;

  const rows = new Map((data || []).map((r) => [r.date, r]));
  const map = new Map();
  for (const date of list) {
    const r = rows.get(date);
    const hasIn = !!r?.clock_in_time;
    const hasOut = !!r?.clock_out_time;
    if (hasIn && hasOut) map.set(date, "full");
    else if (hasIn) map.set(date, "no_checkout");
    else if (today && date > today) map.set(date, "pending"); // belum terjadi
    else map.set(date, "absent");
  }
  return map;
}

/**
 * Telat lembur per tanggal (migration 20261129000000): guard mencatat
 * late_minutes = menit absen masuk − jam mulai slot lembur terawal.
 * Potongan telat masuk slip gaji (late_tiers), bukan pengurang uang lembur.
 *
 * Return: Map<date, { isLate: boolean, lateMinutes: number }> — hanya
 * tanggal dengan is_late=true yang ada di map.
 */
export async function getOvertimeLateEvidence(userId, dates) {
  const list = [...new Set((dates || []).filter(Boolean))];
  if (!userId || list.length === 0) return new Map();
  const { data, error } = await supabase
    .from("attendance")
    .select("date, is_late, late_minutes")
    .eq("user_id", userId)
    .eq("is_late", true)
    .in("date", list);
  if (error) throw error;
  return new Map(
    (data || []).map((r) => [r.date, { isLate: !!r.is_late, lateMinutes: Number(r.late_minutes || 0) }])
  );
}

/**
 * Tanggal lembur yang dibayar (penuh maupun dipotong).
 * Dipertahankan demi kompatibilitas pemanggil lama.
 *
 * Return: Set<string> berisi `YYYY-MM-DD`.
 */
export async function getPaidOvertimeDates(userId, dates, todayWita = null) {
  const evidence = await getOvertimePayEvidence(userId, dates, todayWita);
  return new Set(
    [...evidence]
      .filter(([, v]) => v === "full" || v === "no_checkout")
      .map(([k]) => k)
  );
}

// Detail satu pengajuan milik sendiri (RLS membatasi ke user yang login).
export async function getMyOvertimeRequest(id) {
  const { data, error } = await supabase
    .from("overtime_requests")
    .select("id, date, start_time, end_time, reason, requested_hours, approved_hours, pay_rate_per_hour, pay_amount, pay_mode, fixed_amount, status, rejection_reason, attachment_url, created_at, approved_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function cancelOvertimeRequest(requestId) {
  const { data, error } = await supabase.rpc("cancel_overtime_request", {
    p_request_id: requestId,
  });
  if (error) throw error;
  return unwrap(data);
}

// ---- Admin ------------------------------------------------------------
export async function getOvertimeRequests({ status = "", dateFrom = "", dateTo = "" } = {}) {
  let q = supabase
    .from("overtime_requests")
    .select("*, user:profiles!overtime_requests_user_id_fkey(id, full_name, username, position)")
    .order("date", { ascending: false })
    .order("start_time", { ascending: false })
    .limit(500);
  if (status) q = q.eq("status", status);
  if (dateFrom) q = q.gte("date", dateFrom);
  if (dateTo) q = q.lte("date", dateTo);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function reviewOvertimeRequest(requestId, action, { hours = null, rejectionReason = null, payMode = null, fixedAmount = null } = {}) {
  const { data, error } = await supabase.rpc("review_overtime_request", {
    p_request_id: requestId,
    p_action: action,
    p_hours: hours,
    p_rejection_reason: rejectionReason,
    p_pay_mode: payMode,
    p_fixed_amount: fixedAmount,
  });
  if (error) throw error;
  return unwrap(data);
}

// Admin membatalkan lembur yang SUDAH disetujui (hapus slot + slip draft
// bulan lembur dihitung ulang oleh RPC).
export async function adminCancelOvertime(requestId) {
  const { data, error } = await supabase.rpc("admin_cancel_overtime", {
    p_request_id: requestId,
  });
  if (error) throw error;
  return unwrap(data);
}

export async function adminCreateOvertime({ user_id, date, start_time, end_time, reason, pay_mode = "hourly", fixed_amount = null }) {
  const { data, error } = await supabase.rpc("admin_create_overtime", {
    p_user_id: user_id,
    p_date: date,
    p_start_time: start_time,
    p_end_time: end_time,
    p_reason: reason || null,
    p_pay_mode: pay_mode,
    p_fixed_amount: fixed_amount,
  });
  if (error) throw error;
  return unwrap(data);
}

// Jam selesai lembur APPROVED untuk user+tanggal (dipakai aturan batas absen
// pulang). Dua kelompok slot dikembalikan terpisah supaya pemanggil bisa
// menghitung waktu selesai efektif dengan benar:
//   plain = "HH:MM" terakhir slot sehari (end > start)
//   cross = "HH:MM" terakhir slot lintas tengah malam (end <= start → besok)
// Beberapa slot lembur per hari dimungkinkan (unique index user+date+start_time).
/** Slot lembur approved satu pegawai pada rentang tanggal (untuk kalender jadwal). */
export async function getMyApprovedOvertimeInRange(userId, dateFrom, dateTo) {
  const { data, error } = await supabase
    .from("overtime_requests")
    .select("date, start_time, end_time")
    .eq("user_id", userId)
    .eq("status", "approved")
    .gte("date", dateFrom)
    .lte("date", dateTo)
    .order("start_time");
  if (error) throw error;
  return data || [];
}

export async function getApprovedOvertimeSlots(userId, date) {
  if (!userId || !date) return null;
  const { data, error } = await supabase
    .from("overtime_requests")
    .select("start_time, end_time")
    .eq("user_id", userId)
    .eq("date", date)
    .eq("status", "approved");
  if (error) throw error;
  const valid = (data || [])
    .map((r) => ({ start: r.start_time || "", end: r.end_time || "" }))
    .filter((s) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s.end) && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s.start));
  if (valid.length === 0) return null;
  const maxOf = (arr) => arr.sort().pop() || null;
  return {
    // Slot approved terawal — dasar reminder & patokan telat lembur.
    start: valid.map((s) => s.start).sort()[0],
    plain: maxOf(valid.filter((s) => s.end > s.start).map((s) => s.end)),
    cross: maxOf(valid.filter((s) => s.end <= s.start).map((s) => s.end)),
  };
}

// Rekap uang lembur disetujui per pegawai untuk periode "YYYY-MM".
// Dipakai PayrollPage — read-only, tidak mengubah slip yang ada.
export async function getApprovedOvertimeTotals(period) {
  const from = `${period}-01`;
  const to = new Date(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)
    .toISOString()
    .slice(0, 10);
  const { data, error } = await supabase
    .from("overtime_requests")
    .select("user_id, approved_hours, pay_amount")
    .eq("status", "approved")
    .gte("date", from)
    .lte("date", to);
  if (error) throw error;
  const byUser = new Map();
  for (const r of data || []) {
    const prev = byUser.get(r.user_id) || { overtime_hours: 0, overtime_amount: 0 };
    prev.overtime_hours += Number(r.approved_hours || 0);
    prev.overtime_amount += Number(r.pay_amount || 0);
    byUser.set(r.user_id, prev);
  }
  return byUser;
}

// Overtime APPROVED per user+tanggal dalam rentang bebas (untuk export riwayat
// absensi). Multi-slot per hari dijumlahkan (unique index user+date+start_time).
// Return: Map<`${user_id}|${date}`, { hours, amount }>
export async function getApprovedOvertimeByDateRange(dateFrom, dateTo) {
  // Diambil per halaman 1000 — tanpa cap 2000 diam-diam. Full fetch tetap
  // perlu karena fungsi ini dipakai ekspor (menjumlah per user+tanggal).
  const all = [];
  let page = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("overtime_requests")
      .select("user_id, date, approved_hours, pay_amount")
      .eq("status", "approved")
      .gte("date", dateFrom)
      .lte("date", dateTo)
      .range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    all.push(...(data || []));
    if ((data || []).length < 1000) break;
    page += 1;
  }
  const data = all;
  const map = new Map();
  (data || []).forEach((r) => {
    const key = `${r.user_id}|${r.date}`;
    const cur = map.get(key) || { hours: 0, amount: 0 };
    cur.hours += Number(r.approved_hours || 0);
    cur.amount += Number(r.pay_amount || 0);
    map.set(key, cur);
  });
  return map;
}
