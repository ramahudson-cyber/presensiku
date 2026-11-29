-- ============================================================
-- MIGRATION: Telat lembur dihitung & kena potongan bertingkat
-- ============================================================
-- Keputusan produk (29 Nov 2026): absen masuk LEMBUR pada hari TANPA
-- jadwal shift (hari libur) kini dihitung keterlambatannya.
--
-- Sebelumnya (20261127000000): guard memaksa is_late=false,
-- late_minutes=0, attendance_status='hadir' untuk baris lembur tanpa
-- jadwal, sehingga absen lembur selalu "Tepat waktu" dan bebas potongan
-- — padahal admin mengatur jam mulai lembur dan potongan keterlambatan
-- bertingkat (system_settings payroll_config.late_tiers).
--
-- Sekarang:
--   1. guard INSERT (cabang tanpa jadwal): acuan telat = jam mulai slot
--      lembur approved TERAWAL hari itu (MIN overtime_requests.start_time).
--      telat = menit absen masuk − menit start terawal; is_late = telat>0;
--      late_minutes = telat; status = 'terlambat' bila telat, selain itu
--      'hadir'. PERILAKU BLOKIR TIDAK BERUBAH: telat lembur tetap bisa
--      absen (tanpa blokir 1 jam); batas tetap deadline pulang lembur.
--   2. shift_code NULL & schedule_match=false DIPERTAHANKAN — baris
--      lembur tetap tidak dihitung hari hadir (alpha hari kerja tidak
--      tertutupi) dan tetap bebas potongan no_checkout & early_leave.
--   3. Payroll: cabang potongan telat upsert_payroll_line membaca
--      is_late/late_minutes tanpa filter shift_code, jadi potongan tier
--      otomatis mengalir ke slip gaji. DITAMBAH (keputusan produk
--      29 Nov 2026): telat yang MELEBIHI batas tier terakhir (mis. aturan
--      "61 s/d 120" lalu telat 200 menit) ikut nominal tier terakhir —
--      sebelumnya lolos tanpa potongan. Berlaku juga untuk telat shift
--      reguler; org dengan tier terakhir tanpa batas (max null) tidak
--      terpengaruh.
--   4. Backfill: baris lembur lama yang absen masuknya lewat dari start
--      lembur terawal di-update mengikuti aturan baru; trigger
--      trg_attendance_payroll_refresh otomatis menghitung ulang slipnya.
--      Slip DRAFT terkait ikut dipaksa recalc sebagai safety net (pola
--      20261127000000 §4) untuk org yang slip-nya di-generate manual.
--
-- Pendekatan patch mengikuti migrasi 20261127000000: definisi AKTIF
-- diambil dari katalog, fragmen WAJIB ditemukan, migrasi GAGAL bila
-- tidak ketemu (tidak pernah diam-diam tidak diterapkan). Body fungsi
-- dinormalkan (\r dibuang) supaya pencocokan fragmen tidak bergantung
-- pada line ending file. Idempotent: patch yang sudah ada terdeteksi
-- dan dilewati.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. guard_attendance_self_write — hitung telat di cabang INSERT lembur
-- ----------------------------------------------------------------------------
DO $patch_guard$
DECLARE
  v_def TEXT;
  v_old TEXT;
  v_new TEXT;
  -- Fragmen = hasil patch 20261127000000 (blok v_ins_new), indentasi
  -- persis seperti yang tersimpan di katalog.
  v_old_raw TEXT := $q$      NEW.shift_code        := NULL;
      NEW.schedule_match    := false;
      NEW.is_late           := false;
      NEW.late_minutes      := 0;
      NEW.attendance_status := 'hadir';$q$;
  v_new_raw TEXT := $q$      NEW.shift_code        := NULL;
      NEW.schedule_match    := false;
      -- Telat lembur (keputusan produk 29 Nov 2026): acuan = jam mulai
      -- slot lembur approved TERAWAL hari ini. Telat tidak memblokir
      -- absen — hanya dicatat agar potongan bertingkat payroll mengalir.
      -- v_start_min bebas dipakai di cabang ini (v_shift NULL → belum terisi).
      v_start_min := (
        SELECT MIN(EXTRACT(HOUR FROM ot.start_time::time)::int * 60
                   + EXTRACT(MINUTE FROM ot.start_time::time)::int)
        FROM overtime_requests ot
        WHERE ot.user_id = NEW.user_id
          AND ot.date = v_date
          AND ot.status = 'approved'
          AND ot.start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      );
      NEW.is_late           := COALESCE(v_minutes > v_start_min, false);
      NEW.late_minutes      := GREATEST(v_minutes - v_start_min, 0);
      NEW.attendance_status := CASE WHEN NEW.is_late THEN 'terlambat' ELSE 'hadir' END;$q$;
  v_marker TEXT := 'Telat lembur (keputusan produk 29 Nov 2026)';
BEGIN
  v_old := replace(v_old_raw, chr(13), '');
  v_new := replace(v_new_raw, chr(13), '');
  v_def := replace(pg_get_functiondef('public.guard_attendance_self_write()'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'guard: telat lembur sudah dipatch — dilewati';
    RETURN;
  END IF;

  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen cabang INSERT lembur pada guard tidak ditemukan. Patch dibatalkan.';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
  RAISE NOTICE 'guard: telat lembur dihitung dari jam mulai lembur terawal';
END;
$patch_guard$;

-- ----------------------------------------------------------------------------
-- 1b. upsert_payroll_line — telat di atas tier terakhir ikut tier terakhir.
--     Sebelumnya telat 121+ menit dengan aturan "61 s/d 120" tidak cocok
--     dengan tier mana pun → Rp 0 (celah bebas potongan).
-- ----------------------------------------------------------------------------
DO $patch_tier$
DECLARE
  v_def TEXT;
  v_old TEXT;
  v_new TEXT;
  v_old_raw TEXT := $q$      v_late_cut := v_late_cut + v_nominal;$q$;
  v_new_raw TEXT := $q$      -- Telat melebihi batas tier terakhir → ikut nominal
      -- tier terakhir (aturan tidak punya celah bebas potongan;
      -- keputusan produk 29 Nov 2026). Tier yang cocok eksplisit —
      -- termasuk yang memang nominal 0 — tetap dihormati.
      IF v_nominal = 0 AND v_att.late_minutes > COALESCE((
           SELECT MAX((t->>'max')::int)
           FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
           WHERE t->>'max' IS NOT NULL
         ), 0) THEN
        v_nominal := COALESCE((
           SELECT (t->>'nominal')::numeric
           FROM jsonb_array_elements(COALESCE(p_cfg->'late_tiers', '[]'::jsonb)) t
           ORDER BY COALESCE((t->>'min')::int, 0) DESC
           LIMIT 1), 0);
      END IF;

      v_late_cut := v_late_cut + v_nominal;$q$;
  v_marker TEXT := 'Telat melebihi batas tier terakhir';
BEGIN
  v_old := replace(v_old_raw, chr(13), '');
  v_new := replace(v_new_raw, chr(13), '');
  v_def := replace(pg_get_functiondef('public.upsert_payroll_line(uuid,uuid,date,jsonb,uuid)'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'upsert_payroll_line: fallthrough tier terakhir sudah dipatch — dilewati';
    RETURN;
  END IF;

  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen v_late_cut pada upsert_payroll_line tidak ditemukan. Patch dibatalkan.';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
  RAISE NOTICE 'upsert_payroll_line: telat di atas tier terakhir ikut nominal tier terakhir';
END;
$patch_tier$;

-- ----------------------------------------------------------------------------
-- 2. Backfill baris lembur lama yang telat (termasuk absensi hari ini).
--    Trigger trg_attendance_payroll_refresh (AFTER UPDATE OF is_late...)
--    otomatis menghitung ulang slip org dengan payroll_enabled=true.
-- ----------------------------------------------------------------------------
WITH ot_min AS (
  SELECT ot.user_id, ot.date,
         MIN(EXTRACT(HOUR FROM ot.start_time::time)::int * 60
             + EXTRACT(MINUTE FROM ot.start_time::time)::int) AS start_min
  FROM overtime_requests ot
  WHERE ot.status = 'approved'
    AND ot.start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  GROUP BY ot.user_id, ot.date
)
UPDATE attendance a
SET is_late = true,
    late_minutes = EXTRACT(HOUR FROM (a.clock_in_time AT TIME ZONE 'Asia/Makassar'))::int * 60
                 + EXTRACT(MINUTE FROM (a.clock_in_time AT TIME ZONE 'Asia/Makassar'))::int
                 - o.start_min,
    attendance_status = 'terlambat'
FROM ot_min o
WHERE o.user_id = a.user_id
  AND o.date = a.date
  AND a.shift_code IS NULL
  AND a.schedule_match = false
  AND a.attendance_status = 'hadir'
  AND a.clock_in_time IS NOT NULL
  AND (EXTRACT(HOUR FROM (a.clock_in_time AT TIME ZONE 'Asia/Makassar'))::int * 60
       + EXTRACT(MINUTE FROM (a.clock_in_time AT TIME ZONE 'Asia/Makassar'))::int) > o.start_min;

-- ----------------------------------------------------------------------------
-- 3. Safety net: hitung ulang slip DRAFT yang memuat (a) baris telat
--    lembur, atau (b) telat reguler di atas batas tier terakhir org
--    (terdampak patch 1b) — pola 20261127000000 §4. Org tanpa config
--    atau dengan tier terakhir tanpa batas tidak terdampak 1b.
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
          AND a.is_late = true
          AND a.date >= (pl.period_month::date)
          AND a.date <  (pl.period_month::date + INTERVAL '1 month')
          AND (
            a.shift_code IS NULL
            OR a.late_minutes > COALESCE((
                 SELECT MAX((t->>'max')::int)
                 FROM jsonb_array_elements(COALESCE(
                   (SELECT value::jsonb FROM system_settings
                    WHERE organization_id = pl.organization_id
                      AND setting_key = 'payroll_config'),
                   '{}'::jsonb)) t
                 WHERE t->>'max' IS NOT NULL), 2147483647)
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
  RAISE NOTICE 'Slip DRAFT dengan telat lembur dihitung ulang';
END;
$recalc$;

NOTIFY pgrst, 'reload schema';
