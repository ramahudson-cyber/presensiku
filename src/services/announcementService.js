// src/services/announcementService.js
import { supabase } from "../lib/supabase";

/** Pengumuman aktif (belum kedaluwarsa), terbaru dulu. Tanpa limit = semua. */
export async function getActiveAnnouncements(limit = null) {
  let query = supabase
    .from("announcements")
    .select("id, title, content, priority, created_at, published_at, expires_at")
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gte.${new Date().toISOString()}`)
    .order("created_at", { ascending: false });
  if (limit) query = query.limit(limit);

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

/** ID pengumuman yang sudah dibaca satu pegawai. */
export async function getAnnouncementAcks(userId) {
  const { data, error } = await supabase
    .from("announcement_acks")
    .select("announcement_id")
    .eq("user_id", userId);
  if (error) throw error;
  return data || [];
}

/** Tandai satu pengumuman sudah dibaca. */
export async function ackAnnouncement(userId, announcementId) {
  const { error } = await supabase.from("announcement_acks").insert({
    user_id: userId,
    announcement_id: announcementId,
  });
  if (error) throw error;
}

/** Tandai semua pengumuman dalam daftar sudah dibaca. */
export async function ackAllAnnouncements(userId, announcementIds) {
  const { error } = await supabase
    .from("announcement_acks")
    .insert(announcementIds.map((id) => ({ user_id: userId, announcement_id: id })));
  if (error) throw error;
}

/** Semua pengumuman (admin) — tanpa filter aktif, terbaru dulu. */
export async function getAllAnnouncements() {
  const { data, error } = await supabase
    .from("announcements")
    .select("id, title, content, priority, is_active, expires_at, published_at, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

/** Buat pengumuman baru; mengembalikan baris yang disisipkan ({ id }). */
export async function createAnnouncement(payload) {
  const { data, error } = await supabase
    .from("announcements")
    .insert(payload)
    .select("id")
    .single();
  if (error) throw error;
  return data;
}

/** Perbarui pengumuman (dipakai simpan edit & toggle aktif). */
export async function updateAnnouncement(id, payload) {
  const { error } = await supabase
    .from("announcements")
    .update(payload)
    .eq("id", id);
  if (error) throw error;
}

/** Hapus pengumuman permanen. */
export async function deleteAnnouncement(id) {
  const { error } = await supabase.from("announcements").delete().eq("id", id);
  if (error) throw error;
}

/** Jumlah pengumuman aktif yang belum dibaca (badge dashboard/sidebar). */
export async function getUnreadAnnouncementCount(userId) {
  const iso = new Date().toISOString();
  const { count: annCount } = await supabase
    .from("announcements")
    .select("*", { count: "exact", head: true })
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gte.${iso}`);
  const { count: ackCount } = await supabase
    .from("announcement_acks")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  return Math.max(0, (annCount || 0) - (ackCount || 0));
}
