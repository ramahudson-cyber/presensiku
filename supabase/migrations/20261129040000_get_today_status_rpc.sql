-- ============================================================
-- MIGRATION: RPC ringkas status absen hari ini
-- ============================================================
-- Masalah:
--   Beranda pegawai (halaman paling sering dibuka) melakukan ±13 request
--   terpisah, termasuk menarik SELURUH baris `attendance` hari ini
--   (±1.424 B/baris) padahal UI hanya butuh beberapa nilai. Ditambah
--   query terpisah untuk jadwal shift, shift malam kemarin, dan sinyal
--   integritas yang tidak dipakai beranda.
--
-- Solusi:
--   Satu fungsi yang mengembalikan JSON ringkas (~200 B) berisi:
--     - status absensi hari ini (masuk/pulang/status/telat)
--     - shift yang dijadwalkan hari ini (kode + jam) bila ada
--     - baris absensi KEMARIN yang masih terbuka (shift malam) bila berlaku
--   Semua dari query index tunggal, dieksekusi di database (tanpa egress
--   antar-tabel).
--
--   SECURITY DEFINER + p_user default auth.uid(): pegawai hanya bisa membaca
--   barisnya sendiri; RLS tidak perlu dilanggar.
--
--   Nilai kembalian memakai nama kolom yang SAMA dengan tabel asal supaya
--   pemanggil dapat memakai objek ini langsung tanpa pemetaan ulang.
--
-- Catatan: fungsi ini READ-ONLY (tidak menulis apa pun) dan tidak menggantikan
--   guard absensi — semua validasi tetap di guard_attendance_self_write().
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_today_status(p_user UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid      UUID;
  v_date     DATE := (now() AT TIME ZONE 'Asia/Makassar')::date;
  v_y_date   DATE := v_date - 1;
  v_dow      INT;
  v_shift    TEXT;
  v_today    JSONB;
  v_yday     JSONB;
  v_sched    JSONB;
BEGIN
  -- SECURITY DEFINER melewati RLS, jadi p_user dari client TIDAK boleh
  -- dipercaya: pegawai bisa mengirim id orang lain dan membaca absensinya.
  -- Pemanggil non-admin selalu dipaksa membaca barisnya sendiri.
  v_uid := COALESCE(auth.uid(), p_user);
  IF NOT is_org_admin() THEN
    v_uid := auth.uid();
  END IF;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('date', v_date, 'today', NULL, 'schedule', NULL, 'yesterday', NULL);
  END IF;

  SELECT es.shift_code INTO v_shift
  FROM employee_schedules es
  WHERE es.user_id = v_uid AND es.date = v_date
  LIMIT 1;

  v_dow := (EXTRACT(ISODOW FROM v_date)::int - 1);

  -- Jadwal shift hari ini (jam dari shift_schedules instansi).
  IF v_shift IS NOT NULL THEN
    SELECT jsonb_build_object(
      'shift_code', es.shift_code,
      'name', s.name,
      'start_time', ss.start_time,
      'end_time', ss.end_time,
      'crosses_midnight', COALESCE(ss.crosses_midnight, false),
      'is_working_day', ss.is_working_day
    ) INTO v_sched
    FROM employee_schedules es
    LEFT JOIN shifts s
      ON s.organization_id = es.organization_id AND s.code = es.shift_code
    LEFT JOIN shift_schedules ss
      ON ss.organization_id = es.organization_id
     AND ss.shift_code = es.shift_code
     AND ss.day_of_week = v_dow
    WHERE es.user_id = v_uid AND es.date = v_date
    LIMIT 1;
  END IF;

  -- Absensi hari ini — kolom yang dipakai beranda saja.
  SELECT to_jsonb(a) INTO v_today
  FROM (
    SELECT id, date, clock_in_time, clock_out_time, attendance_status,
           is_late, late_minutes, shift_code, notes
    FROM attendance
    WHERE user_id = v_uid AND date = v_date
    LIMIT 1
  ) a;

  -- Baris kemarin yang masih terbuka (shift malam lintas tengah malam).
  IF v_today IS NULL THEN
    SELECT to_jsonb(a) INTO v_yday
    FROM (
      SELECT id, date, clock_in_time, clock_out_time, attendance_status,
             is_late, late_minutes, shift_code, notes
      FROM attendance
      WHERE user_id = v_uid AND date = v_y_date
        AND clock_in_time IS NOT NULL AND clock_out_time IS NULL
      LIMIT 1
    ) a;
    -- Hanya relevan bila shift kemarin memang lintas tengah malam.
    IF v_yday IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM shift_schedules ss
        WHERE ss.shift_code = v_yday->>'shift_code'
          AND ss.day_of_week = (EXTRACT(ISODOW FROM v_y_date)::int - 1)
          AND COALESCE(ss.crosses_midnight, false)
          AND (ss.organization_id = current_org_id() OR ss.organization_id IS NULL)
      ) THEN
        v_yday := NULL;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'date', v_date,
    'today', v_today,
    'schedule', v_sched,
    'yesterday', v_yday
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_today_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_today_status(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
