// src/services/faceService.js
import { supabase } from "../lib/supabase";

/** Baris enrollment wajah satu pegawai, atau null bila belum mendaftar. */
export async function getMyFaceEnrollment(userId) {
  const { data, error } = await supabase
    .from("face_enrollments")
    .select("user_id, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

/** Apakah pegawai sudah mendaftar wajah. */
export async function isFaceEnrolled(userId) {
  return !!(await getMyFaceEnrollment(userId));
}

/**
 * Simpan descriptor wajah (upsert per user_id). organization_id diisi trigger
 * set_org_from_user(); tidak dikirim manual.
 *
 * Saat mengubah wajah yang sudah ada, trigger DB menolak bila wajah baru
 * tidak cocok dengan wajah asli terdaftar (jarak > 0.5) — admin harus reset.
 */
export async function saveFaceEnrollment(userId, descriptor, modelVersion) {
  const { error } = await supabase
    .from("face_enrollments")
    .upsert(
      {
        user_id: userId,
        descriptor,
        model_version: modelVersion,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
  if (error) throw error;
}

/**
 * Reset (hapus) pendaftaran wajah seorang pegawai. Khusus admin instansi
 * (RLS: is_org_supervisor() + instansi sama). Pegawai lalu mendaftar ulang.
 */
export async function resetFaceEnrollment(userId) {
  const { error } = await supabase
    .from("face_enrollments")
    .delete()
    .eq("user_id", userId);
  if (error) throw error;
}
