-- ============================================================================
-- MIGRATION: lanjutan baseline — policy + trigger yang tertinggal
-- ============================================================================
-- MASALAH:
--   Baseline 20261208000000 tidak bisa membuat objek-objek di bawah ini
--   karena bergantung pada fungsi yang baru didefinisikan di migrasi
--   20260913000001 (set_org_from_user) dan 20260913000002
--   (is_platform_admin). Objek-objek ini ada di database live tapi
--   tidak ada di migrasi repo mana pun (temuan Fase 2, dump live
--   2026-12-08).
--
-- ISI (definisi PERSIS dari live pg_policies / pg_triggerdef):
--   1. Policy RLS roles (2), notifications (1), schedules (2).
--   2. Trigger set_org: trg_attendance_set_org, trg_audit_logs_set_org,
--      trg_employee_schedules_set_org — pola yang sama dengan loop
--      20260913000001 dan migrasi 20261207000000.
--   3. Trigger auth.users -> handle_new_user(): on_auth_user_created
--      (AFTER INSERT, terverifikasi ada di live).
--
-- STATUS DI LIVE — PENTING:
--   Semua objek di file ini SUDAH ADA di database live. Migrasi ini
--   dicatat sebagai applied lewat `migration repair --status applied`
--   dan TIDAK PERNAH dieksekusi terhadap live. Jangan jalankan file ini
--   langsung ke database produksi.
--
-- Idempotent: DROP IF EXISTS sebelum CREATE.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. POLICY RLS — roles / notifications / schedules
--    (definisi persis dari live pg_policies, 2026-12-08)
-- --------------------------------------------------------------------------

-- roles: baca global untuk semua user login; tulis hanya platform admin.
DROP POLICY IF EXISTS "roles_global_read" ON public.roles;
CREATE POLICY "roles_global_read" ON public.roles
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "roles_platform_write" ON public.roles;
CREATE POLICY "roles_platform_write" ON public.roles
  FOR ALL TO authenticated
  USING (is_platform_admin())
  WITH CHECK (is_platform_admin());

-- notifications: RLS tabel ini MATI di live (diputuskan dipertahankan
-- seperti live — lihat baseline). Policy UPDATE ini tetap dibuat supaya
-- sama dengan live; tanpa RLS aktif, policy ini tidak berlaku.
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications" ON public.notifications
  FOR UPDATE TO public USING (auth.uid() = user_id);

-- schedules: admin kelola semua; user baca jadwal sendiri (+ kepala unit
-- baca semua di bawahnya).
DROP POLICY IF EXISTS "Admin manage schedules" ON public.schedules;
CREATE POLICY "Admin manage schedules" ON public.schedules
  FOR ALL TO authenticated USING (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND (p.role = ANY (ARRAY['super_admin'::user_role, 'admin'::user_role])))));

DROP POLICY IF EXISTS "Users read own schedules" ON public.schedules;
CREATE POLICY "Users read own schedules" ON public.schedules
  FOR SELECT TO authenticated USING ((user_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND (p.role = ANY (ARRAY['super_admin'::user_role, 'admin'::user_role, 'kepala_unit'::user_role]))))));

-- --------------------------------------------------------------------------
-- 2. TRIGGER set_org — isi organization_id otomatis dari profiles
--    (pola loop 20260913000001; lihat juga 20261207000000)
-- --------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_attendance_set_org ON public.attendance;
CREATE TRIGGER trg_attendance_set_org
  BEFORE INSERT ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION set_org_from_user();

DROP TRIGGER IF EXISTS trg_audit_logs_set_org ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_set_org
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION set_org_from_user();

DROP TRIGGER IF EXISTS trg_employee_schedules_set_org ON public.employee_schedules;
CREATE TRIGGER trg_employee_schedules_set_org
  BEFORE INSERT ON public.employee_schedules
  FOR EACH ROW EXECUTE FUNCTION set_org_from_user();

-- Defensif: isi baris lama yang organization_id-nya NULL (kalau ada).
UPDATE public.attendance a
SET organization_id = p.organization_id
FROM public.profiles p
WHERE a.user_id = p.id
  AND a.organization_id IS NULL
  AND p.organization_id IS NOT NULL;

UPDATE public.audit_logs l
SET organization_id = p.organization_id
FROM public.profiles p
WHERE l.user_id = p.id
  AND l.organization_id IS NULL
  AND p.organization_id IS NOT NULL;

UPDATE public.employee_schedules s
SET organization_id = p.organization_id
FROM public.profiles p
WHERE s.user_id = p.id
  AND s.organization_id IS NULL
  AND p.organization_id IS NOT NULL;

-- --------------------------------------------------------------------------
-- 3. TRIGGER auth.users -> handle_new_user()
--    (terverifikasi ada di live: on_auth_user_created, AFTER INSERT;
--    fungsi public.handle_new_user() dibuat di baseline 20261208000000)
-- --------------------------------------------------------------------------

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

NOTIFY pgrst, 'reload schema';

-- Akhir migrasi lanjutan 20261208010000.
