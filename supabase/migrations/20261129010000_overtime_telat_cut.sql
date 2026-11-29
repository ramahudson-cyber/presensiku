-- ============================================================
-- MIGRATION: Uang lembur JUGA dikurangi potongan telat lembur
-- ============================================================
-- Keputusan produk (29 Nov 2026): PENALTI GANDA yang disengaja.
--   1. Slip gaji: telat lembur tetap masuk kolom "Potongan
--      Keterlambatan" (tier late_tiers + aturan tier terakhir) —
--      penjagaan dari migration 20261129000000 TIDAK diubah.
--   2. Uang lembur: nominal bersih JUGA dikurangi nominal tier telat
--      yang sama. Contoh: slot 08:00-20:00, absen 13:03 (telat 303
--      menit, tier terakhir 50.000), belum absen pulang:
--        bruto 150.000 - 5.000 (tanpa pulang) - 50.000 (telat) = 95.000
--
--   Total diterima pegawai otomatis turun 50.000 dibanding sebelumnya —
--   ini memang yang diminta admin (satu keterlambatan kena dua sisi).
--
-- Pendekatan patch: definisi AKTIF diambil dari katalog, fragmen WAJIB
-- ditemukan, migrasi GAGAL bila tidak cocok. Idempotent: patch yang
-- sudah ada terdeteksi dan dilewati.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Helper: nominal potongan telat untuk sejumlah menit (aturan tier yang
--    sama dengan loop Potongan Keterlambatan, termasuk "di atas tier
--    terakhir ikut tier terakhir"). NULL-safe: menit NULL -> 0.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.overtime_late_cut(p_cfg JSONB, p_minutes INT)
RETURNS NUMERIC
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE((
    SELECT COALESCE((t->>'nominal')::numeric, 0)
    FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
    WHERE p_minutes >= (t->>'min')::int
      AND ((t->>'max') IS NULL OR p_minutes <= (t->>'max')::int)
    LIMIT 1
  ), CASE
    WHEN p_minutes IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
        WHERE t->>'max' IS NOT NULL
      )
      AND p_minutes > (
        SELECT MAX((t->>'max')::int)
        FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
        WHERE t->>'max' IS NOT NULL
      )
    THEN COALESCE((
      SELECT (t->>'nominal')::numeric
      FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
      ORDER BY COALESCE((t->>'min')::int, 0) DESC
      LIMIT 1
    ), 0)
    ELSE 0
  END);
$$;

-- ----------------------------------------------------------------------------
-- 2. upsert_payroll_line — cabang lembur: kurangi nominal tier telat
-- ----------------------------------------------------------------------------
DO $patch_ot_telat$
DECLARE
  v_def TEXT;
  v_old TEXT;
  v_new TEXT;
  -- Fragmen = hasil patch 20261127010000 (cabang no_checkout + ELSE penuh).
  v_old_raw TEXT := $q$        WHEN NOT EXISTS (
          SELECT 1 FROM attendance ca
          WHERE ca.user_id = ot.user_id
            AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                               THEN ot.date + 1 ELSE ot.date END
            AND ca.clock_out_time IS NOT NULL
        ) THEN GREATEST(
          COALESCE(ot.pay_amount, 0)
            - LEAST(
                COALESCE(ot.pay_amount, 0),
                COALESCE((p_cfg->>'overtime_no_checkout_nominal')::numeric, 5000)
              ),
          0)
        ELSE COALESCE(ot.pay_amount, 0)$q$;
  v_new_raw TEXT := $q$        WHEN NOT EXISTS (
          SELECT 1 FROM attendance ca
          WHERE ca.user_id = ot.user_id
            AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                               THEN ot.date + 1 ELSE ot.date END
            AND ca.clock_out_time IS NOT NULL
        ) THEN GREATEST(
          COALESCE(ot.pay_amount, 0)
            - LEAST(
                COALESCE(ot.pay_amount, 0),
                COALESCE((p_cfg->>'overtime_no_checkout_nominal')::numeric, 5000)
              )
            -- Telat lembur (keputusan produk 29 Nov 2026: penalti ganda —
            -- disengaja): uang lembur JUGA dikurangi nominal tier telat;
            -- potongan telat tetap tercatat di kolom Potongan
            -- Keterlambatan slip gaji.
            - COALESCE(public.overtime_late_cut(p_cfg, (
                SELECT ca.late_minutes FROM attendance ca
                WHERE ca.user_id = ot.user_id
                  AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                                     THEN ot.date + 1 ELSE ot.date END
                  AND ca.is_late = true
                LIMIT 1
              )), 0),
          0)
        ELSE GREATEST(
          COALESCE(ot.pay_amount, 0)
            - COALESCE(public.overtime_late_cut(p_cfg, (
                SELECT ca.late_minutes FROM attendance ca
                WHERE ca.user_id = ot.user_id
                  AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                                     THEN ot.date + 1 ELSE ot.date END
                  AND ca.is_late = true
                LIMIT 1
              )), 0),
          0)$q$;
  v_marker TEXT := 'penalti ganda';
BEGIN
  v_old := replace(v_old_raw, chr(13), '');
  v_new := replace(v_new_raw, chr(13), '');
  v_def := replace(pg_get_functiondef('public.upsert_payroll_line(uuid,uuid,date,jsonb,uuid)'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'upsert_payroll_line: potongan telat lembur sudah dipatch — dilewati';
    RETURN;
  END IF;

  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen cabang lembur bertingkat tidak ditemukan. Patch dibatalkan.';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
  RAISE NOTICE 'upsert_payroll_line: uang lembur dikurangi nominal tier telat';
END;
$patch_ot_telat$;

-- ----------------------------------------------------------------------------
-- 3. Hitung ulang slip DRAFT yang punya lembur approved dengan absen telat,
--    agar angka lama (belum terpotong telat) ikut aturan baru. Slip final
--    tidak disentuh.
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
        SELECT 1 FROM overtime_requests ot
        WHERE ot.user_id = pl.user_id
          AND ot.organization_id = pl.organization_id
          AND ot.status = 'approved'
          AND ot.date >= pl.period_month::date
          AND ot.date <  (pl.period_month::date + INTERVAL '1 month')
          AND EXISTS (
            SELECT 1 FROM attendance ca
            WHERE ca.user_id = ot.user_id
              AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                                 THEN ot.date + 1 ELSE ot.date END
              AND ca.is_late = true
          )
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
  RAISE NOTICE 'Slip DRAFT dengan lembur telat dihitung ulang';
END;
$recalc$;

NOTIFY pgrst, 'reload schema';
