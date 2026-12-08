-- =====================================================================
-- L2 — shift_notification_log: dokumentasikan "sengaja tanpa policy"
-- Temuan audit app-quality 2026-12-08 (L2): tabel ini RLS-aktif tapi
-- punya 0 policy. Itu BUKAN kelalaian — deny-by-default adalah kondisi
-- yang diinginkan. Migrasi ini hanya menambahkan komentar penjelas agar
-- tidak ada yang "memperbaiki" tabel ini dengan menambah policy.
--
-- Fakta (terverifikasi 2026-12-08):
-- - Dibuat di 20261002000000_shift_push_reminders.sql (CREATE TABLE +
--   ENABLE ROW LEVEL SECURITY, tanpa CREATE POLICY).
-- - Live: relrowsecurity=true, 0 policy (live-schema/policies.json).
-- - Satu-satunya pemakai: Edge Function send-shift-reminder
--   (supabase/functions/send-shift-reminder/index.ts), yang memakai
--   service_role key (SUPABASE_SERVICE_ROLE_KEY) sehingga bypass RLS
--   untuk INSERT dedupe + DELETE klaim yang gagal/stale. Tidak ada
--   kode client (src/) yang membaca/menulis tabel ini.
-- - Fungsi debug_cron_state() (SECURITY DEFINER, sementara) juga
--   membaca tabel ini, tapi itu jalur diagnosis, bukan akses client.
--
-- JANGAN tambah policy SELECT/INSERT untuk anon/authenticated tanpa
-- meninjau ulang: isi log pengiriman tidak perlu dibaca client, dan
-- policy yang longgar akan membuka log dedupe ke semua user login.
-- Idempotent: COMMENT ON TABLE boleh dijalankan ulang.
-- =====================================================================

COMMENT ON TABLE public.shift_notification_log IS
  'Dedupe log pengiriman pengingat shift (Edge Function send-shift-reminder). '
  'Sengaja TANPA policy RLS: RLS aktif (deny-by-default) dan tabel ini hanya '
  'ditulis/dibaca Edge Function send-shift-reminder memakai service_role key '
  '(bypass RLS). Jangan tambah policy untuk anon/authenticated tanpa meninjau '
  'ulang — log ini tidak perlu dibaca client.';
