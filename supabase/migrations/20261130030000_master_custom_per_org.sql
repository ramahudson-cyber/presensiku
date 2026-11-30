-- =====================================================================
-- MASTER DATA CUSTOM PER INSTANSI
-- Admin instansi bisa membuat Jabatan & Status Kepegawaian sendiri.
-- Baris bawaan (organization_id NULL) tetap terbaca semua instansi;
-- baris custom hanya terbaca instansi pembuatnya + platform super_admin.
-- Idempotent (aman diulang).
-- =====================================================================

-- positions -------------------------------------------------------------
DO $$ BEGIN
  DROP POLICY IF EXISTS positions_global_read ON positions;
  DROP POLICY IF EXISTS positions_org_read ON positions;
  CREATE POLICY positions_org_read ON positions FOR SELECT
    USING (organization_id IS NULL OR organization_id = current_org_id() OR is_platform_admin());
EXCEPTION WHEN undefined_table THEN NULL; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS positions_platform_write ON positions;
  DROP POLICY IF EXISTS positions_org_admin ON positions;
  CREATE POLICY positions_org_admin ON positions FOR ALL
    USING (is_platform_admin() OR (is_org_admin() AND organization_id = current_org_id()))
    WITH CHECK (is_platform_admin() OR (is_org_admin() AND organization_id = current_org_id()));
EXCEPTION WHEN undefined_table THEN NULL; END $$;

-- employment_statuses ---------------------------------------------------
DO $$ BEGIN
  DROP POLICY IF EXISTS estatus_global_read ON employment_statuses;
  DROP POLICY IF EXISTS estatus_org_read ON employment_statuses;
  CREATE POLICY estatus_org_read ON employment_statuses FOR SELECT
    USING (organization_id IS NULL OR organization_id = current_org_id() OR is_platform_admin());
EXCEPTION WHEN undefined_table THEN NULL; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS estatus_platform_write ON employment_statuses;
  DROP POLICY IF EXISTS estatus_org_admin ON employment_statuses;
  CREATE POLICY estatus_org_admin ON employment_statuses FOR ALL
    USING (is_platform_admin() OR (is_org_admin() AND organization_id = current_org_id()))
    WITH CHECK (is_platform_admin() OR (is_org_admin() AND organization_id = current_org_id()));
EXCEPTION WHEN undefined_table THEN NULL; END $$;
