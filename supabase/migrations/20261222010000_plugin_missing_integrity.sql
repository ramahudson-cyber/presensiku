-- Plugin mock-location tidak tersedia (APK lama/dimodifikasi) kini dihitung
-- pelanggaran integritas di server, bukan hanya pesan di client.
-- Tanpa ini, APK yang gagal melakukan deteksi mock tetap bisa absen.
--
-- parse_client_integrity TIDAK diubah (menambah kolom output = ganti tipe
-- kembalian, harus DROP dan memutus pemakainya). assert_client_integrity
-- membaca plugin_missing langsung dari JSON.

CREATE OR REPLACE FUNCTION public.assert_client_integrity(
  p_user_id UUID,
  p_loc     JSONB,
  p_kind    TEXT DEFAULT 'in'  -- 'in' | 'out'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v RECORD;
  v_action        TEXT := COALESCE(attendance_setting('attendance_mock_action', 'reject'), 'reject');
  v_req_native    BOOLEAN := COALESCE(attendance_setting('attendance_require_android_native', 'false'), 'false') = 'true';
  v_req_binding   BOOLEAN := COALESCE(attendance_setting('attendance_require_device_binding', 'false'), 'false') = 'true';
  v_req_integrity BOOLEAN := COALESCE(attendance_setting('attendance_require_integrity', 'false'), 'false') = 'true';
  v_min_version   INT     := COALESCE(NULLIF(regexp_replace(COALESCE(attendance_setting('attendance_min_app_version_code', '0'), '0'), '[^0-9]', '', 'g'), '')::int, 0);
  v_visitor       TEXT := p_loc->>'device_visitor_id';
  v_binding_ok    BOOLEAN;
  v_violations    TEXT[] := ARRAY[]::TEXT[];
  v_signal        JSONB;
BEGIN
  IF p_loc IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'violations', '[]'::jsonb);
  END IF;

  SELECT * INTO v FROM parse_client_integrity(p_loc);

  -- (a) mock location terdeteksi
  IF v.mock_detected THEN
    v_violations := array_append(v_violations, 'mock_location');
  END IF;

  -- (a2) plugin deteksi tidak tersedia di APK native = tidak bisa diverifikasi.
  --      Hanya untuk Android native; web/iPhone memang tanpa plugin.
  IF COALESCE(safe_bool(p_loc->'client_integrity'->'plugin_missing'), false)
     AND COALESCE(v.runtime, '') = 'native'
     AND COALESCE(v.platform, '') = 'android' THEN
    v_violations := array_append(v_violations, 'integrity_missing');
  END IF;

  -- (b) emulator: pelanggaran keras (fake GPS paling mudah di emulator),
  --     selalu ditolak saat action='reject'. Root hanya ditandai.
  IF v.emulator THEN v_violations := array_append(v_violations, 'emulator'); END IF;
  IF v.rooted   THEN v_violations := array_append(v_violations, 'rooted');   END IF;

  -- (c) Android wajib native (APK), bukan web/PWA
  IF v_req_native AND COALESCE(v.platform, '') = 'android'
     AND COALESCE(v.runtime, '') <> 'native' THEN
    v_violations := array_append(v_violations, 'android_not_native');
  END IF;

  -- (d) versi APK minimal
  IF v_min_version > 0 AND COALESCE(v.app_version_code, 0) < v_min_version
     AND COALESCE(v.runtime, '') = 'native' THEN
    v_violations := array_append(v_violations, 'app_version_too_old');
  END IF;

  -- (e) Play Integrity
  IF v_req_integrity THEN
    IF v.integrity_verdict IS NULL OR v.integrity_verdict <> 'MEETS_DEVICE_INTEGRITY' THEN
      v_violations := array_append(v_violations, 'integrity_failed');
    END IF;
  END IF;

  -- (f) device binding: visitor_id harus ada di user_devices aktif & trusted.
  --     Dilewati bila Android-web sudah ditolak (pesan lebih informatif).
  IF v_req_binding AND NOT ('android_not_native' = ANY(v_violations)) THEN
    SELECT EXISTS (
      SELECT 1 FROM user_devices d
      WHERE d.user_id = p_user_id
        AND d.visitor_id = v_visitor
        AND d.is_active = true
        AND d.is_trusted = true
    ) INTO v_binding_ok;
    IF v_visitor IS NULL OR NOT v_binding_ok THEN
      v_violations := array_append(v_violations, 'device_not_bound');
    END IF;
  END IF;

  v_signal := jsonb_build_object(
    'mock_detected', v.mock_detected,
    'mock_apps', v.mock_apps,
    'emulator', v.emulator,
    'rooted', v.rooted,
    'runtime', v.runtime,
    'app_version_code', v.app_version_code,
    'platform', v.platform,
    'integrity_verdict', v.integrity_verdict,
    'plugin_missing', COALESCE(safe_bool(p_loc->'client_integrity'->'plugin_missing'), false),
    'violations', to_jsonb(v_violations)
  );

  -- Mock/fake GPS & emulator = pelanggaran keras: default DITOLAK.
  IF (v.mock_detected OR v.emulator) AND v_action = 'reject' THEN
    IF v.emulator THEN
      RAISE EXCEPTION 'Absensi dari emulator ditolak. Gunakan perangkat HP asli.';
    END IF;
    RAISE EXCEPTION 'Terdeteksi lokasi palsu (fake GPS). Absensi ditolak.';
  END IF;

  -- Kebijakan keras lain (native/integrity/binding/plugin hilang) juga menolak
  -- bila reject.
  IF array_length(v_violations, 1) > 0 AND v_action = 'reject'
     AND (v_req_native OR v_req_integrity OR v_req_binding
          OR 'integrity_missing' = ANY(v_violations)) THEN
    RAISE EXCEPTION 'Absensi ditolak: %', array_to_string(v_violations, ', ');
  END IF;

  RETURN jsonb_build_object('ok', array_length(v_violations, 1) IS NULL,
                            'violations', to_jsonb(v_violations),
                            'signal', v_signal);
END;
$$;

REVOKE ALL ON FUNCTION public.assert_client_integrity(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_client_integrity(uuid, jsonb, text) TO authenticated, service_role;
