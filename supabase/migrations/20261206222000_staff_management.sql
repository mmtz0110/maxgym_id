CREATE FUNCTION public.save_staff_account(
  p_profile_id uuid,
  p_full_name text,
  p_email text,
  p_role public.app_role,
  p_status text,
  p_employee_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_old_role public.app_role;
  v_old_status text;
  v_full_name text := nullif(btrim(p_full_name), '');
  v_email text := lower(btrim(p_email));
  v_account_status text;
BEGIN
  IF p_profile_id IS NULL OR v_full_name IS NULL
    OR p_role IS NULL OR p_role NOT IN ('kasir', 'super_admin')
    OR p_status IS NULL OR p_status NOT IN ('Aktif', 'Nonaktif')
    OR v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Data akun petugas tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_profile_id) THEN
    RAISE EXCEPTION 'Akun Auth petugas tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  SELECT role, account_status INTO v_old_role, v_old_status
  FROM public.user_profiles
  WHERE id = p_profile_id
  FOR UPDATE;

  IF FOUND AND v_old_role = 'member' THEN
    RAISE EXCEPTION 'Akun member tidak dapat diubah menjadi akun petugas.' USING ERRCODE = '42501';
  END IF;

  v_account_status := CASE WHEN p_status = 'Aktif' THEN 'aktif' ELSE 'nonaktif' END;
  IF FOUND
    AND v_old_role = 'super_admin'
    AND v_old_status = 'aktif'
    AND (p_role <> 'super_admin' OR v_account_status <> 'aktif')
    AND (
      SELECT count(*) FROM public.user_profiles
      WHERE role = 'super_admin' AND account_status = 'aktif'
    ) <= 1 THEN
    RAISE EXCEPTION 'Tidak dapat menonaktifkan Super Admin aktif yang terakhir.' USING ERRCODE = '22023';
  END IF;

  IF FOUND THEN
    UPDATE public.user_profiles
    SET full_name = v_full_name,
        email = v_email,
        role = p_role,
        account_status = v_account_status,
        updated_at = now()
    WHERE id = p_profile_id;
  ELSE
    INSERT INTO public.user_profiles (
      id, full_name, email, role, account_status
    ) VALUES (
      p_profile_id, v_full_name, v_email, p_role, v_account_status
    );
  END IF;

  INSERT INTO public.staff_accounts (
    profile_id, employee_id, full_name, email, staff_type, status
  ) VALUES (
    p_profile_id, p_employee_id, v_full_name, v_email, p_role::text, p_status
  )
  ON CONFLICT (profile_id) DO UPDATE
  SET employee_id = EXCLUDED.employee_id,
      full_name = EXCLUDED.full_name,
      email = EXCLUDED.email,
      staff_type = EXCLUDED.staff_type,
      status = EXCLUDED.status,
      updated_at = now();

  RETURN p_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_staff_account(uuid, text, text, public.app_role, text, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_staff_account(uuid, text, text, public.app_role, text, uuid)
TO service_role;
