-- Kontrak API absensi: klien mengirim flag `is_mocked` (alias eksplisit dari
-- `mock_detected`) pada payload lokasi. Server harus membacanya agar request
-- dengan is_mocked=true ditolak — termasuk bila hanya alias ini yang terkirim.
--
-- parse_client_integrity tidak menambah kolom output (tipe kembalian tetap),
-- hanya urutan COALESCE yang diperluas.

CREATE OR REPLACE FUNCTION public.parse_client_integrity(p_loc jsonb)
 RETURNS TABLE(mock_detected boolean, mock_apps text, emulator boolean, rooted boolean, runtime text, app_version_code integer, platform text, integrity_verdict text)
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT
    COALESCE(
      safe_bool(p_loc->'mock_detected'),
      safe_bool(p_loc->'is_mocked'),
      safe_bool(p_loc->'client_integrity'->'mock_detected'),
      safe_bool(p_loc->'client_integrity'->'is_mocked'),
      false
    ) AS mock_detected,
    COALESCE(
      NULLIF(p_loc->'client_integrity'->>'mock_apps', ''),
      NULLIF(p_loc->>'mock_apps', '')
    ) AS mock_apps,
    COALESCE(safe_bool(p_loc->'client_integrity'->'emulator'), false) AS emulator,
    COALESCE(safe_bool(p_loc->'client_integrity'->'rooted'), false)   AS rooted,
    COALESCE(p_loc->>'runtime', p_loc->'client_integrity'->>'runtime') AS runtime,
    COALESCE(safe_int(p_loc->'app_version_code'),
             safe_int(p_loc->'client_integrity'->'app_version_code'))  AS app_version_code,
    COALESCE(p_loc->>'platform', p_loc->'client_integrity'->>'platform') AS platform,
    p_loc->>'integrity_verdict' AS integrity_verdict;
$function$;
