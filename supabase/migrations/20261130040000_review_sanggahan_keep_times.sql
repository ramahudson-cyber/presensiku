-- ============================================================
-- MIGRATION: review_sanggahan tidak lagi menghapus jam kehadiran
-- ============================================================
-- Bug yang diperbaiki:
--   Cabang "jenis lain" (dinas_luar, tidak_hadir, kendala_sistem) mengosongkan
--   clock_in_time DAN clock_out_time saat koreksi disetujui. Akibatnya:
--
--     1. Bukti kehadiran hilang permanen. Jam masuk yang benar (mis. 13.03)
--        lenyap, padahal yang dikoreksi hanya statusnya.
--     2. Baris "Tidak Absen Pulang" pada tanggal yang sama ikut HILANG dari
--        daftar koreksi, karena query mendeteksi tanpa-pulang lewat
--        `clock_in_time IS NOT NULL AND clock_out_time IS NULL`. Setelah jam
--        masuk dikosongkan, syarat itu tidak terpenuhi lagi sehingga pegawai
--        kehilangan hak mengoreksi absen pulangnya.
--
-- Perbaikan: hanya isi kolom yang memang jadi bagian koreksi itu.
--   - keterlambatan      : is_late, late_minutes (jam tidak disentuh)  [tidak berubah]
--   - tidak_absen_pulang : clock_out_time saja                         [tidak berubah]
--   - jenis lain         : attendance_status, is_late, late_minutes.
--                          clock_in_time & clock_out_time DIPERTAHANKAN.
--
-- Catatan: baris yang sudah terlanjur kehilangan jam tidak bisa dipulihkan
-- otomatis oleh fungsi ini (datanya sudah tertimpa). Pemulihan satu kali
-- dilakukan terpisah memakai sanggahan.revert_snapshot.
-- ============================================================

DO $mig$
DECLARE
  v_def TEXT;
  v_before INT;
  v_after INT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'review_sanggahan' AND n.nspname = 'public';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'review_sanggahan tidak ditemukan';
  END IF;

  -- Hapus pasangan 'clock_in_time = NULL,' + 'clock_out_time = NULL,' di dalam
  -- blok UPDATE yang menyetel attendance_status='hadir'. Regex menoleransi
  -- indentasi berbeda (ada dua cabang: attendance_id ada / tidak ada).
  v_before := (LENGTH(v_def) - LENGTH(REPLACE(v_def, 'clock_in_time = NULL,', '')))
              / LENGTH('clock_in_time = NULL,');

  IF v_before = 0 THEN
    RAISE EXCEPTION 'Pola clock_in_time = NULL tidak ditemukan — periksa manual';
  END IF;

  v_def := regexp_replace(
    v_def,
    '[ \t]*clock_in_time = NULL,[ \t]*\r?\n[ \t]*clock_out_time = NULL,[ \t]*\r?\n',
    '',
    'g'
  );

  v_after := (LENGTH(v_def) - LENGTH(REPLACE(v_def, 'clock_in_time = NULL,', '')))
             / LENGTH('clock_in_time = NULL,');

  EXECUTE v_def;

  RAISE NOTICE 'review_sanggahan diperbarui: % baris pengosongan jam dihapus (sisa %)',
    v_before - v_after, v_after;
END
$mig$;

NOTIFY pgrst, 'reload schema';
