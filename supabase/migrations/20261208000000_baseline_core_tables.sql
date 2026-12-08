-- ============================================================================
-- MIGRATION: baseline tabel inti e-Hadir (presensiku) — 2026-12-08
-- ============================================================================
-- MASALAH (temuan Critical C1, audit 2026-12-08):
--   13 tabel yang dipakai aplikasi tidak dibuat oleh satu pun dari 119
--   migrasi repo, begitu juga 8 dari 9 enum public. Akibatnya RLS + index
--   tabel inti tidak bisa diverifikasi dari repo, dan DB produksi tidak
--   bisa dibangun ulang dari repo.
--
-- ISI:
--   CREATE TABLE (13 tabel) + 9 enum + constraint + index + 7 fungsi +
--   3 trigger update_updated_at — definisi PERSIS dari dump skema live
--   2026-12-08 (Management API query endpoint, tersimpan di
--   draft-baseline-migrasi/live-schema/*.json). Tanpa perubahan perilaku.
--
-- STATUS DI LIVE — PENTING:
--   Semua objek di file ini SUDAH ADA di database live. Migrasi ini
--   dicatat sebagai applied lewat `migration repair --status applied`
--   dan TIDAK PERNAH dieksekusi terhadap live. Jangan jalankan file ini
--   langsung ke database produksi.
--   Untuk environment baru (rebuild from scratch), file ini berjalan
--   sebagai migrasi terbaru; migrasi lama 20260913000001/02 sudah
--   defensif (melewati tabel yang belum ada).
--
-- KEPUTUSAN YANG DIREPRODUKSI APA ADANYA (tindak lanjut terpisah):
--   * RLS `notifications` TETAP MATI seperti live (tidak di-ENABLE).
--   * Default password di create_pegawai_with_auth direproduksi apa
--     adanya (lihat komentar di definisi fungsi).
--   * Policy RLS roles/notifications/schedules + 3 trigger set_org +
--     trigger auth.users -> handle_new_user() ada di migrasi lanjutan
--     20261208010000 (butuh is_platform_admin()/set_org_from_user()
--     yang baru didefinisikan di 20260913000001/02).
--
-- Idempotent: CREATE TYPE dibungkus DO/EXCEPTION, CREATE TABLE/INDEX
-- memakai IF NOT EXISTS.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. EXTENSION — uuid_generate_v4() dipakai sebagai default id di
--    attendance, announcements, notifications (live: uuid-ossp 1.1).
-- --------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- --------------------------------------------------------------------------
-- 1. ENUMS — nilai TERVERIFIKASI dari live pg_type/pg_enum (2026-12-08).
--    Hanya leave_type yang dibuat di migrasi repo; 8 lainnya hilang.
--    Catatan: employee_status, employment_status, request_status,
--    request_type, shift_code TIDAK dipakai sebagai tipe kolom mana pun
--    (profiles.employee_status adalah text; kolom shift_code adalah text
--    dengan default 'PG'::shift_code). Enum tetap dibuat di sini supaya
--    rebuild sama dengan live.
-- --------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.attendance_status AS ENUM ('hadir', 'terlambat', 'izin', 'sakit', 'cuti', 'alpha');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('super_admin', 'admin_puskesmas', 'kepala_unit', 'pegawai', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.employee_status AS ENUM ('asn', 'pppk_penuh_waktu', 'pppk_paruh_waktu', 'tpk');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.employment_status AS ENUM ('ASN', 'PPPK_PENUH_WAKTU', 'PPPK_PARUH_WAKTU', 'TPK');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_type AS ENUM ('tahunan', 'sakit', 'bersalin', 'alasan_penting', 'izin');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.request_status AS ENUM ('MENUNGGU', 'DISETUJUI', 'DITOLAK');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.request_type AS ENUM ('IZIN', 'SAKIT', 'CUTI', 'TUGAS_LUAR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.shift_code AS ENUM ('PG', 'SR', 'SI', 'ML', 'LB');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- --------------------------------------------------------------------------
-- attendance — 32 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  clock_in_time timestamptz DEFAULT now(),
  clock_out_time timestamptz,
  location_in jsonb,
  location_out jsonb,
  selfie_in_url text,
  selfie_out_url text,
  attendance_status public.attendance_status DEFAULT 'hadir'::attendance_status,
  shift_code text DEFAULT 'PG'::shift_code,
  is_late boolean DEFAULT false,
  late_minutes integer DEFAULT 0,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  device_visitor_id text,
  device_name text,
  schedule_match boolean DEFAULT true,
  organization_id uuid,
  client_integrity jsonb,
  integrity_verdict text,
  mock_flag boolean NOT NULL DEFAULT false,
  time_verified boolean,
  time_skew_ms bigint,
  time_source text,
  recorded_at timestamptz,
  offline_recorded boolean NOT NULL DEFAULT false,
  synced_at timestamptz,
  face_verified boolean,
  face_distance numeric(5,4),
  face_fail_reason text
);

ALTER TABLE public.attendance ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);
ALTER TABLE public.attendance ADD CONSTRAINT attendance_user_id_date_key UNIQUE (user_id, date);

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- profiles — 21 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid NOT NULL,
  username varchar(20) NOT NULL,
  full_name varchar(100) NOT NULL,
  email varchar(100) NOT NULL,
  role public.user_role NOT NULL DEFAULT 'pegawai'::user_role,
  employee_status text,
  nip varchar(20),
  phone varchar(20),
  department varchar(100),
  position varchar(100),
  default_shift text DEFAULT 'PG'::shift_code,
  profile_photo_url text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  face_encoding jsonb,
  password_changed boolean DEFAULT false,
  avatar_url text,
  organization_id uuid,
  auth_email text,
  created_by uuid,
  active_org_override uuid
);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_email_key UNIQUE (email);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_nip_key UNIQUE (nip);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_key UNIQUE (username);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- shifts — 11 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shifts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  unit text,
  color text DEFAULT '#8b5cf6'::text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid,
  is_system boolean NOT NULL DEFAULT false
);

ALTER TABLE public.shifts ADD CONSTRAINT shifts_pkey PRIMARY KEY (id);
ALTER TABLE public.shifts ADD CONSTRAINT shifts_org_code_key UNIQUE (organization_id, code);

ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- shift_schedules — 10 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shift_schedules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  shift_code text NOT NULL,
  day_of_week integer NOT NULL,
  start_time time,
  end_time time,
  latest_check_in time NOT NULL,
  crosses_midnight boolean NOT NULL DEFAULT false,
  is_working_day boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.shift_schedules ADD CONSTRAINT shift_schedules_day_of_week_check CHECK (((day_of_week >= 0) AND (day_of_week <= 6)));
ALTER TABLE public.shift_schedules ADD CONSTRAINT shift_schedules_pkey PRIMARY KEY (id);
ALTER TABLE public.shift_schedules ADD CONSTRAINT shift_schedules_org_code_day_key UNIQUE (organization_id, shift_code, day_of_week);

ALTER TABLE public.shift_schedules ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- employee_schedules — 9 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_schedules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  date date NOT NULL,
  shift_code text NOT NULL,
  is_manual_override boolean NOT NULL DEFAULT false,
  override_reason text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.employee_schedules ADD CONSTRAINT employee_schedules_pkey PRIMARY KEY (id);
ALTER TABLE public.employee_schedules ADD CONSTRAINT employee_schedules_user_id_date_key UNIQUE (user_id, date);

ALTER TABLE public.employee_schedules ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- announcements — 12 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  title varchar(200) NOT NULL,
  content text NOT NULL,
  priority varchar(20) DEFAULT 'normal'::character varying,
  published_by uuid,
  published_at timestamptz DEFAULT now(),
  expires_at timestamptz,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  organization_id uuid,
  push_sent_at timestamptz
);

ALTER TABLE public.announcements ADD CONSTRAINT announcements_pkey PRIMARY KEY (id);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- system_settings — 8 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  setting_key text NOT NULL,
  value text NOT NULL,
  description text,
  category text DEFAULT 'general'::text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_pkey PRIMARY KEY (id);
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_org_key_key UNIQUE (organization_id, setting_key);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- roles — 3 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.roles ADD CONSTRAINT roles_pkey PRIMARY KEY (id);
ALTER TABLE public.roles ADD CONSTRAINT roles_name_key UNIQUE (name);

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- positions — 4 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.positions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.positions ADD CONSTRAINT positions_pkey PRIMARY KEY (id);
ALTER TABLE public.positions ADD CONSTRAINT positions_name_key UNIQUE (name);

ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- employment_statuses — 4 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employment_statuses (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.employment_statuses ADD CONSTRAINT employment_statuses_pkey PRIMARY KEY (id);
ALTER TABLE public.employment_statuses ADD CONSTRAINT employment_statuses_name_key UNIQUE (name);

ALTER TABLE public.employment_statuses ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- audit_logs — 11 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid,
  user_email text,
  action text NOT NULL,
  entity_type text,
  entity_id uuid,
  description text,
  metadata jsonb,
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- notifications — 9 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL,
  title varchar(200) NOT NULL,
  message text NOT NULL,
  type varchar(50) DEFAULT 'info'::character varying,
  is_read boolean DEFAULT false,
  read_at timestamptz,
  link_url text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.notifications ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

-- PERHATIAN: live notifications RLS-nya MATI (relrowsecurity=false).
-- Policy UPDATE di bawah tidak berlaku tanpa RLS. Baseline ini
-- TIDAK mengaktifkan RLS di notifications — diputuskan dipertahankan
-- sama dengan live (2026-12-08); pengaktifan + policy SELECT adalah
-- tindak lanjut keamanan terpisah, bukan bagian migrasi ini.
-- ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY; -- JANGAN

-- --------------------------------------------------------------------------
-- schedules — 8 kolom (live, terverifikasi 2026-12-08)
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  shift_code text NOT NULL,
  work_date date NOT NULL,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid
);

ALTER TABLE public.schedules ADD CONSTRAINT schedules_pkey PRIMARY KEY (id);
ALTER TABLE public.schedules ADD CONSTRAINT schedules_user_id_work_date_key UNIQUE (user_id, work_date);

ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------------
-- FOREIGN KEYS — semua ADD CONSTRAINT FK dikumpulkan di sini, SETELAH
-- semua CREATE TABLE. Alasan: FK attendance -> profiles (dan FK lain ke
-- tabel yang dibuat belakangan) gagal kalau dijalankan tepat setelah
-- CREATE TABLE tabelnya sendiri, karena tabel rujukan belum ada.
-- --------------------------------------------------------------------------
ALTER TABLE public.attendance ADD CONSTRAINT attendance_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.attendance ADD CONSTRAINT attendance_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_active_org_override_fkey FOREIGN KEY (active_org_override) REFERENCES organizations(id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.shifts ADD CONSTRAINT shifts_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.shift_schedules ADD CONSTRAINT shift_schedules_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.shift_schedules ADD CONSTRAINT shift_schedules_shift_code_fkey FOREIGN KEY (organization_id, shift_code) REFERENCES shifts(organization_id, code) ON DELETE CASCADE;
ALTER TABLE public.employee_schedules ADD CONSTRAINT employee_schedules_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.employee_schedules ADD CONSTRAINT employee_schedules_shift_code_fkey FOREIGN KEY (organization_id, shift_code) REFERENCES shifts(organization_id, code);
ALTER TABLE public.employee_schedules ADD CONSTRAINT employee_schedules_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.announcements ADD CONSTRAINT announcements_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.announcements ADD CONSTRAINT announcements_published_by_fkey FOREIGN KEY (published_by) REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE public.positions ADD CONSTRAINT positions_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.employment_statuses ADD CONSTRAINT employment_statuses_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_org_fk FOREIGN KEY (organization_id) REFERENCES organizations(id);
ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.schedules ADD CONSTRAINT schedules_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public.schedules ADD CONSTRAINT schedules_shift_code_fkey FOREIGN KEY (organization_id, shift_code) REFERENCES shifts(organization_id, code);
ALTER TABLE public.schedules ADD CONSTRAINT schedules_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- --------------------------------------------------------------------------
-- INDEXES — definisi persis dari live pg_indexes (2026-12-08).
-- HANYA index non-constraint di sini: 25 index yang namanya sama dengan
-- constraint PRIMARY KEY / UNIQUE TIDAK dibuat ulang, karena constraint
-- itu sendiri sudah membuat index-nya (membuatnya lagi akan gagal
-- "relation already exists"). Total index di live untuk 13 tabel ini
-- tetap 52 (25 dari constraint + 27 di bawah).
-- Catatan: attendance punya DUA index (user_id, date): UNIQUE key
-- attendance_user_id_date_key DAN index biasa idx_attendance_user_date —
-- duplikat ini dipertahankan apa adanya supaya rebuild sama dengan live;
-- penghapusan salah satunya adalah keputusan optimasi terpisah.
-- --------------------------------------------------------------------------
CREATE INDEX idx_attendance_date ON public.attendance USING btree (date);
CREATE INDEX idx_attendance_mock_flag ON public.attendance USING btree (mock_flag) WHERE (mock_flag = true);
CREATE INDEX idx_attendance_offline ON public.attendance USING btree (synced_at DESC) WHERE offline_recorded;
CREATE INDEX idx_attendance_org ON public.attendance USING btree (organization_id);
CREATE INDEX idx_attendance_user_date ON public.attendance USING btree (user_id, date);
CREATE INDEX idx_profiles_created_by ON public.profiles USING btree (created_by);
CREATE INDEX idx_profiles_org ON public.profiles USING btree (organization_id);
CREATE INDEX idx_profiles_org_username ON public.profiles USING btree (organization_id, username);
CREATE INDEX idx_profiles_role ON public.profiles USING btree (role);
CREATE INDEX idx_profiles_username ON public.profiles USING btree (username);
CREATE INDEX idx_shifts_org ON public.shifts USING btree (organization_id);
CREATE INDEX idx_shift_schedules_org ON public.shift_schedules USING btree (organization_id);
CREATE INDEX idx_shift_schedules_shift_day ON public.shift_schedules USING btree (shift_code, day_of_week);
CREATE INDEX idx_employee_schedules_org ON public.employee_schedules USING btree (organization_id);
CREATE INDEX idx_announcements_org ON public.announcements USING btree (organization_id);
CREATE INDEX idx_system_settings_category ON public.system_settings USING btree (category);
CREATE INDEX idx_system_settings_key ON public.system_settings USING btree (setting_key);
CREATE INDEX idx_system_settings_org ON public.system_settings USING btree (organization_id);
CREATE INDEX idx_positions_org ON public.positions USING btree (organization_id);
CREATE INDEX idx_employment_statuses_org ON public.employment_statuses USING btree (organization_id);
CREATE INDEX idx_audit_logs_action ON public.audit_logs USING btree (action);
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs USING btree (created_at DESC);
CREATE INDEX idx_audit_logs_org ON public.audit_logs USING btree (organization_id);
CREATE INDEX idx_audit_logs_user_id ON public.audit_logs USING btree (user_id);
CREATE INDEX idx_notifications_user_read ON public.notifications USING btree (user_id, is_read);
CREATE INDEX idx_schedules_date_shift ON public.schedules USING btree (work_date, shift_code);
CREATE INDEX idx_schedules_user_date ON public.schedules USING btree (user_id, work_date);

-- --------------------------------------------------------------------------
-- FUNGSI yang ada di live tapi TIDAK ADA di migrasi repo mana pun
-- (definisi persis dari live pg_get_functiondef, 2026-12-08).
-- Termasuk update_updated_at_column() — dipakai 3 trigger di bawah,
-- juga tidak didefinisikan di migrasi mana pun.
-- Catatan: create_pegawai_with_auth punya default password
-- 'Puskesmas@123' — direproduksi apa adanya; tinjau dari sisi keamanan
-- sebelum baseline resmi (temuan audit, bukan untuk diubah diam-diam).
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_pegawai_with_auth(p_username text, p_full_name text, p_email text, p_role text, p_employee_status text, p_department text, p_position text, p_password text DEFAULT 'Puskesmas@123'::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_user_id UUID;
    v_user_data JSON;
BEGIN
    -- Buat user di auth.users
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at,
        confirmation_token,
        email_change,
        email_change_token_new,
        recovery_token
    )
    VALUES (
        '00000000-0000-0000-0000-000000000000',
        gen_random_uuid(),
        'authenticated',
        'authenticated',
        p_email,
        crypt(p_password, gen_salt('bf')),
        NOW(),
        '{"provider":"email","providers":["email"]}',
        json_build_object('username', p_username, 'full_name', p_full_name),
        NOW(),
        NOW(),
        '',
        '',
        '',
        ''
    )
    RETURNING id INTO v_user_id;

    -- Buat profile
    INSERT INTO profiles (
        id,
        username,
        full_name,
        email,
        role,
        employee_status,
        department,
        position,
        created_at,
        updated_at
    )
    VALUES (
        v_user_id,
        p_username,
        p_full_name,
        p_email,
        p_role,
        p_employee_status,
        p_department,
        p_position,
        NOW(),
        NOW()
    );

    -- Return data
    RETURN json_build_object(
        'id', v_user_id,
        'username', p_username,
        'email', p_email,
        'message', 'Pegawai berhasil dibuat'
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_shift_schedule(p_shift_code text, p_day_of_week integer)
 RETURNS TABLE(shift_code text, start_time text, end_time text, latest_check_in text, crosses_midnight boolean, is_working_day boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'extensions', 'public', 'auth'
AS $function$   SELECT 
    shift_code,
    start_time::TEXT,
    end_time::TEXT,
    latest_check_in::TEXT,
    crosses_midnight,
    is_working_day
  FROM public.shift_schedules
  WHERE shift_code = p_shift_code
    AND day_of_week = p_day_of_week;
 $function$;

CREATE OR REPLACE FUNCTION public.get_system_setting(p_setting_key text)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'extensions', 'public', 'auth'
AS $function$   SELECT value FROM public.system_settings WHERE setting_key = p_setting_key LIMIT 1;
 $function$;

CREATE OR REPLACE FUNCTION public.get_user_shift_today(p_user_id uuid)
 RETURNS TABLE(shift_code text, shift_name text, unit text, start_time text, end_time text, latest_check_in text, crosses_midnight boolean, is_working_day boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'extensions', 'public', 'auth'
AS $function$ DECLARE
  v_today_dow INTEGER := EXTRACT(DOW FROM CURRENT_DATE)::INTEGER;
  v_user_shift_code TEXT;
BEGIN
  -- Ambil shift user dari tabel schedules hari ini
  SELECT shift_code INTO v_user_shift_code
  FROM public.schedules
  WHERE user_id = p_user_id
    AND work_date = CURRENT_DATE
  LIMIT 1;
  
  -- Kalau user tidak punya jadwal khusus hari ini, return kosong
  IF v_user_shift_code IS NULL THEN
    RETURN;
  END IF;
  
  -- Return jadwal lengkap
  RETURN QUERY
  SELECT 
    s.shift_code,
    sh.name AS shift_name,
    sh.unit,
    s.start_time::TEXT,
    s.end_time::TEXT,
    s.latest_check_in::TEXT,
    s.crosses_midnight,
    s.is_working_day
  FROM public.shift_schedules s
  JOIN public.shifts sh ON sh.code = s.shift_code
  WHERE s.shift_code = v_user_shift_code
    AND s.day_of_week = v_today_dow;
END;
 $function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  -- Insert profile dengan data dari user_metadata
  INSERT INTO public.profiles (
    id,
    username,
    full_name,
    email,
    role,
    employee_status,
    department,
    position,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', CONCAT('USER', substr(NEW.id::text, 1, 6))),
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'New User'),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'role', 'pegawai'),
    COALESCE(NEW.raw_user_meta_data->>'employee_status', 'asn'),
    COALESCE(NEW.raw_user_meta_data->>'department', NULL),
    COALESCE(NEW.raw_user_meta_data->>'position', NULL),
    NOW(),
    NOW()
  );
  
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Log error tapi jangan gagalakan user creation
    RAISE LOG 'Error in handle_new_user: %', SQLERRM;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_attendance(p_selfie_in_url text, p_location_in jsonb, p_device_visitor_id text, p_device_name text)
 RETURNS attendance
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET row_security TO 'off'
AS $function$ DECLARE
  v_user_id uuid := auth.uid();
  v_today date := CURRENT_DATE;
  v_now timestamptz := NOW();
  v_standard_time timestamptz := (CURRENT_DATE + INTERVAL '8 hours')::timestamptz;
  v_is_late boolean;
  v_late_minutes int;
  v_status text;
  v_record attendance;
BEGIN
  -- Validasi user login
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'User tidak terautentikasi';
  END IF;

  -- Hitung keterlambatan berdasarkan SERVER TIME
  v_is_late := v_now > v_standard_time;
  v_late_minutes := CASE 
    WHEN v_is_late THEN 
      GREATEST(0, (EXTRACT(EPOCH FROM (v_now - v_standard_time)) / 60))::int
    ELSE 0 
  END;
  v_status := CASE WHEN v_is_late THEN 'terlambat' ELSE 'hadir' END;
  
  -- INSERT dengan server timestamp (TIDAK BISA DI-CHEAT)
  INSERT INTO attendance (
    user_id, date, clock_in_time, clock_out_time,
    location_in, location_out,
    selfie_in_url, selfie_out_url,
    attendance_status, shift_code,
    is_late, late_minutes,
    device_visitor_id, device_name
  ) VALUES (
    v_user_id, v_today, v_now, NULL,
    p_location_in, NULL,
    p_selfie_in_url, NULL,
    v_status, 'PG',
    v_is_late, v_late_minutes,
    p_device_visitor_id, p_device_name
  )
  ON CONFLICT (user_id, date) DO UPDATE
    SET clock_in_time = v_now,
        location_in = p_location_in,
        selfie_in_url = p_selfie_in_url,
        attendance_status = v_status,
        is_late = v_is_late,
        late_minutes = v_late_minutes,
        device_visitor_id = p_device_visitor_id,
        device_name = p_device_name,
        updated_at = NOW()
  RETURNING * INTO v_record;
  
  RETURN v_record;
END;
 $function$;

-- --------------------------------------------------------------------------
-- TRIGGER yang BISA aktif di baseline (hanya bergantung pada
-- update_updated_at_column() yang didefinisikan di atas).
-- --------------------------------------------------------------------------
CREATE TRIGGER update_attendance_updated_at BEFORE UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_announcements_updated_at BEFORE UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- --------------------------------------------------------------------------
-- TRIGGER yang TIDAK BISA aktif di baseline (referensi berkomentar):
--   * trg_attendance_set_org, trg_audit_logs_set_org,
--     trg_employee_schedules_set_org → memakai set_org_from_user(),
--     yang baru didefinisikan di migrasi 20260913000001 (setelah baseline).
--     Buat di migrasi lanjutan setelah 20260913000001.
--   * Semua trigger lain di 13 tabel ini SUDAH dibuat oleh migrasi repo
--     yang sudah ada (mis. trg_guard_attendance_self_write di
--     20260915000000, trg_shift_schedule_time_guard di 20260926000006).
--     JANGAN dibuat ulang di sini.
-- --------------------------------------------------------------------------
-- CREATE TRIGGER trg_attendance_set_org BEFORE INSERT ON public.attendance
--   FOR EACH ROW EXECUTE FUNCTION set_org_from_user(); -- lihat 20261208010000
-- CREATE TRIGGER trg_audit_logs_set_org BEFORE INSERT ON public.audit_logs
--   FOR EACH ROW EXECUTE FUNCTION set_org_from_user(); -- lihat 20261208010000
-- CREATE TRIGGER trg_employee_schedules_set_org BEFORE INSERT ON public.employee_schedules
--   FOR EACH ROW EXECUTE FUNCTION set_org_from_user(); -- lihat 20261208010000

-- (Policy live roles/notifications/schedules sudah diwujudkan di
-- migrasi lanjutan 20261208010000 — tidak diduplikasi di sini.)

-- Akhir baseline 20261208000000.
-- Lanjutan: 20261208010000 (policy roles/notifications/schedules,
-- 3 trigger set_org, trigger auth.users -> handle_new_user()).

NOTIFY pgrst, 'reload schema';