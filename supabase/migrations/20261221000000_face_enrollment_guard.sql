-- ============================================================
-- MIGRATION: Face recognition — guard ganti wajah & reset oleh admin
-- ============================================================
-- Menutup celah: pegawai yang sudah terdaftar bisa menimpa descriptor
-- wajahnya dengan wajah orang lain (upsert onConflict user_id), lalu
-- orang itu lolos verifikasi absen memakai akunnya.
--
-- Tiga lapis:
--   1. Trigger: UPDATE descriptor hanya boleh bila wajah baru MASIH
--      sama dengan descriptor ASLI saat pendaftaran (jarak Euclidean
--      <= 0.5, sama dengan FACE_THRESHOLD di src/lib/faceRecognition.js).
--      Dibandingkan ke origin_descriptor, bukan descriptor terakhir:
--      kalau ke yang terakhir, descriptor bisa "digeser bertahap" lewat
--      banyak update kecil sampai jadi wajah lain.
--   2. RLS: pegawai tidak lagi boleh DELETE barisnya sendiri
--      (kalau boleh, hapus lalu daftar ulang = bypass trigger).
--   3. RLS: admin instansi boleh DELETE (reset) wajah pegawai di
--      instansinya; pegawai lalu mendaftar ulang dari kosong.
--
-- ADITIF: satu kolom baru (origin_descriptor), trigger, dan policy.
-- Data lama utuh: baris lama origin_descriptor NULL → difallback ke
-- descriptor saat itu di trigger.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 0. Kolom origin: descriptor asli saat pertama kali mendaftar
-- ----------------------------------------------------------------------------
ALTER TABLE public.face_enrollments
  ADD COLUMN IF NOT EXISTS origin_descriptor DOUBLE PRECISION[];

COMMENT ON COLUMN public.face_enrollments.origin_descriptor IS
  'Descriptor saat pendaftaran pertama. Dipakai trigger guard: update wajah harus tetap dekat dengan aslinya.';

-- ----------------------------------------------------------------------------
-- 1. Trigger guard: wajah baru harus sama dengan wajah ASLI
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_face_descriptor_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  dist double precision;
  origin double precision[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Baris baru (pertama kali daftar, atau setelah admin reset):
    -- aslinya adalah descriptor ini sendiri.
    NEW.origin_descriptor := NEW.descriptor;
    RETURN NEW;
  END IF;

  origin := COALESCE(OLD.origin_descriptor, OLD.descriptor);

  SELECT sqrt(sum((a - b) * (a - b)))
    INTO dist
    FROM unnest(origin, NEW.descriptor) AS t(a, b);

  IF dist IS NOT NULL AND dist > 0.5 THEN
    RAISE EXCEPTION 'Wajah baru tidak cocok dengan wajah terdaftar (jarak %). Hubungi admin untuk reset wajah.', round(dist::numeric, 2)
      USING ERRCODE = 'P0001';
  END IF;

  NEW.origin_descriptor := origin;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_face_descriptor_change ON public.face_enrollments;
CREATE TRIGGER trg_guard_face_descriptor_change
  BEFORE INSERT OR UPDATE ON public.face_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_face_descriptor_change();

-- ----------------------------------------------------------------------------
-- 2 & 3. RLS: pisahkan policy "own" supaya DELETE hanya milik admin
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS face_enrollments_own ON public.face_enrollments;

-- Pegawai: baca, daftar, dan perbarui barisnya sendiri (TANPA delete).
DROP POLICY IF EXISTS face_enrollments_own_select ON public.face_enrollments;
CREATE POLICY face_enrollments_own_select ON public.face_enrollments FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS face_enrollments_own_insert ON public.face_enrollments;
CREATE POLICY face_enrollments_own_insert ON public.face_enrollments FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS face_enrollments_own_update ON public.face_enrollments;
CREATE POLICY face_enrollments_own_update ON public.face_enrollments FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Admin instansi: boleh reset (hapus) wajah pegawai di instansinya.
DROP POLICY IF EXISTS face_enrollments_org_delete ON public.face_enrollments;
CREATE POLICY face_enrollments_org_delete ON public.face_enrollments FOR DELETE
  USING (is_org_supervisor() AND organization_id = current_org_id());

-- Policy baca & akses platform admin tetap dari migration sebelumnya.

NOTIFY pgrst, 'reload schema';
