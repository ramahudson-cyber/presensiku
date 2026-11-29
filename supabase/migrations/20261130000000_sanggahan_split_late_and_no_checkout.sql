-- ============================================================
-- MIGRATION: Koreksi Telat dan Tanpa-Pulang dipisah per masalah
-- ============================================================
-- Masalah:
--   1. Satu tanggal hanya boleh punya SATU koreksi pending
--      (unique index uniq_sanggahan_pending), padahal satu hari bisa
--      punya dua masalah berbeda: telat DAN tidak absen pulang.
--   2. Baris "tanpa pulang" hanya diambil untuk attendance_status='hadir',
--      sehingga hari berstatus 'terlambat' yang juga tak ada absen pulang
--      tidak pernah ditawarkan sebagai koreksi "Tidak Absen Pulang".
--      (Diperbaiki di sisi klien: sanggahService.js)
--   3. review_sanggahan mengosongkan clock_in_time DAN clock_out_time untuk
--      semua jenis koreksi. Akibatnya menyetujui koreksi "Tidak Absen Pulang"
--      justru menghapus bukti kehadiran, dan menyetujui koreksi "Terlambat"
--      menghapus jam pulang yang sudah benar.
--
-- Aturan baru (satu koreksi = satu masalah):
--   - jenis 'keterlambatan'      -> hanya is_late=false, late_minutes=0.
--                                    Jam masuk & pulang TIDAK disentuh.
--   - jenis 'tidak_absen_pulang' -> hanya clock_out_time diisi dari jam
--                                    selesai lembur (approved) hari itu;
--                                    bila tidak ada lembur, jam selesai shift.
--                                    is_late/late_minutes TIDAK disentuh.
--   - jenis lain (dinas_luar, tidak_hadir, kendala_sistem) -> perilaku lama.
--
-- Unique index diganti ke (user_id, tanggal, jenis) agar dua masalah pada
-- tanggal yang sama bisa dikoreksi sekaligus, tanpa membuka pintu double
-- untuk jenis yang sama.
-- ============================================================

-- ----------------------------------------------------------------------------
-- 1. Unique index: satu pending per (user, tanggal, jenis)
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.uniq_sanggahan_pending;

-- COALESCE: baris lama bisa punya jenis NULL; jangan sampai dua NULL lolos.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_sanggahan_pending
  ON public.sanggahan (user_id, tanggal, COALESCE(jenis, ''))
  WHERE status::text = 'pending';

-- ----------------------------------------------------------------------------
-- 2. create_sanggahan — anti-double per jenis, dan terima 'tanpa_pulang'
--    untuk baris berstatus terlambat. Ditulis utuh dari definisi aktif.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sanggahan(
  p_tanggal date,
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
  v_att RECORD;
  v_status TEXT;
  v_att_id UUID;
  v_end_t TIME;
  v_start_t TIME;
  v_cross BOOLEAN;
  v_nc_deadline TIMESTAMPTZ;
  v_jenis TEXT := NULLIF(TRIM(LOWER(p_jenis)), '');
BEGIN
  IF v_uid IS NULL OR v_org IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Sesi tidak valid');
  END IF;

  IF p_tanggal IS NULL OR p_tanggal > v_today THEN
    RETURN json_build_object('success', false, 'error', 'Tanggal tidak valid');
  END IF;

  IF COALESCE(TRIM(p_reason), '') = '' THEN
    RETURN json_build_object('success', false, 'error', 'Alasan wajib diisi');
  END IF;

  IF v_jenis IS NOT NULL AND v_jenis NOT IN ('keterlambatan', 'dinas_luar', 'tidak_hadir', 'kendala_sistem', 'tidak_absen_pulang') THEN
    RETURN json_build_object('success', false, 'error', 'Jenis sanggahan tidak valid');
  END IF;

  -- Anti-double per (tanggal, jenis): tanggal yang sama boleh punya dua
  -- koreksi berbeda (mis. telat + tidak absen pulang).
  IF EXISTS (
    SELECT 1 FROM sanggahan
    WHERE user_id = v_uid AND tanggal = p_tanggal AND status = 'pending'
      AND COALESCE(jenis, '') = COALESCE(v_jenis, '')
  ) THEN
    RETURN json_build_object('success', false, 'error', 'Sudah ada koreksi sejenis menunggu review untuk tanggal ini');
  END IF;

  SELECT id, attendance_status::text AS st, clock_in_time, clock_out_time, shift_code
    INTO v_att
  FROM attendance WHERE user_id = v_uid AND date = p_tanggal;

  IF FOUND THEN
    v_status := v_att.st;
    v_att_id := v_att.id;

    IF v_jenis = 'tidak_absen_pulang' THEN
      -- Koreksi absen pulang: hanya boleh untuk yang sudah masuk tapi belum
      -- pulang (termasuk yang berstatus terlambat — telat dikoreksi terpisah).
      IF v_att.clock_in_time IS NULL OR v_att.clock_out_time IS NOT NULL THEN
        RETURN json_build_object('success', false, 'error', 'Tidak ada absen pulang yang perlu dikoreksi pada tanggal ini');
      END IF;
    ELSIF v_status IN ('alpha', 'terlambat') THEN
      NULL; -- jalur lama, tidak berubah
    ELSIF v_status = 'hadir'
          AND v_att.clock_in_time IS NOT NULL
          AND v_att.clock_out_time IS NULL THEN
      -- Hadir tapi tidak pernah absen pulang — sanggahan terbuka setelah
      -- batas absen pulang (jam selesai shift + 1 jam) terlewati.
      SELECT ss.end_time, COALESCE(ss.crosses_midnight, false), ss.start_time
        INTO v_end_t, v_cross, v_start_t
      FROM shift_schedules ss
      WHERE ss.shift_code = v_att.shift_code
        AND ss.day_of_week = (EXTRACT(DOW FROM p_tanggal)::int + 6) % 7
        AND (ss.organization_id = v_org OR ss.organization_id IS NULL)
      ORDER BY ss.organization_id NULLS LAST
      LIMIT 1;
      v_nc_deadline := ((p_tanggal + COALESCE(v_end_t, TIME '23:59')) AT TIME ZONE 'Asia/Makassar')
        + CASE WHEN COALESCE(v_cross, false) AND v_end_t IS NOT NULL AND v_end_t <= COALESCE(v_start_t, v_end_t)
               THEN INTERVAL '1 day' ELSE INTERVAL '0 minutes' END
        + INTERVAL '1 hour';
      IF p_tanggal < v_today OR (NOW() AT TIME ZONE 'Asia/Makassar') > v_nc_deadline THEN
        v_status := 'tanpa_pulang';
      ELSE
        RETURN json_build_object('success', false, 'error', 'Batas absen pulang belum lewat — sanggahan terbuka 1 jam setelah jam selesai shift');
      END IF;
    ELSE
      RETURN json_build_object('success', false, 'error', 'Status ' || v_att.st || ' tidak dapat disanggah');
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM employee_schedules WHERE user_id = v_uid AND date = p_tanggal) THEN
      RETURN json_build_object('success', false, 'error', 'Tidak ada absensi/jadwal kerja pada tanggal tersebut');
    END IF;
    v_status := 'alpha';
  END IF;

  INSERT INTO sanggahan (user_id, organization_id, tanggal, attendance_id, old_status, reason, attachment_url, jenis, status)
  VALUES (v_uid, v_org, p_tanggal, v_att_id, v_status, TRIM(p_reason), p_attachment_url, v_jenis, 'pending');

  RETURN json_build_object('success', true, 'message', 'Sanggahan terkirim, menunggu review admin');
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. review_sanggahan — satu koreksi hanya mengubah hal yang dikoreksinya.
--    Ditulis utuh (CREATE OR REPLACE) karena patch fragmen terlalu rapuh
--    terhadap indentasi; seluruh perilaku lain dipertahankan apa adanya.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_sanggahan(
  p_sanggahan_id uuid,
  p_approve boolean,
  p_rejection_reason text DEFAULT NULL::text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_org UUID;
  v_s RECORD;
  v_new_att_id UUID;
  v_shift TEXT;
  v_target_att UUID;
  v_snapshot JSONB;
  v_ot_end TIME;
BEGIN
  SELECT role::TEXT INTO v_role FROM profiles WHERE id = v_uid;
  IF v_role IS NULL OR v_role NOT IN ('super_admin', 'admin', 'admin_puskesmas') THEN
    RETURN json_build_object('success', false, 'error', 'Akses ditolak');
  END IF;

  SELECT * INTO v_s FROM sanggahan WHERE id = p_sanggahan_id;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'Sanggahan tidak ditemukan');
  END IF;
  IF v_s.status <> 'pending' THEN
    RETURN json_build_object('success', false, 'error', 'Sanggahan sudah diproses');
  END IF;

  IF v_role <> 'super_admin' THEN
    SELECT organization_id INTO v_org FROM profiles WHERE id = v_uid;
    IF v_org IS NULL OR v_org <> v_s.organization_id THEN
      RETURN json_build_object('success', false, 'error', 'Tidak berhak memproses sanggahan ini');
    END IF;
  END IF;

  IF p_approve THEN
    -- Jam pulang untuk koreksi 'tidak_absen_pulang': jam selesai lembur
    -- approved hari itu; bila tidak ada lembur, jam selesai shift.
    -- NULL bila keduanya tidak ada -> ditolak, jangan mengarang jam.
    IF v_s.jenis = 'tidak_absen_pulang' THEN
      SELECT MAX(ot.end_time) INTO v_ot_end
      FROM overtime_requests ot
      WHERE ot.user_id = v_s.user_id
        AND ot.date = v_s.tanggal
        AND ot.status = 'approved';

      IF v_ot_end IS NULL THEN
        SELECT ss.end_time INTO v_ot_end
        FROM attendance a
        JOIN shift_schedules ss
          ON ss.shift_code = a.shift_code
         AND ss.day_of_week = (EXTRACT(DOW FROM v_s.tanggal)::int + 6) % 7
        WHERE a.user_id = v_s.user_id AND a.date = v_s.tanggal
          AND (ss.organization_id = v_s.organization_id OR ss.organization_id IS NULL)
        ORDER BY ss.organization_id NULLS LAST
        LIMIT 1;
      END IF;

      IF v_ot_end IS NULL THEN
        RETURN json_build_object('success', false, 'error',
          'Tidak ada jam selesai lembur/shift untuk tanggal ini');
      END IF;
    END IF;

    v_target_att := v_s.attendance_id;
    IF v_target_att IS NULL THEN
      SELECT id INTO v_target_att
      FROM attendance
      WHERE user_id = v_s.user_id AND date = v_s.tanggal;
    END IF;

    IF v_target_att IS NOT NULL THEN
      SELECT jsonb_build_object(
        'existed', true,
        'attendance_id', a.id,
        'attendance_status', a.attendance_status::text,
        'is_late', a.is_late,
        'late_minutes', a.late_minutes,
        'clock_in_time', a.clock_in_time,
        'clock_out_time', a.clock_out_time,
        'notes', a.notes,
        'jenis', v_s.jenis
      ) INTO v_snapshot
      FROM attendance a WHERE a.id = v_target_att;
    ELSE
      v_snapshot := jsonb_build_object('existed', false);
    END IF;

    IF v_s.attendance_id IS NOT NULL THEN
      IF v_s.jenis = 'keterlambatan' THEN
        -- Hanya maafkan telat; jam masuk & pulang tidak disentuh.
        UPDATE attendance
        SET is_late = false,
            late_minutes = 0,
            notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                         THEN 'Keterlambatan dikoreksi via sanggahan'
                         ELSE notes || ' — keterlambatan dikoreksi via sanggahan' END
        WHERE id = v_s.attendance_id;
      ELSIF v_s.jenis = 'tidak_absen_pulang' THEN
        -- Hanya isi jam pulang; status telat tidak disentuh.
        UPDATE attendance
        SET clock_out_time = COALESCE(
              clock_out_time,
              (v_s.tanggal + v_ot_end) AT TIME ZONE 'Asia/Makassar'
            ),
            notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                         THEN 'Absen pulang dikoreksi via sanggahan'
                         ELSE notes || ' — absen pulang dikoreksi via sanggahan' END
        WHERE id = v_s.attendance_id;
      ELSE
        UPDATE attendance
        SET attendance_status = 'hadir',
            is_late = false,
            late_minutes = 0,
            clock_in_time = NULL,
            clock_out_time = NULL,
            notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                         THEN 'Dikoreksi via sanggahan'
                         ELSE notes || ' — dikoreksi via sanggahan' END
        WHERE id = v_s.attendance_id;
      END IF;
      v_new_att_id := v_s.attendance_id;
    ELSE
      SELECT shift_code INTO v_shift
      FROM employee_schedules WHERE user_id = v_s.user_id AND date = v_s.tanggal;

      IF EXISTS (SELECT 1 FROM attendance WHERE user_id = v_s.user_id AND date = v_s.tanggal) THEN
        IF v_s.jenis = 'keterlambatan' THEN
          UPDATE attendance
          SET is_late = false,
              late_minutes = 0,
              notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                           THEN 'Keterlambatan dikoreksi via sanggahan'
                           ELSE notes || ' — keterlambatan dikoreksi via sanggahan' END
          WHERE user_id = v_s.user_id AND date = v_s.tanggal
          RETURNING id INTO v_new_att_id;
        ELSIF v_s.jenis = 'tidak_absen_pulang' THEN
          UPDATE attendance
          SET clock_out_time = COALESCE(
                clock_out_time,
                (v_s.tanggal + v_ot_end) AT TIME ZONE 'Asia/Makassar'
              ),
              notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                           THEN 'Absen pulang dikoreksi via sanggahan'
                           ELSE notes || ' — absen pulang dikoreksi via sanggahan' END
          WHERE user_id = v_s.user_id AND date = v_s.tanggal
          RETURNING id INTO v_new_att_id;
        ELSE
          UPDATE attendance
          SET attendance_status = 'hadir',
              is_late = false,
              late_minutes = 0,
              clock_in_time = NULL,
              clock_out_time = NULL,
              notes = CASE WHEN COALESCE(TRIM(notes), '') = ''
                           THEN 'Dikoreksi via sanggahan'
                           ELSE notes || ' — dikoreksi via sanggahan' END
          WHERE user_id = v_s.user_id AND date = v_s.tanggal
          RETURNING id INTO v_new_att_id;
        END IF;
      ELSE
        INSERT INTO attendance (user_id, date, attendance_status, is_late, late_minutes, schedule_match, shift_code, notes, clock_out_time)
        VALUES (v_s.user_id, v_s.tanggal, 'hadir', false, 0, true, v_shift, 'Dikoreksi via sanggahan',
                CASE WHEN v_s.jenis = 'tidak_absen_pulang'
                     THEN (v_s.tanggal + v_ot_end) AT TIME ZONE 'Asia/Makassar'
                     ELSE NULL END)
        RETURNING id INTO v_new_att_id;
      END IF;
    END IF;

    UPDATE sanggahan
    SET status = 'approved',
        reviewed_by = v_uid,
        reviewed_at = NOW(),
        rejection_reason = NULL,
        attendance_id = COALESCE(v_new_att_id, attendance_id),
        revert_snapshot = v_snapshot,
        updated_at = NOW()
    WHERE id = p_sanggahan_id;

    RETURN json_build_object('success', true, 'message', 'Sanggahan disetujui');
  ELSE
    IF COALESCE(TRIM(p_rejection_reason), '') = '' THEN
      RETURN json_build_object('success', false, 'error', 'Alasan penolakan wajib diisi');
    END IF;

    UPDATE sanggahan
    SET status = 'rejected',
        rejection_reason = TRIM(p_rejection_reason),
        reviewed_by = v_uid,
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_sanggahan_id;

    RETURN json_build_object('success', true, 'message', 'Sanggahan ditolak');
  END IF;
END;
$function$;

NOTIFY pgrst, 'reload schema';
