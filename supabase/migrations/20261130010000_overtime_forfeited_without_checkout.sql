-- ============================================================
-- MIGRATION: Uang lembur HANGUS bila tidak absen pulang
-- ============================================================
-- Keputusan produk 30 Nov 2026 (menggantikan aturan bertingkat 27 Nov):
--   tidak absen masuk          -> Rp0 (tetap, tidak ada bukti bekerja)
--   absen masuk, TIDAK pulang  -> Rp0 (HANGUS, sebelumnya dipotong Rp5.000)
--   absen masuk + pulang       -> dibayar penuh
--
-- Uang kembali otomatis begitu koreksi "Tidak Absen Pulang" disetujui admin:
-- koreksi mengisi attendance.clock_out_time, dan trigger
-- trg_attendance_payroll_refresh (AFTER UPDATE OF ... clock_out_time)
-- menghitung ulang slip. Tidak perlu kode tambahan di klien.
--
-- Yang dihanguskan HANYA nominalnya. Jam lembur (overtime_hours) tetap
-- dihitung bila ada absen masuk, supaya angka di slip tetap jujur: pegawai
-- benar-benar bekerja 12 jam, hanya pembayarannya yang ditahan sampai
-- koreksi disetujui.
--
-- Potongan telat lembur tetap berlaku pada kasus "masuk + pulang" (penalti
-- ganda, keputusan 29 Nov), tidak berubah.
-- ============================================================

DO $patch_ot_hangus$
DECLARE
  v_def TEXT;

  -- Fragmen: cabang "tidak absen pulang" saat ini (potong no_checkout + telat).
  v_old TEXT := $q$        ) THEN GREATEST(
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
          0)$q$;

  -- Pengganti: hangus total.
  v_new TEXT := $q$        ) THEN 0  -- HANGUS: masuk tapi tidak absen pulang.$q$;

  v_marker TEXT := 'HANGUS: masuk tapi tidak absen pulang';
BEGIN
  v_def := replace(pg_get_functiondef('public.upsert_payroll_line(uuid,uuid,date,jsonb,uuid)'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'upsert_payroll_line sudah menghanguskan lembur tanpa absen pulang — dilewati';
    RETURN;
  END IF;

  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen cabang no_checkout tidak ditemukan. Patch dibatalkan agar tidak salah ubah.';
  END IF;

  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
  RAISE NOTICE 'upsert_payroll_line: lembur tanpa absen pulang kini hangus (Rp0)';
END;
$patch_ot_hangus$;

-- ----------------------------------------------------------------------------
-- Hitung ulang slip DRAFT yang punya lembur approved di periode berjalan,
-- agar angka lama ikut aturan baru. Slip final tidak disentuh.
-- ----------------------------------------------------------------------------
DO $recalc_ot_hangus$
DECLARE
  r RECORD;
  v_cfg JSONB;
BEGIN
  FOR r IN
    SELECT DISTINCT pl.organization_id, pl.user_id, pl.period_month, pl.generated_by
    FROM payroll_lines pl
    WHERE pl.status = 'draft'
      AND pl.overtime_amount > 0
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
END;
$recalc_ot_hangus$;

NOTIFY pgrst, 'reload schema';
