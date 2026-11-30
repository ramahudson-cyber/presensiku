-- ============================================================
-- MIGRATION: Absen masuk saat offline (antrean terkirim saat sinyal kembali)
-- ============================================================
-- Masalah: absen masuk memanggil RPC get_server_time, jadi tanpa internet
-- langsung gagal dan data pegawai hilang.
--
-- Prasyarat anti-manipulasi jam SUDAH ADA (20261201000000_time_tamper_guard):
-- sinyal waktu dari kernel diverifikasi sebelum absen diterima. Itulah yang
-- membuat absen offline aman dicatat dengan jam perangkat.
--
-- Perubahan di sini:
--   1. Kolom recorded_at / offline_recorded / synced_at pada attendance.
--   2. Guard memakai recorded_at sebagai acuan waktu untuk absen offline,
--      dengan batas 24 jam dan tolak jam masa depan.
--   3. Absen online TIDAK berubah sama sekali (tetap now()).
--
-- Kenapa aman: seluruh validasi lain tetap berjalan tanpa dikurangi —
-- jendela 15 menit, batas jam selesai shift, alpha terminal, radius,
-- integritas GPS, dan integritas waktu.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Kolom jejak absen offline
-- ----------------------------------------------------------------------------
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS recorded_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS offline_recorded BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS synced_at        TIMESTAMPTZ;

COMMENT ON COLUMN public.attendance.recorded_at IS
  'Waktu tombol absen ditekan di perangkat. NULL untuk absen online biasa';
COMMENT ON COLUMN public.attendance.offline_recorded IS
  'TRUE bila absen disimpan di perangkat dulu lalu terkirim belakangan';
COMMENT ON COLUMN public.attendance.synced_at IS
  'Kapan data benar-benar diterima server (untuk absen offline)';

CREATE INDEX IF NOT EXISTS idx_attendance_offline
  ON public.attendance (synced_at DESC)
  WHERE offline_recorded;

-- ----------------------------------------------------------------------------
-- 2. Patch guard: acuan waktu memakai recorded_at untuk absen offline
-- ----------------------------------------------------------------------------
DO $patch_offline_guard$
DECLARE
  v_def    TEXT;
  v_anchor TEXT;
  v_new    TEXT;
  v_vcheck TEXT;
  v_vinject TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'guard_attendance_self_write' AND n.nspname = 'public';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'guard_attendance_self_write tidak ditemukan';
  END IF;

  IF position('recorded_at' IN v_def) > 0 THEN
    RAISE NOTICE 'guard sudah memuat logika offline; dilewati';
    RETURN;
  END IF;

  -- (a) Acuan waktu: recorded_at bila absen offline, selain itu now().
  --     Ditulis di DECLARE agar v_wita/v_date/v_minutes ikut benar.
  v_anchor := 'v_now        TIMESTAMPTZ := now();';
  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen v_now tidak ditemukan. Patch dibatalkan.';
  END IF;

  v_new := $q$v_now        TIMESTAMPTZ := CASE
                            WHEN COALESCE(NEW.offline_recorded, false)
                                 AND NEW.recorded_at IS NOT NULL
                            THEN NEW.recorded_at
                            ELSE now()
                          END;$q$;

  v_def := replace(v_def, v_anchor, v_new);

  -- (b) Validasi tambahan khusus absen offline, disisipkan tepat setelah
  --     blok bypass service-role/platform-admin (sebelum cek peran lain).
  v_vcheck := $q$  IF auth.uid() IS NULL OR is_platform_admin() THEN
    RETURN NEW;
  END IF;$q$;

  IF position(v_vcheck IN v_def) = 0 THEN
    RAISE EXCEPTION 'Fragmen blok bypass tidak ditemukan. Patch dibatalkan.';
  END IF;

  v_vinject := $q$  IF auth.uid() IS NULL OR is_platform_admin() THEN
    RETURN NEW;
  END IF;

  -- Absen offline: jam kejadian dari perangkat, dengan batas kewajaran.
  -- Absen online tidak tersentuh (offline_recorded = false).
  IF TG_OP = 'INSERT' AND COALESCE(NEW.offline_recorded, false) THEN
    IF NEW.recorded_at IS NULL THEN
      RAISE EXCEPTION 'Absen offline tanpa waktu kejadian tidak dapat diterima';
    END IF;
    IF NEW.recorded_at > now() + INTERVAL '5 minutes' THEN
      RAISE EXCEPTION 'Waktu perangkat tidak wajar — aktifkan "Tanggal & waktu otomatis" di pengaturan HP';
    END IF;
    IF now() - NEW.recorded_at > INTERVAL '24 hours' THEN
      RAISE EXCEPTION 'Absen offline kadaluarsa (lebih dari 24 jam) — ajukan koreksi absensi';
    END IF;
    NEW.synced_at := now();
  END IF;$q$;

  v_def := replace(v_def, v_vcheck, v_vinject);

  EXECUTE v_def;
  RAISE NOTICE 'guard_attendance_self_write: absen offline aktif (maks 24 jam)';
END;
$patch_offline_guard$;

NOTIFY pgrst, 'reload schema';
