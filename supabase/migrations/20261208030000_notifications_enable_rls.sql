-- ============================================================================
-- MIGRATION: aktifkan RLS di public.notifications + policy baca milik sendiri
-- ============================================================================
-- TEMUAN (2026-12-08, tindak lanjut keamanan pasca-C1 §10.7):
--   notifications adalah satu-satunya tabel tanpa RLS. Satu-satunya
--   policy yang ada, "Users can update own notifications", tidak berlaku
--   selama RLS mati — jadi seluruh isi tabel bisa dibaca siapa pun yang
--   login.
--
-- PEMERIKSAAN PENULIS (sebelum migrasi ini dibuat):
--   * Tidak ada kode aplikasi (src/), edge function, trigger, atau fungsi
--     SQL yang membaca atau menulis tabel ini (grep menyeluruh).
--     Halaman notifikasi pegawai membaca tabel announcements +
--     announcement_acks, bukan tabel ini.
--   * Live: tabel berisi 0 baris.
--   Jadi mengaktifkan RLS + deny-by-default TIDAK memutus alur apa pun
--   yang sedang berjalan.
--
-- KEBIJAKAN (mengikuti pola tabel sejenis yang owner-scoped:
-- device_tokens / announcement_acks):
--   * SELECT: pemilik baris saja (auth.uid() = user_id).
--   * UPDATE: tetap policy lama "Users can update own notifications"
--     (dibuat migrasi 20261208010000; tidak diubah di sini).
--   * INSERT / DELETE: TIDAK ada policy = ditolak secara default.
--     Penulisan server-side tetap bisa lewat service_role (bypass RLS)
--     bila kelak dibutuhkan.
-- ============================================================================

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own notifications" ON public.notifications;
CREATE POLICY "Users can read own notifications" ON public.notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';

-- Akhir migrasi 20261208030000.
