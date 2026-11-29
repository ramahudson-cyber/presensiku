-- ============================================================
-- MIGRATION: Hari lembur yang diikuti dihitung hari kerja penuh
-- ============================================================
-- Keputusan produk (29 Nov 2026): hari lembur yang DIIKUTI (ada absen
-- masuk, status hadir/terlambat) dihitung hari kerja penuh di statistik
-- kehadiran — Home, Riwayat Kehadiran, dan slip gaji.
--
-- SIMETRIS SECARA SENGAJA:
--   v_workdays += N (hari lembur yang diikuti)
--   v_hadir    += N (baris lembur hadir/terlambat — sebelumnya NULL)
--   alpha = workdays - hadir - izin - sakit  →  TIDAK BERUBAH
--   → potongan alpha & semua potongan lain tetap. Yang berubah hanya
--     angka tampilan: "Hadir 2 dari 3 hari kerja", tingkat kehadiran
--     50% -> 67%, dst.
--
-- Hari lembur yang TIDAK diikuti tidak menambah apa pun (tanpa baris
-- absensi) — bolos lembur tidak dihukum.
--
-- Pendekatan patch: definisi AKTIF diambil dari katalog SEKALI, dua
-- fragmen diganti dalam satu body, lalu dieksekusi sekali. Fragmen WAJIB
-- ditemukan — migrasi GAGAL bila tidak cocok. Idempotent.
-- ============================================================

DO $patch_lembur_workday$
DECLARE
  v_def TEXT;
  v_block_workday_old TEXT;
  v_block_workday_new TEXT;
  v_block_hadir_old TEXT;
  v_block_hadir_new TEXT;
  v_occurrences INT;
  v_marker TEXT := 'v_workdays := v_workdays + (';
BEGIN
  v_def := replace(pg_get_functiondef('public.upsert_payroll_line(uuid,uuid,date,jsonb,uuid)'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'upsert_payroll_line: hari lembur sebagai hari kerja sudah dipatch — dilewati';
    RETURN;
  END IF;

  -- (1) Hitungan hari kerja: tambah hari lembur yang diikuti.
  v_block_workday_old := $q$  SELECT COUNT(*) INTO v_workdays
  FROM employee_schedules es
  JOIN shift_schedules ss
    ON ss.organization_id = es.organization_id
   AND ss.shift_code = es.shift_code
   AND ss.day_of_week = (EXTRACT(ISODOW FROM es.date)::int - 1)
  WHERE es.user_id = p_user
    AND es.date BETWEEN v_start AND v_end
    AND ss.is_working_day;$q$;
  v_block_workday_new := $q$  SELECT COUNT(*) INTO v_workdays
  FROM employee_schedules es
  JOIN shift_schedules ss
    ON ss.organization_id = es.organization_id
   AND ss.shift_code = es.shift_code
   AND ss.day_of_week = (EXTRACT(ISODOW FROM es.date)::int - 1)
  WHERE es.user_id = p_user
    AND es.date BETWEEN v_start AND v_end
    AND ss.is_working_day;

  -- Hari lembur yang diikuti dihitung hari kerja penuh (keputusan produk
  -- 29 Nov 2026): menambah hari kerja DAN hadir (blok berikut) secara
  -- simetris, sehingga alpha & potongan alpha tidak berubah.
  v_workdays := v_workdays + (
    SELECT COUNT(*) FROM attendance a_ot
    WHERE a_ot.user_id = p_user
      AND a_ot.shift_code IS NULL
      AND a_ot.attendance_status IN ('hadir','terlambat')
      AND a_ot.date BETWEEN v_start AND v_end
  );$q$;

  -- (2) Hitungan hadir: baris lembur ikut dihitung (dulu di-NULL-kan).
  v_block_hadir_old := $q$    IF v_att.attendance_status IN ('hadir','terlambat')
       AND v_att.shift_code IS NOT NULL THEN
      v_hadir := v_hadir + 1;
    ELSIF v_att.attendance_status IN ('hadir','terlambat') THEN
      -- Absensi lembur di hari tanpa jadwal: bukan hari kerja. Uang
      -- lemburnya dihitung terpisah, jadi tidak menambah hitungan hadir.
      NULL;
    ELSIF v_att.attendance_status = 'izin' THEN$q$;
  v_block_hadir_new := $q$    IF v_att.attendance_status IN ('hadir','terlambat') THEN
      -- Hari lembur yang diikuti ikut dihitung hadir (keputusan produk
      -- 29 Nov 2026), berpasangan dengan penambahan v_workdays di atas.
      v_hadir := v_hadir + 1;
    ELSIF v_att.attendance_status = 'izin' THEN$q$;

  -- Kedua fragmen wajib ada tepat sekali — jangan menebak bila ambigu.
  v_occurrences := (length(v_def) - length(replace(v_def, v_block_workday_old, ''))) / GREATEST(length(v_block_workday_old), 1);
  IF v_occurrences <> 1 THEN
    RAISE EXCEPTION 'Fragmen v_workdays muncul % kali (harus 1). Patch dibatalkan.', v_occurrences;
  END IF;

  v_occurrences := (length(v_def) - length(replace(v_def, v_block_hadir_old, ''))) / GREATEST(length(v_block_hadir_old), 1);
  IF v_occurrences <> 1 THEN
    RAISE EXCEPTION 'Fragmen hitungan hadir muncul % kali (harus 1). Patch dibatalkan.', v_occurrences;
  END IF;

  v_def := replace(v_def, v_block_workday_old, v_block_workday_new);
  v_def := replace(v_def, v_block_hadir_old, v_block_hadir_new);
  EXECUTE v_def;
  RAISE NOTICE 'upsert_payroll_line: hari lembur dihitung hari kerja penuh (workdays & hadir simetris)';
END;
$patch_lembur_workday$;

-- ----------------------------------------------------------------------------
-- Recalc slip DRAFT yang punya hari lembur yang diikuti — angka hadir/
-- hari kerja di slip ikut aturan baru (alpha & potongan tetap).
-- ----------------------------------------------------------------------------
DO $recalc$
DECLARE
  r RECORD;
  v_cfg JSONB;
BEGIN
  FOR r IN
    SELECT DISTINCT pl.organization_id, pl.user_id, pl.period_month, pl.generated_by
    FROM payroll_lines pl
    WHERE pl.status = 'draft'
      AND EXISTS (
        SELECT 1 FROM attendance a
        WHERE a.user_id = pl.user_id
          AND a.shift_code IS NULL
          AND a.attendance_status IN ('hadir','terlambat')
          AND a.date >= pl.period_month::date
          AND a.date <  (pl.period_month::date + INTERVAL '1 month')
      )
  LOOP
    SELECT value::jsonb INTO v_cfg
    FROM system_settings
    WHERE organization_id = r.organization_id AND setting_key = 'payroll_config'
    LIMIT 1;
    IF v_cfg IS NULL THEN
      CONTINUE;
    END IF;
    PERFORM upsert_payroll_line(r.organization_id, r.user_id, r.period_month, v_cfg, r.generated_by);
  END LOOP;
  RAISE NOTICE 'Slip DRAFT dengan hari lembur dihitung ulang';
END;
$recalc$;

NOTIFY pgrst, 'reload schema';
