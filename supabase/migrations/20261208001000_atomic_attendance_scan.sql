CREATE FUNCTION public.scan_attendance(
  p_category text,
  p_record_id uuid,
  p_attendance_type text DEFAULT 'gym'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_now timestamp without time zone;
  v_date date;
  v_time time;
  v_identity_id uuid;
  v_attendance_id uuid;
  v_check_in time;
  v_check_out time;
  v_status text;
  v_action text;
  v_attendance_found boolean;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_record_id IS NULL OR p_category IS NULL OR p_category NOT IN ('pegawai', 'member', 'penjaga') THEN
    RAISE EXCEPTION 'Kategori atau identitas absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_attendance_type IS NULL OR p_attendance_type NOT IN ('gym', 'pt') THEN
    RAISE EXCEPTION 'Jenis absensi member tidak dikenal.' USING ERRCODE = '22023';
  END IF;

  IF p_category = 'pegawai' THEN
    SELECT employee.id INTO v_identity_id
    FROM public.employees AS employee
    WHERE employee.id = p_record_id AND employee.status = 'Aktif'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pegawai aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
  ELSIF p_category = 'member' THEN
    SELECT member.id INTO v_identity_id
    FROM public.members AS member
    WHERE member.id = p_record_id AND member.status = 'aktif'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Member aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    SELECT staff.id INTO v_identity_id
    FROM public.staff_accounts AS staff
    WHERE staff.id = p_record_id
      AND staff.staff_type = 'penjaga'
      AND staff.status = 'Aktif'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Petugas jaga aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  v_now := clock_timestamp() AT TIME ZONE 'Asia/Jakarta';
  v_date := v_now::date;
  v_time := v_now::time;

  IF p_category = 'pegawai' THEN
    SELECT attendance.id, attendance.check_in, attendance.check_out, attendance.status
    INTO v_attendance_id, v_check_in, v_check_out, v_status
    FROM public.employee_attendance AS attendance
    WHERE attendance.employee_id = p_record_id AND attendance.attendance_date = v_date
    FOR UPDATE;
    v_attendance_found := FOUND;
  ELSIF p_category = 'member' THEN
    SELECT attendance.id, attendance.check_in, attendance.check_out, attendance.status
    INTO v_attendance_id, v_check_in, v_check_out, v_status
    FROM public.member_attendance AS attendance
    WHERE attendance.member_id = p_record_id
      AND attendance.attendance_date = v_date
      AND attendance.attendance_type = p_attendance_type
    FOR UPDATE;
    v_attendance_found := FOUND;
  ELSE
    SELECT attendance.id, attendance.check_in, attendance.check_out, attendance.status
    INTO v_attendance_id, v_check_in, v_check_out, v_status
    FROM public.guard_attendance AS attendance
    WHERE attendance.staff_account_id = p_record_id AND attendance.attendance_date = v_date
    FOR UPDATE;
    v_attendance_found := FOUND;
  END IF;

  IF NOT v_attendance_found THEN
    IF p_category = 'pegawai' THEN
      INSERT INTO public.employee_attendance (
        employee_id, attendance_date, check_in, status, recorded_by, record_source
      ) VALUES (p_record_id, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    ELSIF p_category = 'member' THEN
      INSERT INTO public.member_attendance (
        member_id, attendance_type, attendance_date, check_in, status, recorded_by, record_source
      ) VALUES (p_record_id, p_attendance_type, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    ELSE
      INSERT INTO public.guard_attendance (
        staff_account_id, attendance_date, check_in, status, recorded_by, record_source
      ) VALUES (p_record_id, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    END IF;
    v_action := 'check_in';
  ELSIF v_check_out IS NULL AND v_status = 'Hadir' THEN
    IF p_category = 'pegawai' THEN
      UPDATE public.employee_attendance
      SET check_out = v_time
      WHERE id = v_attendance_id
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    ELSIF p_category = 'member' THEN
      UPDATE public.member_attendance
      SET check_out = v_time, status = 'Selesai'
      WHERE id = v_attendance_id
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    ELSE
      UPDATE public.guard_attendance
      SET check_out = v_time
      WHERE id = v_attendance_id
      RETURNING id, check_in, check_out, status
      INTO v_attendance_id, v_check_in, v_check_out, v_status;
    END IF;
    v_action := 'check_out';
  ELSE
    v_action := 'no_op';
  END IF;

  RETURN jsonb_build_object(
    'id', v_attendance_id,
    'record_id', p_record_id,
    'action', v_action,
    'category', p_category,
    'attendance_type', CASE WHEN p_category = 'member' THEN p_attendance_type ELSE NULL END,
    'attendance_date', v_date,
    'check_in', v_check_in,
    'check_out', v_check_out,
    'status', v_status,
    'timestamp', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.scan_attendance(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.scan_attendance(text, uuid, text) TO authenticated;
