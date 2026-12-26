-- Ambang akurasi "terlalu sempurna" diturunkan 5 m -> 3 m: GPS jujur di langit
-- terbuka rutin 3-5 m, sebelumnya ikut ditolak sebagai SUSPICIOUS_ACCURACY
-- (false positive, absen jujur gagal). Fake GPS khas ±1 m tetap tertangkap.
-- Definisi diambil dari pg_get_functiondef live + ganti ambang.

CREATE OR REPLACE FUNCTION public.match_attendance_location(p_latitude double precision, p_longitude double precision, p_accuracy double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_nearest attendance_locations%ROWTYPE;
  v_match   attendance_locations%ROWTYPE;
  v_nearest_distance DOUBLE PRECISION;
  v_match_distance   DOUBLE PRECISION;
  v_tolerance        DOUBLE PRECISION := LEAST(COALESCE(p_accuracy, 0), COALESCE(NULLIF(attendance_setting('gps_tolerance_meter', '0'), '')::double precision, 0));
  v_result            JSONB;
BEGIN
  IF p_latitude IS NULL OR p_longitude IS NULL THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Lokasi wajib dikirim saat absen',
      'distance', null,
      'radius', null,
      'suspicious_accuracy', false
    );
  END IF;

  -- Ambil lokasi terdekat untuk pesan dan tampilan, walaupun belum masuk radius.
  SELECT l.*
    INTO v_nearest
  FROM attendance_locations l
  WHERE l.is_active = true
    AND l.organization_id = current_org_id()
  ORDER BY geo_distance_m(p_latitude, p_longitude, l.latitude, l.longitude), l.id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Tidak ada lokasi instansi aktif',
      'distance', null,
      'radius', null,
      'location_id', null,
      'location_name', null,
      'puskesmas_name', null,
      'suspicious_accuracy', false
    );
  END IF;

  v_nearest_distance := geo_distance_m(
    p_latitude, p_longitude, v_nearest.latitude, v_nearest.longitude
  );

  -- Tolak akurasi yang tidak dikirim atau terlalu sempurna sebelum menerima match.
  IF p_accuracy IS NULL OR p_accuracy <= 0 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Akurasi GPS tidak dikirim perangkat',
      'distance', round(v_nearest_distance)::INT,
      'radius', v_nearest.radius_meter,
      'location_id', v_nearest.id,
      'location_name', v_nearest.name,
      'puskesmas_name', v_nearest.name,
      'location_latitude', v_nearest.latitude,
      'location_longitude', v_nearest.longitude,
      'puskesmas_latitude', v_nearest.latitude,
      'puskesmas_longitude', v_nearest.longitude,
      'suspicious_accuracy', true
    );
  END IF;

  IF p_accuracy < 3 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Akurasi GPS mencurigakan (' || round(p_accuracy::numeric, 1) || 'm)',
      'distance', round(v_nearest_distance)::INT,
      'radius', v_nearest.radius_meter,
      'location_id', v_nearest.id,
      'location_name', v_nearest.name,
      'puskesmas_name', v_nearest.name,
      'location_latitude', v_nearest.latitude,
      'location_longitude', v_nearest.longitude,
      'puskesmas_latitude', v_nearest.latitude,
      'puskesmas_longitude', v_nearest.longitude,
      'suspicious_accuracy', true
    );
  END IF;

  SELECT l.*
    INTO v_match
  FROM attendance_locations l
  WHERE l.is_active = true
    AND l.organization_id = current_org_id()
    AND geo_distance_m(p_latitude, p_longitude, l.latitude, l.longitude)
        <= l.radius_meter + v_tolerance
  ORDER BY geo_distance_m(p_latitude, p_longitude, l.latitude, l.longitude), l.id
  LIMIT 1;

  IF FOUND THEN
    v_match_distance := geo_distance_m(
      p_latitude, p_longitude, v_match.latitude, v_match.longitude
    );

    v_result := jsonb_build_object(
      'valid', true,
      'error', null,
      'distance', round(v_match_distance)::INT,
      'distance_from_location', round(v_match_distance)::INT,
      'radius', v_match.radius_meter,
      'location_id', v_match.id,
      'location_name', v_match.name,
      'puskesmas_name', v_match.name,
      'location_latitude', v_match.latitude,
      'location_longitude', v_match.longitude,
      'puskesmas_latitude', v_match.latitude,
      'puskesmas_longitude', v_match.longitude,
      'suspicious_accuracy', false
    );
    RETURN v_result;
  END IF;

  RETURN jsonb_build_object(
    'valid', false,
    'error', 'Luar radius lokasi absensi',
    'distance', round(v_nearest_distance)::INT,
    'distance_from_location', round(v_nearest_distance)::INT,
    'radius', v_nearest.radius_meter,
    'location_id', v_nearest.id,
    'location_name', v_nearest.name,
    'puskesmas_name', v_nearest.name,
    'location_latitude', v_nearest.latitude,
    'location_longitude', v_nearest.longitude,
    'puskesmas_latitude', v_nearest.latitude,
    'puskesmas_longitude', v_nearest.longitude,
    'suspicious_accuracy', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.verify_attendance_location_impl(p_latitude double precision, p_longitude double precision, p_accuracy double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_location attendance_locations%ROWTYPE;
  v_distance DOUBLE PRECISION;
  v_radius INT;
  v_within_radius BOOLEAN;
  v_latest_rejection INTERVAL;
BEGIN
  -- 1. Ambil lokasi aktif
  SELECT * INTO v_location
  FROM attendance_locations
  WHERE is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Tidak ada lokasi puskesmas aktif',
      'distance', null,
      'radius', null
    );
  END IF;

  v_radius := v_location.radius_meter;

  -- 2. Hitung jarak (Haversine) di server
  v_distance := 6371000 * 2 * asin(
    sqrt(
      power(sin(radians(p_latitude - v_location.latitude) / 2), 2)
      + cos(radians(v_location.latitude))
      * cos(radians(p_latitude))
      * power(sin(radians(p_longitude - v_location.longitude) / 2), 2)
    )
  );

  -- 3. Validasi radius dengan toleransi akurasi GPS
  -- distance <= (radius + accuracy) — mencegah fluktuasi kecil GPS
  v_within_radius := v_distance <= (v_radius + COALESCE(p_accuracy, 0));

  -- 4. Anti-fake-GPS: accuracy terlalu sempurna (< 3m) = curiga
  IF p_accuracy IS NOT NULL AND p_accuracy < 3 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error', 'Akurasi GPS mencurigakan (' || round(p_accuracy::numeric, 1) || 'm)',
      'distance', round(v_distance)::INT,
      'radius', v_radius,
      'puskesmas_name', v_location.name,
      'suspicious_accuracy', true
    );
  END IF;

  -- 5. Kembalikan hasil
  RETURN jsonb_build_object(
    'valid', v_within_radius,
    'error', CASE WHEN v_within_radius THEN null ELSE 'Luar radius puskesmas' END,
    'distance', round(v_distance)::INT,
    'radius', v_radius,
    'puskesmas_name', v_location.name,
    'puskesmas_latitude', v_location.latitude,
    'puskesmas_longitude', v_location.longitude,
    'suspicious_accuracy', false
  );
END;
$function$;
