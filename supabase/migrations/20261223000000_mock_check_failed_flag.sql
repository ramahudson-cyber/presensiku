-- Deteksi mock yang GAGAL (plugin error/timeout di sisi klien) bukan bukti
-- lokasi palsu, tapi juga bukan "aman". Tandai absen (mock_flag) agar muncul
-- di halaman Keamanan Absensi untuk ditinjau admin — pola yang sama dengan
-- mock_check_timeout (migration 20261222020000).
--
-- Tanpa ini, jalur mock_check_failed di mockLocationService.js benar-benar
-- lolos tanpa jejak: server tidak membaca field-nya sama sekali.
-- Hanya fungsi populasi integritas yang diganti; guard utama tidak disentuh.

CREATE OR REPLACE FUNCTION public.populate_attendance_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_src JSONB;
  v_rec RECORD;
  v_vel JSONB;
  v_mock_timeout BOOLEAN;
  v_mock_check_failed BOOLEAN;
BEGIN
  -- Pilih lokasi yang BARU berubah, bukan yang lama. Pada UPDATE (checkout),
  -- location_in sudah ada di baris lama sehingga tidak boleh dipakai sebagai
  -- sumber sinyal — gunakan location_out yang baru ditulis.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.location_out IS DISTINCT FROM OLD.location_out AND NEW.location_out IS NOT NULL THEN
      v_src := NEW.location_out;
    ELSIF NEW.location_in IS DISTINCT FROM OLD.location_in AND NEW.location_in IS NOT NULL THEN
      v_src := NEW.location_in;
    END IF;
  ELSE
    v_src := COALESCE(NEW.location_in, NEW.location_out);
  END IF;

  IF v_src IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_rec FROM parse_client_integrity(v_src);

  -- Cek mock timeout & gagal hanya untuk Android native (web/iOS memang tanpa plugin).
  v_mock_timeout := COALESCE(safe_bool(v_src->'client_integrity'->'mock_check_timeout'), false)
    AND COALESCE(v_rec.platform, '') = 'android'
    AND COALESCE(v_rec.runtime, '') = 'native';
  v_mock_check_failed := COALESCE(safe_bool(v_src->'client_integrity'->'mock_check_failed'), false)
    AND COALESCE(v_rec.platform, '') = 'android'
    AND COALESCE(v_rec.runtime, '') = 'native';

  NEW.client_integrity := jsonb_strip_nulls(jsonb_build_object(
    'mock_detected', v_rec.mock_detected,
    'mock_apps', v_rec.mock_apps,
    'emulator', v_rec.emulator,
    'rooted', v_rec.rooted,
    'runtime', v_rec.runtime,
    'app_version_code', v_rec.app_version_code,
    'platform', v_rec.platform,
    'mock_check_timeout', CASE WHEN v_mock_timeout THEN true END,
    'mock_check_failed',  CASE WHEN v_mock_check_failed THEN true END
  ));
  NEW.integrity_verdict := v_rec.integrity_verdict;
  NEW.mock_flag := v_rec.mock_detected
    OR v_rec.emulator
    OR v_mock_timeout
    OR v_mock_check_failed
    OR v_src ? 'integrity_violations';

  -- Velocity check hanya untuk check-in. Pakai waktu server (now()), bukan
  -- clock_in_time dari client yang belum dipaksakan oleh guard trigger.
  IF TG_OP = 'INSERT' AND NEW.location_in IS NOT NULL THEN
    v_vel := check_attendance_velocity(
      NEW.user_id,
      (NEW.location_in->>'latitude')::double precision,
      (NEW.location_in->>'longitude')::double precision,
      now()
    );
    IF COALESCE((v_vel->>'ok')::boolean, true) = false THEN
      NEW.mock_flag := true;
    END IF;
    NEW.client_integrity := NEW.client_integrity
      || jsonb_build_object('velocity', v_vel);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attendance_populate_integrity ON public.attendance;
CREATE TRIGGER attendance_populate_integrity
  BEFORE INSERT OR UPDATE
  ON public.attendance
  FOR EACH ROW
  EXECUTE FUNCTION public.populate_attendance_integrity();
