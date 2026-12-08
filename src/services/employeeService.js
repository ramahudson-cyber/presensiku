// src/services/employeeService.js
import { supabase } from "../lib/supabase";

/**
 * Daftar pegawai (profil org). Admin non-super_admin tidak melihat
 * super_admin — RLS tetap membatasi per peran/organisasi.
 */
export async function getEmployees({ excludeSuperAdmin = false, excludeRoles = null, organizationId = null } = {}) {
  let query = supabase
    .from("profiles")
    .select("id, username, full_name, email, role, employee_status, position, department, avatar_url, created_at");
  if (excludeSuperAdmin) query = query.neq("role", "super_admin");
  if (excludeRoles?.length) query = query.not("role", "in", `(${excludeRoles.join(",")})`);
  if (organizationId) query = query.eq("organization_id", organizationId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

/** Perbarui kolom profil apa pun untuk satu user (dipakai edit profil, ganti password). */
export async function updateMyProfile(userId, fields) {
  const { error } = await supabase.from("profiles").update(fields).eq("id", userId);
  if (error) throw error;
}

/** Perbarui data profil pegawai (nama, email, role, status, jabatan). */
export async function updateEmployee(id, { full_name, email, role, employee_status, position }) {
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name,
      email,
      role,
      // Status opsional: kosong dikirim NULL (bukan string kosong)
      employee_status: employee_status || null,
      position,
    })
    .eq("id", id);
  if (error) throw error;
}
