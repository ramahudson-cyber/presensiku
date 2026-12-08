import { supabase } from "../lib/supabase";
import { compressImage } from "../lib/imageCompress";
import { getShiftDefinition, isShiftEnded, getWitaDateKey } from "../lib/shiftTime";

const SANGGAHAN_BUCKET = "sanggahan";
const MIN_EARLY_NOTE = "Koreksi hanya untuk status Alpha/Terlambat.";

// ── Pegawai ────────────────────────────────────────────────────────────────

// Riwayat sanggahan milik user yang sedang login
export async function getMySanggahan() {
  const { data, error } = await supabase
    .from("sanggahan")
    .select("id, tanggal, old_status, reason, attachment_url, status, rejection_reason, jenis, cancel_reason, cancelled_at, created_at, reviewed_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data || [];
}

// Batas absen pulang (jam selesai shift + 1 jam) sudah terlewati?
// OvertimeEnd (HH:MM) = jam selesai lembur approved; bila ada, batas memakai
// jam selesai lembur + 1 jam (sama dengan effective_checkout_deadline di DB).
function isCheckoutDeadlinePassed(dateKey, shiftCode, defs, overtimeEnd = null) {
  const def = getShiftDefinition(defs || [], { date: dateKey, shift_code: shiftCode });
  if (!def?.end_time) return false;
  const dParts = String(dateKey).split("-").map(Number);
  const toMs = (hhmm) => {
    const m = String(hhmm).match(/^(\d{1,2}):(\d{2})/);
    if (!m || dParts.length !== 3) return null;
    let ms = Date.UTC(dParts[0], dParts[1] - 1, dParts[2], Number(m[1]), Number(m[2])) - 8 * 3600 * 1000;
    const st = String(def.start_time || "").match(/^(\d{1,2}):(\d{2})/);
    if (def.crosses_midnight && st) {
      const startMin = Number(st[1]) * 60 + Number(st[2]);
      if ((Number(m[1]) * 60 + Number(m[2])) <= startMin) ms += 86400000;
    }
    return ms;
  };
  const shiftEnd = toMs(def.end_time);
  const otEnd = overtimeEnd ? toMs(overtimeEnd) : null;
  const endAt = shiftEnd === null ? null : Math.max(shiftEnd, otEnd ?? shiftEnd);
  if (endAt === null) return false;
  return Date.now() > endAt + 3600000;
}

// Absensi milik user yang layak disanggah (Alpha/Terlambat/Tanpa Pulang,
// 60 hari terakhir)
export async function getMyDisputableAttendance(userId) {
  const from = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  // Hari ini (WITA) bisa jadi kandidat "tanpa pulang" bila batas absen
  // pulang (jam selesai shift + 1 jam) sudah terlewati — disaring di bawah.
  const todayWita = getWitaDateKey();
  const [{ data, error }, { data: allDateRows }, { data: noCheckoutRows, error: ncError }, { data: defs }] = await Promise.all([
    supabase
      .from("attendance")
      .select("id, date, attendance_status, is_late, late_minutes, shift_code, clock_out_time")
      .eq("user_id", userId)
      .in("attendance_status", ["alpha", "terlambat"])
      .gte("date", from)
      .order("date", { ascending: false }),
    // Semua tanggal yang sudah punya baris attendance (status apa pun) —
    // hari hadir/izin/sakit TIDAK boleh ter-derive sebagai alpha.
    supabase.from("attendance").select("date").eq("user_id", userId).gte("date", from),
    // Masuk tapi tidak pernah absen pulang — hari lampau selalu lolos;
    // HARI INI lolos hanya bila batas absen pulang sudah terlewati
    // (disaring di bawah memakai definisi shift).
    // `terlambat` ikut: satu hari bisa telat DAN lupa absen pulang, dan yang
    // perlu dikoreksi adalah absen pulangnya.
    supabase
      .from("attendance")
      .select("id, date, attendance_status, shift_code, late_minutes")
      .eq("user_id", userId)
      .in("attendance_status", ["hadir", "terlambat"])
      .not("clock_in_time", "is", null)
      .filter("clock_out_time", "is", null)
      .lte("date", todayWita)
      .gte("date", from)
      .order("date", { ascending: false }),
    supabase
      .from("shift_schedules")
      .select("shift_code, day_of_week, start_time, end_time, crosses_midnight, is_working_day"),
  ]);
  if (error) throw error;
  if (ncError) throw ncError;

  // Saring hari sama: hanya lolos bila batas absen pulang sudah terlewati.
  // Lembur approved memperpanjang batas → jendela sanggah ikut bergeser.
  const sameDayDates = (noCheckoutRows || []).filter((r) => r.date === todayWita).map((r) => r.date);
  let overtimeByDate = {};
  if (sameDayDates.length > 0) {
    const { data: otRows } = await supabase
      .from("overtime_requests")
      .select("date, end_time")
      .eq("status", "approved")
      .in("date", [...new Set(sameDayDates)]);
    (otRows || []).forEach((r) => {
      const prev = overtimeByDate[r.date];
      if (!prev || String(r.end_time) > String(prev)) overtimeByDate[r.date] = r.end_time;
    });
  }

  const ncFiltered = (noCheckoutRows || []).filter((r) => {
    if (r.date < todayWita) return true;
    if (r.date > todayWita) return false;
    return isCheckoutDeadlinePassed(r.date, r.shift_code, defs, overtimeByDate[r.date] || null);
  });

  // Telat dan tidak-absen-pulang pada tanggal yang sama adalah DUA koreksi
  // berbeda: admin harus melihat keduanya terpisah agar bisa menilai mana yang
  // benar-benar perlu dikoreksi (menyangkut kejujuran data). Karena itu baris
  // "tanpa_pulang" TIDAK menggantikan baris "terlambat" — keduanya tampil.
  const rows = (data || []).concat(
    ncFiltered.map((r) => ({ ...r, attendance_status: "tanpa_pulang" }))
  );

  // Hari alpha turunan: jadwal yang shift-nya sudah berakhir tanpa baris
  // attendance — konsisten dengan statistik dashboard. RPC create_sanggahan
  // menerima jalur jadwal ini (tanpa attendance_id).
  try {
    const { data: scheds } = await supabase
      .from("employee_schedules")
      .select("date, shift_code")
      .eq("user_id", userId)
      .gte("date", from);
    const now = new Date();
    const attended = new Set((allDateRows || []).map((r) => r.date));
    const derived = (scheds || [])
      .filter((s) => !attended.has(s.date) && isShiftEnded(
        s.date,
        getShiftDefinition(defs || [], s),
        now
      ))
      .map((s) => ({
        id: `sched-${s.date}`,
        date: s.date,
        attendance_status: "alpha",
        is_late: false,
        late_minutes: 0,
        shift_code: s.shift_code,
      }));
    return [...rows, ...derived].sort((a, b) => b.date.localeCompare(a.date));
  } catch (e) {
    console.error("Derive alpha sanggahan gagal, pakai attendance saja:", e);
    return rows;
  }
}

// Nilai jenis sanggahan (whitelist server: kolom `jenis` di tabel sanggahan)
const JENIS_VALUES = ["keterlambatan", "dinas_luar", "tidak_hadir", "kendala_sistem", "tidak_absen_pulang"];

// Data absensi milik user pada satu tanggal (untuk kartu "Data Absensi" di
// form sanggahan). Null bila tidak ada baris attendance pada tanggal itu.
export async function getAttendanceByDate(userId, tanggal) {
  if (!userId || !tanggal) return null;
  const { data, error } = await supabase
    .from("attendance")
    .select("clock_in_time, clock_out_time, attendance_status, is_late, late_minutes")
    .eq("user_id", userId)
    .eq("date", tanggal)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

// Ajukan sanggahan (RPC server-side: validasi tanggal, status, anti-double)
export async function createSanggahan({ tanggal, reason, attachmentUrl = null, jenis }) {
  if (!tanggal) throw new Error("Tanggal wajib dipilih");
  if (!reason?.trim()) throw new Error("Alasan wajib diisi");
  if (!JENIS_VALUES.includes(jenis)) throw new Error("Pilih jenis koreksi");
  const { data, error } = await supabase.rpc("create_sanggahan", {
    p_tanggal: tanggal,
    p_reason: reason.trim(),
    p_attachment_url: attachmentUrl,
    p_jenis: jenis,
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal mengirim koreksi");
  return data;
}

// Batalkan sanggahan yang masih pending (milik sendiri)
export async function cancelMySanggahan(id) {
  const { error } = await supabase.from("sanggahan").delete().eq("id", id);
  if (error) throw error;
}

// Edit alasan/jenis/lampiran sanggahan yang masih pending (milik sendiri).
// Jenis boleh diganti — RPC menjalankan ulang seluruh syarat create_sanggahan
// terhadap tanggal aslinya. Tanggal tetap tidak bisa diubah (itu pengajuan baru).
export async function updateMySanggahan(id, { reason, attachmentUrl = null, jenis }) {
  if (!id) throw new Error("Koreksi tidak ditemukan");
  if (!reason?.trim()) throw new Error("Alasan wajib diisi");
  if (jenis && !JENIS_VALUES.includes(jenis)) throw new Error("Pilih jenis koreksi");
  const { data, error } = await supabase.rpc("update_sanggahan", {
    p_sanggahan_id: id,
    p_reason: reason.trim(),
    p_attachment_url: attachmentUrl,
    p_jenis: jenis || null,
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal memperbarui koreksi");
  return data;
}

// Upload foto bukti ke bucket 'sanggahan' (folder per user)
export async function uploadSanggahanEvidence(userId, file) {
  // Kompres dulu (maks 1024px, JPEG q0.75): foto kamera 2 MB biasanya turun
  // ke ±150 KB. Tanpa ini kuota storage 1 GB cepat penuh dan setiap pratinjau
  // di halaman admin mengunduh ulang file besar.
  const compressed = await compressImage(file, { maxSize: 1024, quality: 0.75, maxBytes: 512 * 1024 });
  const ext = compressed.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from(SANGGAHAN_BUCKET)
    .upload(path, compressed, {
      upsert: true,
      contentType: compressed.type || "image/jpeg",
      // Nama file unik (timestamp) → isinya tidak berubah, aman di-cache.
      cacheControl: "604800",
    });
  if (error) {
    const msg = /size|too large/i.test(error.message)
      ? "Ukuran foto melebihi 2MB"
      : /mime|type/i.test(error.message)
        ? "Format foto tidak didukung (JPG/PNG/WebP)"
        : error.message;
    throw new Error(msg);
  }
  const { data: { publicUrl } } = supabase.storage.from(SANGGAHAN_BUCKET).getPublicUrl(path);
  return publicUrl;
}

// ── Admin ──────────────────────────────────────────────────────────────────

// Semua sanggahan instansi (RLS membatasi per org); opsional filter status
const SANGGAHAN_SELECT = "id, tanggal, old_status, reason, attachment_url, status, rejection_reason, jenis, cancel_reason, cancelled_at, created_at, reviewed_at, profiles!sanggahan_user_id_fkey(full_name, username, position, avatar_url)";

/** Satu halaman sanggahan (admin), terbaru dulu. */
export async function getSanggahanPage({ status = null, page = 1, pageSize = 50 } = {}) {
  const from = Math.max(0, (page - 1) * pageSize);
  let query = supabase
    .from("sanggahan")
    .select(SANGGAHAN_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (status) query = query.eq("status", status);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? 0 };
}

export async function getSanggahan(status = null) {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total) {
    const { rows, total: t } = await getSanggahanPage({ status, page, pageSize: 200 });
    total = t;
    all.push(...rows);
    if (rows.length === 0) break;
    page += 1;
  }
  return all;
}

// Setujui → attendance dikoreksi jadi Hadir (RPC server-side)
export async function approveSanggahan(id) {
  const { data, error } = await supabase.rpc("review_sanggahan", {
    p_sanggahan_id: id,
    p_approve: true,
    p_rejection_reason: null,
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal menyetujui koreksi absensi");
  return data;
}

// Tolak → alasan wajib
export async function rejectSanggahan(id, rejectionReason) {
  if (!rejectionReason?.trim()) throw new Error("Alasan penolakan wajib diisi");
  const { data, error } = await supabase.rpc("review_sanggahan", {
    p_sanggahan_id: id,
    p_approve: false,
    p_rejection_reason: rejectionReason.trim(),
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal menolak koreksi absensi");
  return data;
}

// Batalkan persetujuan → absensi dikembalikan ke keadaan semula (alasan wajib)
export async function cancelApprovedSanggahan(id, cancelReason) {
  if (!cancelReason?.trim()) throw new Error("Alasan pembatalan wajib diisi");
  const { data, error } = await supabase.rpc("cancel_sanggahan_approval", {
    p_sanggahan_id: id,
    p_reason: cancelReason.trim(),
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal membatalkan persetujuan");
  return data;
}

// Admin sanggahkan pegawai untuk rentang tanggal (langsung disetujui &
// dikoreksi otomatis via review_sanggahan di dalam RPC). Hari tidak valid
// dilewati dan dilaporkan di `skipped`.
export async function adminCreateSanggahan({ userId, dateFrom, dateTo, reason, attachmentUrl = null }) {
  if (!userId) throw new Error("Pegawai wajib dipilih");
  if (!dateFrom || !dateTo) throw new Error("Rentang tanggal wajib diisi");
  if (!reason?.trim()) throw new Error("Alasan wajib diisi");
  const { data, error } = await supabase.rpc("admin_create_sanggahan", {
    p_user_id: userId,
    p_date_from: dateFrom,
    p_date_to: dateTo,
    p_reason: reason.trim(),
    p_attachment_url: attachmentUrl,
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || "Gagal menyimpan koreksi absensi");
  return data;
}
