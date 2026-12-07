-- ============================================================
-- MIGRATION: Jenis koreksi bisa diubah saat edit (dengan validasi ulang)
-- ============================================================
-- Sebelumnya update_sanggahan mengunci jenis. Alasan penguncian: jenis
-- menentukan apa yang diubah review_sanggahan saat disetujui, dan jenis punya
-- syarat berbeda di create_sanggahan. Mengunci terlalu kaku (pegawai harus
-- batal + ajukan ulang hanya karena salah pilih jenis).
--
-- Solusi: jenis BOLEH diubah, tapi seluruh syarat create_sanggahan dijalankan
-- ULANG di sini. Tanggal TETAP dikunci — mengubah tanggal berarti mengoreksi
-- hari lain, itu harus jadi pengajuan baru (validasi lama akan ikut salah
-- karena dihitung terhadap tanggal berbeda).
--
-- Syarat yang divalidasi ulang (sama persis dengan create_sanggahan):
--   1. Jenis harus salah satu dari whitelist.
--   2. Anti-double: tidak boleh ada pending lain dengan (tanggal, jenis) sama.
--   3. jenis 'tidak_absen_pulang'  -> harus sudah absen masuk & belum pulang.
--   4. status alpha/terlambat      -> boleh (jalur lama).
--   5. status hadir + belum pulang -> hanya setelah batas absen pulang lewat.
--   6. Tanpa baris absensi         -> harus ada jadwal kerja (jadi alpha).
-- old_status DIHITUNG ULANG dan ikut disimpan, karena jenis baru bisa
-- mengubah status yang dikoreksi (mis. hadir->tanpa_pulang).
-- ============================================================

CREATE OR REPLACE FUNCTION public.update_sanggahan(
  p_sanggahan_id uuid,
  p_reason text,
  p_attachment_url text DEFAULT NULL::text,
  p_jenis text DEFAULT NULL::text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_org UUID := current_org_id();
  v_today DATE := (now() AT TIME ZONE 'Asia/Makassar')::DATE;
  v_row RECORD;
  v_att RECORD;
  v_status TEXT;
  v_att_id UUID;
  v_end_t TIME;
  v_start_t TIME;
  v_cross BOOLEAN;
  v_nc_deadline TIMESTAMPTZ;
  v_jenis TEXT := NULLIF(TRIM(LOWER(p_jenis)), '');
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Sesi tidak valid');
  END IF;

  IF p_sanggahan_id IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi tidak ditemukan');
  END IF;

  IF COALESCE(TRIM(p_reason), '') = '' THEN
    RETURN json_build_object('success', false, 'error', 'Alasan wajib diisi');
  END IF;

  SELECT id, user_id, status, tanggal, jenis, attachment_url, organization_id
    INTO v_row
  FROM sanggahan
  WHERE id = p_sanggahan_id;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi tidak ditemukan');
  END IF;

  IF v_row.user_id <> v_uid THEN
    RETURN json_build_object('success', false, 'error', 'Koreksi ini bukan milik Anda');
  END IF;

  IF v_row.status::text <> 'pending' THEN
    RETURN json_build_object('success', false, 'error', 'Hanya koreksi yang masih menunggu review yang bisa diedit');
  END IF;

  -- Tanpa p_jenis (NULL) = pertahankan jenis lama.
  IF v_jenis IS NULL THEN
    v_jenis := v_row.jenis;
  END IF;

  IF v_jenis IS NOT NULL AND v_jenis NOT IN ('keterlambatan', 'dinas_luar', 'tidak_hadir', 'kendala_sistem', 'tidak_absen_pulang') THEN
    RETURN json_build_object('success', false, 'error', 'Jenis sanggahan tidak valid');
  END IF;

  -- Anti-double: baris ini sendiri dikecualikan dari pengecekan.
  IF EXISTS (
    SELECT 1 FROM sanggahan
    WHERE user_id = v_uid
      AND tanggal = v_row.tanggal
      AND status = 'pending'
      AND id <> p_sanggahan_id
      AND COALESCE(jenis, '') = COALESCE(v_jenis, '')
  ) THEN
    RETURN json_build_object('success', false, 'error',
      'Sudah ada koreksi sejenis menunggu review untuk tanggal ini. Batalkan yang lama bila ingin mengganti.');
  END IF;

  -- ── Validasi ulang syarat per jenis (cermin create_sanggahan) ──
  SELECT id, attendance_status::text AS st, clock_in_time, clock_out_time, shift_code
    INTO v_att
  FROM attendance WHERE user_id = v_uid AND date = v_row.tanggal;

  IF FOUND THEN
    v_status := v_att.st;
    v_att_id := v_att.id;

    IF v_jenis = 'tidak_absen_pulang' THEN
      IF v_att.clock_in_time IS NULL OR v_att.clock_out_time IS NOT NULL THEN
        RETURN json_build_object('success', false, 'error',
          'Tidak ada absen pulang yang perlu dikoreksi pada tanggal ini');
      END IF;
    ELSIF v_status IN ('alpha', 'terlambat') THEN
      NULL; -- jalur lama, tidak berubah
    ELSIF v_status = 'hadir'
          AND v_att.clock_in_time IS NOT NULL
          AND v_att.clock_out_time IS NULL THEN
      SELECT ss.end_time, COALESCE(ss.crosses_midnight, false), ss.start_time
        INTO v_end_t, v_cross, v_start_t
      FROM shift_schedules ss
      WHERE ss.shift_code = v_att.shift_code
        AND ss.day_of_week = (EXTRACT(DOW FROM v_row.tanggal)::int + 6) % 7
        AND (ss.organization_id = v_row.organization_id OR ss.organization_id IS NULL)
      ORDER BY ss.organization_id NULLS LAST
      LIMIT 1;
      v_nc_deadline := ((v_row.tanggal + COALESCE(v_end_t, TIME '23:59')) AT TIME ZONE 'Asia/Makassar')
        + CASE WHEN COALESCE(v_cross, false) AND v_end_t IS NOT NULL AND v_end_t <= COALESCE(v_start_t, v_end_t)
               THEN INTERVAL '1 day' ELSE INTERVAL '0 minutes' END
        + INTERVAL '1 hour';
      IF v_row.tanggal < v_today OR (NOW() AT TIME ZONE 'Asia/Makassar') > v_nc_deadline THEN
        v_status := 'tanpa_pulang';
      ELSE
        RETURN json_build_object('success', false, 'error',
          'Batas absen pulang belum lewat — sanggahan terbuka 1 jam setelah jam selesai shift');
      END IF;
    ELSE
      RETURN json_build_object('success', false, 'error', 'Status ' || v_att.st || ' tidak dapat disanggah');
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM employee_schedules WHERE user_id = v_uid AND date = v_row.tanggal) THEN
      RETURN json_build_object('success', false, 'error', 'Tidak ada absensi/jadwal kerja pada tanggal tersebut');
    END IF;
    v_status := 'alpha';
  END IF;

  -- Lampiran: pakai URL baru bila diberikan, kalau tidak pertahankan yang lama.
  UPDATE sanggahan
  SET reason = TRIM(p_reason),
      jenis = v_jenis,
      old_status = v_status,
      attendance_id = COALESCE(attendance_id, v_att_id),
      attachment_url = COALESCE(NULLIF(TRIM(p_attachment_url), ''), v_row.attachment_url)
  WHERE id = p_sanggahan_id;

  RETURN json_build_object('success', true, 'message', 'Koreksi diperbarui');
END;
$function$;

REVOKE ALL ON FUNCTION public.update_sanggahan(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sanggahan(uuid, text, text, text) TO authenticated;

-- Buang signature lama (3 argumen) agar tidak ada dua versi yang membingungkan.
DROP FUNCTION IF EXISTS public.update_sanggahan(uuid, text, text);
