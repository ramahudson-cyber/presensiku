-- ============================================================
-- MIGRATION: Buang salinan client_integrity dari JSONB lokasi
-- ============================================================
-- Masalah:
--   Client mengirim sinyal integritas di dalam payload lokasi
--   (location_in/location_out) karena parse_client_integrity() memang membaca
--   `emulator`/`rooted` HANYA dari `p_loc->'client_integrity'`.
--   Trigger populate_attendance_integrity() lalu mengekstrak sinyal itu ke
--   kolom `attendance.client_integrity` (dibaca halaman Keamanan Absensi).
--
--   Akibatnya JSONB lokasi menyimpan SALINAN penuh sinyal yang sudah ada di
--   kolom sendiri. Pengukuran di DB: `location_in` ±789 B/baris sedangkan
--   seluruh baris attendance ±1.424 B — salinan ini ±164 B/baris terbuang
--   pada SETIAP pembacaan (egress), untuk data yang sudah tersimpan rapi.
--
-- Solusi:
--   Ekstraksi TETAP berjalan persis seperti sekarang (urutan tidak diubah),
--   lalu salinan di JSONB lokasi dibuang sebelum baris disimpan. Deteksi
--   mock/emulator/rooted, velocity check, dan mock_flag TIDAK berubah:
--   semuanya memakai v_src sebelum pembersihan.
--
--   Kolom location_in/location_out tetap menyimpan data yang benar-benar
--   dipakai UI: latitude, longitude, accuracy, altitude, distance_*,
--   matched_location_*, runtime/platform/app_version_code/device_visitor_id
--   (dipakai halaman keamanan & detail absensi).
--
-- Data lama TIDAK diubah oleh migrasi ini (tidak ada UPDATE massal):
--   baris lama tetap punya salinan, dan itu tidak merusak apa pun karena UI
--   membaca kolom client_integrity. Pembersihan data historis dilakukan
--   terpisah bila diperlukan.
--
-- Pendekatan patch mengikuti migrasi 20261127000000: definisi AKTIF diambil
-- dari katalog, fragmen WAJIB ditemukan, migrasi GAGAL bila tidak cocok.
-- Idempotent: patch yang sudah ada terdeteksi dan dilewati.
-- ============================================================

DO $patch_integrity_slim$
DECLARE
  v_def TEXT;
  v_old TEXT;
  v_new TEXT;
  v_marker TEXT := 'Salinan sinyal integritas di JSONB lokasi dibuang';
BEGIN
  v_def := replace(pg_get_functiondef('public.populate_attendance_integrity()'::regprocedure), chr(13), '');

  IF position(v_marker IN v_def) > 0 THEN
    RAISE NOTICE 'populate_attendance_integrity: pembersihan salinan sudah ada — dilewati';
    RETURN;
  END IF;

  -- Titik sisip: tepat sebelum RETURN NEW; pada akhir fungsi.
  v_old := $q$  RETURN NEW;
END;
$function$$q$;

  v_new := $q$  -- Salinan sinyal integritas di JSONB lokasi dibuang: nilainya
  -- sudah tersimpan utuh di kolom attendance.client_integrity (dibaca halaman
  -- Keamanan Absensi). Deteksi di atas memakai v_src sebelum baris ini.
  IF NEW.location_in IS NOT NULL AND NEW.location_in ? 'client_integrity' THEN
    NEW.location_in := NEW.location_in - 'client_integrity';
  END IF;
  IF NEW.location_out IS NOT NULL AND NEW.location_out ? 'client_integrity' THEN
    NEW.location_out := NEW.location_out - 'client_integrity';
  END IF;

  RETURN NEW;
END;
$function$$q$;

  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen RETURN NEW pada populate_attendance_integrity tidak ditemukan. Patch dibatalkan.';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
  RAISE NOTICE 'populate_attendance_integrity: salinan client_integrity dihapus dari JSONB lokasi';
END;
$patch_integrity_slim$;

NOTIFY pgrst, 'reload schema';
