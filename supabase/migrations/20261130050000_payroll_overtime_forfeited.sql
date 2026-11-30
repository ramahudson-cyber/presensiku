-- ============================================================
-- MIGRATION: Slip gaji menampilkan lembur yang hangus
-- ============================================================
-- Aturan yang sudah berjalan: lembur hanya dibayar bila pegawai absen pulang
-- di tanggal lembur (termasuk tanggal+1 untuk lembur lintas tengah malam).
-- Bila tidak, upahnya dianggap 0 (hangus).
--
-- Masalah: pegawai hanya melihat baris lembur HILANG dari slip — tanpa
-- penjelasan apa pun. Sulit dibedakan dari "tidak ada lembur bulan ini".
--
-- Perbaikan: simpan nominal & jam lembur yang hangus sebagai snapshot pada
-- baris slip, lalu UI menampilkannya sebagai baris keterangan Rp0.
--
--   overtime_forfeited_hours  NUMERIC(6,2)  DEFAULT 0
--   overtime_forfeited_amount NUMERIC(14,2) DEFAULT 0
--
-- Nilai ini TIDAK memengaruhi total_received (memang hangus). Hanya
-- keterangan agar slip jujur & bisa dipertanggungjawabkan.
--
-- Pendekatan patch: body diambil dari katalog (pg_get_functiondef) lalu
-- fragmen diganti. Setiap fragmen WAJIB ditemukan; bila tidak, migrasi
-- gagal dengan pesan jelas (tidak pernah diam-diam tidak diterapkan).
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Kolom snapshot lembur hangus
-- ----------------------------------------------------------------------------
ALTER TABLE public.payroll_lines
  ADD COLUMN IF NOT EXISTS overtime_forfeited_hours  NUMERIC(6,2)  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS overtime_forfeited_amount NUMERIC(14,2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.payroll_lines.overtime_forfeited_hours IS
  'Jam lembur disetujui yang HANGUS karena tidak absen pulang (snapshot)';
COMMENT ON COLUMN public.payroll_lines.overtime_forfeited_amount IS
  'Uang lembur yang HANGUS karena tidak absen pulang. TIDAK masuk total_received';

-- ----------------------------------------------------------------------------
-- 2. Patch upsert_payroll_line
--    Menambah variabel penampung + menghitung lembur hangus dari daftar
--    lembur yang sama (satu query, bukan dua kali bolak-balik ke tabel).
-- ----------------------------------------------------------------------------
DO $patch_ot_forfeit$
DECLARE
  v_def TEXT;
  v_frag TEXT[][] := ARRAY[
    -- [1] deklarasi variabel penampung
    ARRAY[
      $q$  v_ot_hours NUMERIC(6,2) := 0;
  v_ot_amount NUMERIC(14,2) := 0;$q$,
      $q$  v_ot_hours NUMERIC(6,2) := 0;
  v_ot_amount NUMERIC(14,2) := 0;
  v_otf_hours NUMERIC(6,2) := 0;
  v_otf_amount NUMERIC(14,2) := 0;$q$
    ],
    -- [2] INSERT: tambahkan dua kolom baru sebelum total_received
    ARRAY[
      $q$  overtime_hours, overtime_amount, total_received,$q$,
      $q$  overtime_hours, overtime_amount,
    overtime_forfeited_hours, overtime_forfeited_amount, total_received,$q$
    ],
    -- [3] VALUES: tambahkan dua nilai baru pada posisi yang sama
    ARRAY[
      $q$  v_ot_hours, v_ot_amount, v_received,$q$,
      $q$  v_ot_hours, v_ot_amount, v_otf_hours, v_otf_amount, v_received,$q$
    ],
    -- [4] ON CONFLICT: ikut perbarui saat slip dihitung ulang
    ARRAY[
      $q$    overtime_hours = EXCLUDED.overtime_hours,
    overtime_amount = EXCLUDED.overtime_amount,$q$,
      $q$    overtime_hours = EXCLUDED.overtime_hours,
    overtime_amount = EXCLUDED.overtime_amount,
    overtime_forfeited_hours = EXCLUDED.overtime_forfeited_hours,
    overtime_forfeited_amount = EXCLUDED.overtime_forfeited_amount,$q$
    ]
  ];
  v_marker TEXT := 'v_otf_hours';
  v_i INT;
  -- Sisipkan hitungan lembur hangus tepat sebelum rumus v_received.
  v_anchor TEXT := $q$v_received := GREATEST(v_base - v_total_cut, 0) + v_ot_amount;$q$;
  v_inject TEXT := $q$-- Lembur yang HANGUS (tidak absen pulang pada tanggal selesai lembur).
  -- Tidak menambah penerimaan; hanya dicatat agar slip bisa dijelaskan.
  SELECT COALESCE(SUM(ot.approved_hours), 0), COALESCE(SUM(ot.pay_amount), 0)
    INTO v_otf_hours, v_otf_amount
  FROM overtime_requests ot
  WHERE ot.user_id = p_user
    AND ot.organization_id = p_org
    AND ot.status = 'approved'
    AND ot.date >= v_start
    AND ot.date <= v_end
    AND NOT EXISTS (
      SELECT 1 FROM attendance ca
      WHERE ca.user_id = ot.user_id
        AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                           THEN ot.date + 1 ELSE ot.date END
        AND ca.clock_out_time IS NOT NULL
    );

  v_received := GREATEST(v_base - v_total_cut, 0) + v_ot_amount;$q$;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'upsert_payroll_line' AND n.nspname = 'public';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'upsert_payroll_line tidak ditemukan';
  END IF;

  -- Idempotent: patch sudah ada -> berhenti tanpa error.
  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'upsert_payroll_line sudah memuat lembur hangus; dilewati';
    RETURN;
  END IF;

  -- Hanya fragmen [1]..[4] (patch lama tetap dipertahankan).
  FOR v_i IN 1 .. array_length(v_frag, 1) LOOP
    IF position(v_frag[v_i][1] IN v_def) = 0 THEN
      RAISE EXCEPTION 'Fragmen % tidak ditemukan pada upsert_payroll_line. Patch dibatalkan.', v_i;
    END IF;
    v_def := replace(v_def, v_frag[v_i][1], v_frag[v_i][2]);
  END LOOP;

  -- Hitung lembur hangus dari sumber yang sama dengan lembur dibayar.
  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen rumus v_received tidak ditemukan. Patch dibatalkan.';
  END IF;
  v_def := replace(v_def, v_anchor, v_inject);

  EXECUTE v_def;
  RAISE NOTICE 'upsert_payroll_line: lembur hangus tercatat di slip';
END;
$patch_ot_forfeit$;

-- ----------------------------------------------------------------------------
-- 3. Backfill slip lama: hitung ulang lembur hangus untuk baris yang sudah ada
-- ----------------------------------------------------------------------------
UPDATE public.payroll_lines pl
SET
  overtime_forfeited_hours = COALESCE(otf.hours, 0),
  overtime_forfeited_amount = COALESCE(otf.amount, 0)
FROM (
  SELECT ot.user_id,
         ot.organization_id,
         date_trunc('month', ot.date)::date AS period,
         SUM(COALESCE(ot.approved_hours, 0)) AS hours,
         SUM(COALESCE(ot.pay_amount, 0))     AS amount
  FROM public.overtime_requests ot
  WHERE ot.status = 'approved'
    -- Hanya yang TIDAK punya absen pulang pada tanggal selesai lembur
    AND NOT EXISTS (
      SELECT 1 FROM public.attendance ca
      WHERE ca.user_id = ot.user_id
        AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                           THEN ot.date + 1 ELSE ot.date END
        AND ca.clock_out_time IS NOT NULL
    )
  GROUP BY 1, 2, 3
) otf
WHERE pl.user_id = otf.user_id
  AND pl.organization_id = otf.organization_id
  AND pl.period_month = otf.period;

-- Slip yang lemburnya semua hangus: pastikan kolom bayar tetap 0
UPDATE public.payroll_lines pl
SET overtime_hours = 0, overtime_amount = 0
WHERE NOT EXISTS (
  SELECT 1 FROM public.overtime_requests ot
  WHERE ot.user_id = pl.user_id
    AND ot.organization_id = pl.organization_id
    AND ot.status = 'approved'
    AND date_trunc('month', ot.date)::date = pl.period_month
    AND EXISTS (
      SELECT 1 FROM public.attendance ca
      WHERE ca.user_id = ot.user_id
        AND ca.date = CASE WHEN ot.end_time::time <= ot.start_time::time
                           THEN ot.date + 1 ELSE ot.date END
        AND ca.clock_out_time IS NOT NULL
    )
);

NOTIFY pgrst, 'reload schema';
