import { supabase } from "../lib/supabase";
import { monthRange } from "../lib/shiftTime";
import { compressImage } from "../lib/imageCompress";
import { runSupabaseRequest } from "../lib/supabaseRequest";

export const LEAVE_TYPES = [
  { value: "izin", label: "Izin" },
  { value: "sakit", label: "Sakit" },
];

export async function createLeaveRequest({ userId, type, startDate, endDate, reason, attachmentUrl = null }) {
  if (!userId) throw new Error("User tidak dikenali");
  if (!["izin", "sakit"].includes(type)) throw new Error("Jenis permohonan tidak valid");
  if (!startDate || !endDate) throw new Error("Tanggal wajib diisi");
  if (endDate < startDate) throw new Error("Tanggal selesai tidak boleh sebelum tanggal mulai");
  if (!reason?.trim()) throw new Error("Alasan wajib diisi");

  // Timeout 15 detik, TANPA retry: leave_requests tidak punya UNIQUE
  // constraint, jadi retry setelah respons hilang bisa dobel mengajukan.
  const { data, error } = await runSupabaseRequest((signal) => supabase
    .from("leave_requests")
    .insert({
      user_id: userId,
      leave_type: type,
      total_days: countLeaveDays(startDate, endDate),
      start_date: startDate,
      end_date: endDate,
      reason: reason.trim(),
      attachment_url: attachmentUrl,
    })
    .select()
    .single()
    .abortSignal(signal), { retries: 0 });

  if (error) throw error;
  return data;
}

// Upload lampiran izin/sakit (foto surat dokter) ke bucket 'sanggahan'.
// Policy bucket mengizinkan insert authenticated user; cron retensi 365 hari
// ikut menata file di bucket ini (pola sama dengan bukti sanggahan).
export async function uploadLeaveAttachment(userId, file) {
  // maxBytes 512 KB: penjaga bila kompresi gagal (HEIC) sehingga foto asli
  // 2-5 MB tidak ikut masuk storage dan memakan kuota selamanya.
  const compressed = await compressImage(file, { maxSize: 1024, quality: 0.75, maxBytes: 512 * 1024 });
  const ext = compressed.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${userId}/leave_${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from("sanggahan")
    .upload(path, compressed, {
      upsert: true,
      contentType: compressed.type || "image/jpeg",
      cacheControl: "604800",
    });
  if (error) {
    const msg = /size|too large/i.test(error.message)
      ? "Ukuran foto melebihi 2MB"
      : /mime|type/i.test(error.message)
        ? "Format foto tidak didukung (JPG/PNG)"
        : error.message;
    throw new Error(msg);
  }
  const { data: { publicUrl } } = supabase.storage.from("sanggahan").getPublicUrl(path);
  return publicUrl;
}

export async function getMyLeaveRequests(userId) {
  const { data, error } = await supabase
    .from("leave_requests")
    .select("id, leave_type, start_date, end_date, total_days, reason, attachment_url, status, rejection_reason, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) throw error;
  return data || [];
}

const LEAVE_SELECT = "id, leave_type, start_date, end_date, total_days, reason, attachment_url, status, rejection_reason, created_at, profiles!leave_requests_user_id_fkey(full_name, username, department)";

const withMonth = (query, month) => {
  if (!month) return query;
  const { from, to } = monthRange(month);
  return query.gte("created_at", from).lt("created_at", to);
};

/** Satu halaman permohonan izin/sakit (admin), terbaru dulu. */
export async function getLeaveRequestsPage({ status = null, page = 1, pageSize = 50, month = null, type = null } = {}) {
  const from = Math.max(0, (page - 1) * pageSize);
  let query = supabase
    .from("leave_requests")
    .select(LEAVE_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (status) query = query.eq("status", status);
  if (type) query = query.eq("leave_type", type);
  query = withMonth(query, month);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

/** Jumlah permohonan per status — untuk kartu statistik (tidak ikut halaman). */
export async function getLeaveCounts(month = null) {
  const results = await Promise.all(
    ["pending", "approved", "rejected"].map((st) =>
      withMonth(supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", st), month)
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

/** Jumlah permohonan per jenis (izin/sakit/cuti) untuk satu status + bulan —
 *  dipakai label tab tersegmentasi. `status` null = semua status. */
export async function getLeaveTypeCounts({ month = null, status = "pending" } = {}) {
  const results = await Promise.all(
    ["izin", "sakit", "cuti"].map((t) => {
      let q = supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("leave_type", t);
      if (status) q = q.eq("status", status);
      return withMonth(q, month);
    })
  );
  const counts = {};
  ["izin", "sakit", "cuti"].forEach((t, i) => {
    const { count, error } = results[i];
    if (error) throw error;
    counts[t] = count ?? 0;
  });
  return counts;
}

export async function getLeaveRequests(status, month = null) {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total) {
    const { rows, total: t } = await getLeaveRequestsPage({ status, page, pageSize: 200, month });
    total = t;
    all.push(...rows);
    if (rows.length === 0) break;
    page += 1;
  }
  return all;
}

// RPC mengembalikan { success, error?, message?, created?, skipped? }
async function callLeaveRpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal memproses permohonan");
  return data;
}

// Guard for UUID validation — prevents "invalid input syntax for type uuid: null"
function guardUuid(id, label) {
  if (!id || typeof id !== "string" || id === "null" || id === "undefined") {
    throw new Error(`${label} tidak valid`);
  }
}

export const approveLeaveRequest = (id) => {
  guardUuid(id, "ID permohonan");
  return callLeaveRpc("approve_leave_request", { p_request_id: id });
};

export const rejectLeaveRequest = (id, reason) => {
  guardUuid(id, "ID permohonan");
  return callLeaveRpc("reject_leave_request", { p_request_id: id, p_reason: reason || null });
};

export async function cancelLeaveRequest(id) {
  if (!id || typeof id !== "string" || id === "null" || id === "undefined") {
    throw new Error("ID permohonan tidak valid");
  }
  const { error } = await supabase.from("leave_requests").delete().eq("id", id);
  if (error) throw error;
}

export function countLeaveDays(startDate, endDate) {
  const ms = new Date(endDate) - new Date(startDate);
  return Math.floor(ms / 86400000) + 1;
}
