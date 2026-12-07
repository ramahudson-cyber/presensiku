-- ============================================================
-- MIGRATION: face_enrollments —— pasang trigger pengisi organization_id
-- ============================================================
-- MASALAH:
--   migration 20261205000000 membuat tabel face_enrollments dengan
--   organization_id NOT NULL, dan komentarnya menyatakan kolom itu diisi
--   otomatis oleh trigger set_org_from_user(). Nyatanya trigger tersebut
--   TIDAK PERNAH dipasang untuk tabel ini, sehingga setiap INSERT dari
--   pegawai gagal:
--     null value in column "organization_id" violates not-null constraint
--
--   Tabel lain (attendance, leave_requests, device_requests, ...) mendapat
--   trigger ini lewat loop di 20260913000001. face_enrollments dibuat
--   belakangan, jadi tidak ikut terjangkau loop itu.
--
-- PERBAIKAN:
--   Pasang trigger yang sama (fungsi set_org_from_user sudah ada).
--   Nama mengikuti pola loop tersebut: trg_<tabel>_set_org.
--
--   Client tidak perlu diubah: FaceEnrollmentPage sengaja tidak mengirim
--   organization_id karena memang dirancang diisi trigger.
--
-- CATATAN:
--   Pegawai dengan profiles.organization_id NULL tetap akan gagal (trigger
--   mengisi NULL juga). Kondisi itu hanya terjadi pada akun non-pegawai
--   (mis. super_admin yang sengaja dilepas dari instansi) — bukan jalur
--   pemakaian fitur ini.
--
-- Idempotent: aman diulang.
-- ============================================================

DROP TRIGGER IF EXISTS trg_face_enrollments_set_org ON public.face_enrollments;

CREATE TRIGGER trg_face_enrollments_set_org
  BEFORE INSERT ON public.face_enrollments
  FOR EACH ROW EXECUTE FUNCTION set_org_from_user();

-- Defensif: isi baris lama yang organization_id-nya NULL (kalau ada).
UPDATE public.face_enrollments fe
SET organization_id = p.organization_id
FROM public.profiles p
WHERE fe.user_id = p.id
  AND fe.organization_id IS NULL
  AND p.organization_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
