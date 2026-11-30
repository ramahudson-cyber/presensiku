-- ============================================================
-- MIGRATION: Deteksi manipulasi jam perangkat (anti-fraud absensi)
-- ============================================================
-- Masalah: System.currentTimeMillis() / Date.now() BISA diubah pengguna
-- ("can be set by the user, so the time may jump backwards or forwards" —
-- dokumentasi Android). Pegawai bisa memundurkan jam HP lalu absen seolah
-- datang lebih awal, atau memajukan jam untuk lolos jendela waktu.
--
-- Solusi: klien mengirim sinyal waktu dari sumber yang tidak bisa disentuh
-- pengguna (plugin TimeGuardPlugin di APK):
--   wall_ms          -> jam dinding perangkat (bisa dipalsukan)
--   trusted_wall_ms  -> jam jaringan Android, API 33+ (TIDAK bisa dipalsukan)
--   elapsed_ms       -> monotonic sejak boot (TIDAK bisa dipalsukan)
--   auto_time_on     -> apakah jam otomatis (NTP) aktif
--   session_drift_ms -> penyimpangan performance.now() vs jam dinding
-- Server yang memutuskan (klien tidak pernah jadi otoritas).
--
-- Prinsip sama seperti assert_client_integrity di
-- 20261009000000_anti_fake_gps_hardening.sql: fail-closed untuk sinyal yang
-- hilang hanya bila setting menuntutnya, agar APK lama tidak langsung
-- memblokir seluruh pegawai. Admin menyalakan pengetatan lewat setting.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Kolom jejak waktu pada attendance
-- ----------------------------------------------------------------------------
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS time_verified BOOLEAN,
  ADD COLUMN IF NOT EXISTS time_skew_ms  BIGINT,
  ADD COLUMN IF NOT EXISTS time_source  TEXT;

COMMENT ON COLUMN public.attendance.time_verified IS
  'TRUE bila jam perangkat terverifikasi (kernel/sesi), FALSE bila menyimpang, NULL bila tak ada sinyal';
COMMENT ON COLUMN public.attendance.time_skew_ms IS
  'Selisih jam perangkat vs jam jaringan (ms). Positif = jam perangkat lebih maju';
COMMENT ON COLUMN public.attendance.time_source IS
  'Sumber verifikasi: kernel | session | none';

-- ----------------------------------------------------------------------------
-- 2. Helper: baca setting absensi (sudah ada attendance_setting, dipakai ulang)
-- ----------------------------------------------------------------------------
-- attendance_setting(p_key, p_default) didefinisikan di
-- 20261009000000_anti_fake_gps_hardening.sql:172-187 (SECURITY DEFINER,
-- dibatasi current_org_id). Tidak perlu didefinisikan ulang.

-- ----------------------------------------------------------------------------
-- 3. Fungsi penilai integritas waktu
-- ----------------------------------------------------------------------------
-- Mengembalikan JSONB:
--   { ok, verified, source, skew_ms, violations[] }
-- Tidak melempar exception sendiri; pemanggil (guard trigger) yang memutuskan,
-- agar event keamanan tercatat SEBELUM penolakan.
CREATE OR REPLACE FUNCTION public.evaluate_time_integrity(
  p_signals JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_wall     BIGINT;
  v_trusted  BIGINT;
  v_drift    BIGINT;
  v_auto     BOOLEAN;
  v_skew     BIGINT;
  v_max_skew BIGINT;
  v_require  BOOLEAN;
  v_source   TEXT := 'none';
  v_verified BOOLEAN := NULL;
  v_violations TEXT[] := '{}';
BEGIN
  IF p_signals IS NULL OR p_signals = '{}'::jsonb THEN
    RETURN jsonb_build_object(
      'ok', true, 'verified', NULL, 'source', 'none',
      'skew_ms', NULL, 'violations', to_jsonb(v_violations));
  END IF;

  v_wall    := NULLIF(p_signals->>'wall_ms', '')::bigint;
  v_trusted := NULLIF(p_signals->>'trusted_wall_ms', '')::bigint;
  v_drift   := NULLIF(p_signals->>'session_drift_ms', '')::bigint;
  v_auto    := CASE WHEN p_signals ? 'auto_time_on' AND p_signals->>'auto_time_on' IS NOT NULL
                    THEN (p_signals->>'auto_time_on')::boolean END;

  v_max_skew := COALESCE(
    NULLIF(regexp_replace(
      COALESCE(attendance_setting('attendance_time_skew_max_minutes', '5'),
               '5'), '[^0-9]', '', 'g'), '')::bigint, 5
  ) * 60 * 1000;

  v_require := COALESCE(attendance_setting('attendance_require_auto_time', 'false'), 'false') = 'true';

  -- Lapis 1: jam jaringan vs jam perangkat (paling kuat, APK API 33+).
  IF v_wall IS NOT NULL AND v_trusted IS NOT NULL THEN
    v_source := 'kernel';
    v_skew   := v_wall - v_trusted;
    v_verified := ABS(v_skew) <= v_max_skew;
    IF NOT v_verified THEN
      v_violations := array_append(v_violations,
        format('selisih jam perangkat vs jaringan %s menit', round(ABS(v_skew) / 60000.0, 1)));
    END IF;
  -- Lapis 2: drift sesi (semua platform, termasuk web).
  ELSIF v_drift IS NOT NULL THEN
    v_source := 'session';
    v_skew   := v_drift;
    v_verified := ABS(v_drift) <= v_max_skew;
    IF NOT v_verified THEN
      v_violations := array_append(v_violations,
        format('jam berubah %s menit selama aplikasi terbuka', round(ABS(v_drift) / 60000.0, 1)));
    END IF;
  END IF;

  -- Jam otomatis dimatikan: bukan pelanggaran, kecuali admin menuntutnya.
  IF v_auto IS NOT NULL AND v_auto = false THEN
    IF v_require THEN
      v_violations := array_append(v_violations, 'jam otomatis (tanggal & waktu otomatis) dimatikan');
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok',         COALESCE(array_length(v_violations, 1), 0) = 0,
    'verified',   v_verified,
    'source',     v_source,
    'skew_ms',    v_skew,
    'violations', to_jsonb(v_violations)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_time_integrity(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_time_integrity(jsonb) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Patch guard_attendance_self_write: nilai waktu + tolak bila menyimpang
-- ----------------------------------------------------------------------------
-- Pola patch fragmen: setiap pola WAJIB ditemukan, jika tidak migrasi gagal
-- dengan pesan jelas (tidak pernah diam-diam tidak diterapkan).
DO $patch_time_guard$
DECLARE
  v_def     TEXT;
  v_anchor  TEXT;
  v_inject  TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'guard_attendance_self_write' AND n.nspname = 'public';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'guard_attendance_self_write tidak ditemukan';
  END IF;

  -- Idempotent: sudah dipatch -> berhenti.
  IF position('time_integrity' IN v_def) > 0 THEN
    RAISE NOTICE 'guard sudah memuat pemeriksaan waktu; dilewati';
    RETURN;
  END IF;

  -- Sisipkan pemeriksaan tepat sebelum radius diperiksa (baris terakhir
  -- cabang INSERT). location_in sudah berisi sinyal waktu dari klien.
  -- Indentasi & perataan ':=' harus persis sesuai definisi aktif.
  v_anchor := 'NEW.location_in       := assert_within_radius(NEW.location_in);';

  IF position(v_anchor IN v_def) = 0 THEN
    -- Fallback: cari bentuk tanpa perataan (versi definisi lain).
    v_anchor := 'NEW.location_in := assert_within_radius(NEW.location_in);';
  END IF;

  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen assert_within_radius tidak ditemukan pada guard. Patch dibatalkan.';
  END IF;

  v_inject := $inj$-- Integritas waktu perangkat: tolak bila jam terbukti menyimpang.
    DECLARE
      v_ti JSONB;
    BEGIN
      v_ti := evaluate_time_integrity(NEW.location_in);

      NEW.time_verified := (v_ti->>'verified')::boolean;
      NEW.time_skew_ms  := NULLIF(v_ti->>'skew_ms', '')::bigint;
      NEW.time_source   := COALESCE(v_ti->>'source', 'none');

      IF COALESCE((v_ti->>'ok')::boolean, true) = false THEN
        -- Catat SEBELUM menolak supaya admin melihat percobaannya.
        PERFORM log_attendance_security_event(
          'TIME_TAMPER_REJECTED',
          'critical',
          NEW.location_in,
          ARRAY(SELECT jsonb_array_elements_text(v_ti->'violations'))
        );
        RAISE EXCEPTION 'Waktu perangkat tidak wajar — aktifkan "Tanggal & waktu otomatis" di pengaturan HP lalu coba lagi';
      END IF;
    END;

    NEW.location_in := assert_within_radius(NEW.location_in);$inj$;

  v_def := replace(v_def, v_anchor, v_inject);
  EXECUTE v_def;
  RAISE NOTICE 'guard_attendance_self_write: integritas waktu aktif';
END;
$patch_time_guard$;

-- ----------------------------------------------------------------------------
-- 5. Setting baru (kategori attendance_security)
-- ----------------------------------------------------------------------------
INSERT INTO public.system_settings (organization_id, setting_key, value, category)
SELECT o.id, s.k, s.v, 'attendance_security'
FROM public.organizations o
CROSS JOIN (VALUES
  ('attendance_time_skew_max_minutes', '5'),
  ('attendance_require_auto_time',     'false')
) AS s(k, v)
ON CONFLICT (organization_id, setting_key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
