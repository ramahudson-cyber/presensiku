// src/services/shiftService.js
import { supabase } from "../lib/supabase";

/** Semua master shift, urut kode. */
export async function getAllShifts() {
  const { data, error } = await supabase.from("shifts").select("*").order("code");
  if (error) throw error;
  return data || [];
}

/** Semua aturan shift, urut hari. */
export async function getAllShiftSchedules() {
  const { data, error } = await supabase.from("shift_schedules").select("*").order("day_of_week");
  if (error) throw error;
  return data || [];
}

/** Nyalakan/matikan satu shift. */
export async function setShiftActive(id, isActive) {
  const { error } = await supabase.from("shifts").update({ is_active: isActive }).eq("id", id);
  if (error) throw error;
}

/**
 * Simpan baris aturan shift (upsert per organization_id+shift_code+day_of_week).
 * Baris sudah dipetakan pemanggil (start/end "00:00" untuk hari non-kerja, dst).
 */
export async function upsertShiftSchedules(rows) {
  const { error } = await supabase
    .from("shift_schedules")
    .upsert(rows, { onConflict: "organization_id,shift_code,day_of_week" });
  if (error) throw error;
}
