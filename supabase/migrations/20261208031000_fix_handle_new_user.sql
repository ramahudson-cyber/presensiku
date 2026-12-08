-- ============================================================================
-- MIGRATION: perbaiki handle_new_user() — cast role ke enum + error terlihat
-- ============================================================================
-- BUG LATEN (temuan uji rebuild C1, §10.3):
--   COALESCE(NEW.raw_user_meta_data->>'role', 'pegawai') bertipe text;
--   dimasukkan ke profiles.role (enum user_role) sehingga INSERT selalu
--   gagal: column "role" is of type user_role but expression is of type
--   text. Akibatnya TIDAK ADA profiles yang terbuat dari signup, dan
--   error ditelan handler EXCEPTION (RAISE LOG saja) sehingga tidak
--   terlihat di mana pun.
--
-- PERBAIKAN:
--   * Role dari metadata divalidasi dulu terhadap enum user_role (pola
--     yang sama dengan create_employee_with_auth: unnest(enum_range(...))).
--     Nilai metadata yang tidak dikenal / kosong jatuh ke default
--     'pegawai' — signup tetap jalan, tidak pernah gagal karena role.
--   * Handler EXCEPTION tetap mengembalikan NEW (signup tidak digagalkan)
--     tapi memakai RAISE WARNING berisi user id + detail error, supaya
--     kegagalan tercatat di Postgres logs (Supabase Dashboard > Logs)
--     dan tidak hilang diam-diam.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_role public.user_role := 'pegawai'::public.user_role;
  v_role_text text := NULLIF(LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'role', ''))), '');
BEGIN
  -- Validasi role metadata terhadap enum user_role; nilai tak dikenal
  -- jatuh ke default 'pegawai' (pola sama seperti create_employee_with_auth).
  IF v_role_text IS NOT NULL AND EXISTS (
    SELECT 1 FROM unnest(enum_range(NULL::public.user_role)) e WHERE e::text = v_role_text
  ) THEN
    v_role := v_role_text::public.user_role;
  END IF;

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
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'employee_status', 'asn'),
    COALESCE(NEW.raw_user_meta_data->>'department', NULL),
    COALESCE(NEW.raw_user_meta_data->>'position', NULL),
    NOW(),
    NOW()
  );

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Jangan gagalkan signup, tapi jangan telan error diam-diam:
    -- WARNING tercatat di Postgres logs beserta user id + pesannya.
    RAISE WARNING 'handle_new_user: gagal membuat profiles untuk user %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$function$;

-- Akhir migrasi 20261208031000.
