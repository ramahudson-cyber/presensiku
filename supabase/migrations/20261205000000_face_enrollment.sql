-- ============================================================
-- MIGRATION: Face recognition — pendaftaran wajah & hasil verifikasi
-- ============================================================
-- Menyimpan 128 angka descriptor wajah, BUKAN foto.
--
-- Alasan tanpa foto: kuota Supabase free tier 1 GB. Foto selfie setiap absen
-- untuk 1000 pegawai ≈ 21 GB/tahun. Descriptor 128 angka = 512 byte per
-- pegawai, sekali — di bawah 1 MB untuk 1000 pegawai, selamanya.
--
-- Prinsip migration ini: ADITIF saja.
--   - Satu tabel baru (face_enrollments).
--   - Tiga kolom nullable baru di attendance.
--   - Tidak ada DROP, tidak mengubah kolom lama, TIDAK menyentuh
--     guard_attendance_self_write.
-- Bisa dibatalkan tanpa jejak: DROP TABLE face_enrollments + DROP COLUMN.
--
-- Fitur ini mati secara default (system_settings.face_recognition_enabled =
-- 'false'). Selama mati, absensi berjalan persis seperti sebelum migration.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Tabel pendaftaran wajah
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.face_enrollments (
  user_id         UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- 128 angka face-api.js. Disimpan sebagai array, bukan bytea, agar bisa
  -- diperiksa manual lewat SQL bila perlu.
  descriptor      DOUBLE PRECISION[] NOT NULL,
  model_version   TEXT,
  enrolled_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT face_enrollments_descriptor_len CHECK (array_length(descriptor, 1) = 128)
);

-- Trigger set_org_from_user() sudah ada (20260913000001) dan mengisi
-- organization_id dari profil; index org tetap dibuat manual.
CREATE INDEX IF NOT EXISTS idx_face_enrollments_org ON public.face_enrollments(organization_id);

ALTER TABLE public.face_enrollments ENABLE ROW LEVEL SECURITY;

-- Pegawai: baca & kelola barisnya sendiri saja.
DROP POLICY IF EXISTS face_enrollments_own ON public.face_enrollments;
CREATE POLICY face_enrollments_own ON public.face_enrollments FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Admin instansi: hanya baca, hanya instansinya (untuk meninjau).
DROP POLICY IF EXISTS face_enrollments_org_read ON public.face_enrollments;
CREATE POLICY face_enrollments_org_read ON public.face_enrollments FOR SELECT
  USING (is_org_supervisor() AND organization_id = current_org_id());

-- Platform admin: akses penuh.
DROP POLICY IF EXISTS face_enrollments_platform_all ON public.face_enrollments;
CREATE POLICY face_enrollments_platform_all ON public.face_enrollments FOR ALL
  USING (is_platform_admin())
  WITH CHECK (is_platform_admin());

-- ----------------------------------------------------------------------------
-- 2. Hasil verifikasi pada absensi — semua nullable, baris lama tetap sah
-- ----------------------------------------------------------------------------
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS face_verified    BOOLEAN,
  ADD COLUMN IF NOT EXISTS face_distance    NUMERIC(5,4),
  ADD COLUMN IF NOT EXISTS face_fail_reason TEXT;

COMMENT ON COLUMN public.attendance.face_verified IS
  'NULL = belum diperiksa/fitur mati; true = wajah cocok; false = tidak cocok';

-- ----------------------------------------------------------------------------
-- 3. Flag fitur — default MATI
-- ----------------------------------------------------------------------------
-- Mengikuti pola payroll_enabled: dibaca klien lewat getSetting()/get_org_setting.
INSERT INTO public.system_settings (organization_id, setting_key, value)
SELECT o.id, 'face_recognition_enabled', 'false'
FROM public.organizations o
WHERE NOT EXISTS (
  SELECT 1 FROM public.system_settings s
  WHERE s.organization_id = o.id AND s.setting_key = 'face_recognition_enabled'
);

-- ----------------------------------------------------------------------------
-- 4. Batasi bucket selfies
-- ----------------------------------------------------------------------------
-- Bucket ini dibuat tanpa file_size_limit (null = tak terbatas). Meski fitur
-- ini tidak menyimpan foto, batas tetap dipasang agar tidak ada jalur unggah
-- tanpa batas bila dipakai kelak.
UPDATE storage.buckets
SET file_size_limit = 524288,  -- 512 KB
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']
WHERE id = 'selfies';

NOTIFY pgrst, 'reload schema';
