ALTER TABLE public.employee_attendance
  ADD COLUMN record_source text NOT NULL DEFAULT 'manual'
  CHECK (record_source IN ('manual', 'scan'));

ALTER TABLE public.member_attendance
  ADD COLUMN record_source text NOT NULL DEFAULT 'manual'
  CHECK (record_source IN ('manual', 'scan'));

ALTER TABLE public.guard_attendance
  ADD COLUMN record_source text NOT NULL DEFAULT 'manual'
  CHECK (record_source IN ('manual', 'scan'));

REVOKE INSERT, UPDATE, DELETE ON
  public.employee_attendance, public.member_attendance, public.guard_attendance
FROM authenticated;

CREATE FUNCTION public.create_service_transaction(
  p_kind text,
  p_duration_months integer,
  p_pt_package text,
  p_payment_method text,
  p_receipt_name text,
  p_member_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_app_role();
  v_member_id uuid;
  v_member public.user_profiles%ROWTYPE;
  v_membership public.gym_memberships%ROWTYPE;
  v_has_membership boolean := false;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_service_amount bigint;
  v_registration_fee bigint := 0;
  v_extension_fee bigint := 0;
  v_re_registration_fee bigint := 0;
  v_discount bigint := 0;
  v_bonus_months integer := 0;
  v_total bigint;
  v_id uuid := gen_random_uuid();
  v_code text;
BEGIN
  IF v_actor IS NULL OR v_role IS NULL OR v_role NOT IN ('member', 'kasir', 'super_admin') THEN
    RAISE EXCEPTION 'Sesi tidak memiliki akses untuk membuat transaksi.' USING ERRCODE = '42501';
  END IF;

  IF v_role = 'member' THEN
    IF p_member_id IS NOT NULL AND p_member_id <> v_actor THEN
      RAISE EXCEPTION 'Member hanya dapat membuat transaksi untuk akunnya sendiri.' USING ERRCODE = '42501';
    END IF;
    v_member_id := v_actor;
  ELSE
    v_member_id := p_member_id;
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'Member transaksi harus dipilih.' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_member
  FROM public.user_profiles
  WHERE id = v_member_id
    AND role = 'member'
    AND account_status = 'aktif'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun member tidak aktif atau tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'transfer', 'kartu') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_duration_months IS NULL OR p_duration_months < 1 THEN
    RAISE EXCEPTION 'Durasi harus minimal satu bulan.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_membership
  FROM public.gym_memberships
  WHERE member_id = v_member_id
  FOR UPDATE;
  v_has_membership := FOUND;

  CASE p_kind
    WHEN 'gym_baru' THEN
      IF v_has_membership THEN
        RAISE EXCEPTION 'Member sudah memiliki riwayat Gym. Gunakan perpanjangan.' USING ERRCODE = '22023';
      END IF;
      v_service_amount := p_duration_months * 200000;
      v_registration_fee := CASE WHEN p_duration_months = 3 THEN 0 ELSE 50000 END;
      IF p_pt_package IS NOT NULL THEN
        RAISE EXCEPTION 'Paket PT tidak berlaku untuk transaksi Gym.' USING ERRCODE = '22023';
      END IF;
    WHEN 'gym_extend' THEN
      IF NOT v_has_membership THEN
        RAISE EXCEPTION 'Data keanggotaan Gym tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
      IF p_pt_package IS NOT NULL THEN
        RAISE EXCEPTION 'Paket PT tidak berlaku untuk transaksi Gym.' USING ERRCODE = '22023';
      END IF;
      IF v_today > (v_membership.expiration_date + interval '3 months')::date THEN
        v_re_registration_fee := 250000;
        v_service_amount := (p_duration_months - 1) * 200000;
      ELSE
        v_service_amount := p_duration_months * 200000;
        IF v_today > (v_membership.expiration_date + interval '1 month')::date THEN
          v_extension_fee := 25000;
        END IF;
      END IF;
    WHEN 'pt' THEN
      IF NOT v_has_membership OR v_membership.status <> 'aktif' OR v_membership.expiration_date < v_today THEN
        RAISE EXCEPTION 'Layanan PT hanya tersedia untuk member dengan Gym aktif.' USING ERRCODE = '22023';
      END IF;
      IF p_pt_package = 'bulanan' THEN
        v_service_amount := p_duration_months * 800000;
      ELSIF p_pt_package = 'paket_3' AND p_duration_months = 3 THEN
        v_service_amount := 2400000;
        v_bonus_months := 1;
      ELSIF p_pt_package = 'paket_4' AND p_duration_months = 4 THEN
        v_service_amount := 3200000;
        v_discount := 200000;
        v_bonus_months := 1;
      ELSE
        RAISE EXCEPTION 'Paket atau durasi PT tidak valid.' USING ERRCODE = '22023';
      END IF;
    ELSE
      RAISE EXCEPTION 'Jenis transaksi tidak dikenal.' USING ERRCODE = '22023';
  END CASE;

  v_total := v_service_amount + v_registration_fee + v_extension_fee + v_re_registration_fee - v_discount;
  v_code := format(
    'TRX-%s-%s',
    to_char(v_today, 'YYYYMMDD'),
    upper(substr(replace(v_id::text, '-', ''), 1, 8))
  );

  INSERT INTO public.service_transactions (
    id, code, member_id, created_by, gym_membership_id, kind, pt_package, duration_months,
    service_amount, registration_fee, extension_fee, re_registration_fee, discount,
    gym_bonus_months, total_amount, payment_method, receipt_name
  ) VALUES (
    v_id, v_code, v_member_id, v_actor, CASE WHEN v_has_membership THEN v_membership.id END,
    p_kind, p_pt_package, p_duration_months, v_service_amount, v_registration_fee, v_extension_fee,
    v_re_registration_fee, v_discount, v_bonus_months, v_total, p_payment_method,
    coalesce(p_receipt_name, '')
  );

  RETURN v_id;
END;
$$;

CREATE FUNCTION public.approve_service_transaction(p_transaction_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_transaction public.service_transactions%ROWTYPE;
  v_membership public.gym_memberships%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_start date;
  v_expiration date;
  v_membership_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_transaction
  FROM public.service_transactions
  WHERE id = p_transaction_id
  FOR UPDATE;
  IF NOT FOUND OR v_transaction.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Transaksi tidak tersedia untuk divalidasi.' USING ERRCODE = 'P0002';
  END IF;

  IF v_transaction.kind = 'gym_baru' THEN
    v_start := v_today;
    v_expiration := (v_start + make_interval(months => v_transaction.duration_months))::date;
    INSERT INTO public.gym_memberships (
      member_id, start_date, expiration_date, duration_months, bonus_months, membership_kind, status
    ) VALUES (
      v_transaction.member_id, v_start, v_expiration, v_transaction.duration_months,
      0, 'baru', 'aktif'
    )
    RETURNING id INTO v_membership_id;
  ELSIF v_transaction.kind = 'gym_extend' THEN
    SELECT * INTO v_membership
    FROM public.gym_memberships
    WHERE member_id = v_transaction.member_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Data keanggotaan Gym tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    IF v_transaction.re_registration_fee > 0 OR v_membership.expiration_date <= v_today THEN
      v_start := v_today;
    ELSE
      v_start := v_membership.expiration_date;
    END IF;
    v_expiration := (v_start + make_interval(months => v_transaction.duration_months))::date;
    UPDATE public.gym_memberships
    SET start_date = v_start,
        expiration_date = v_expiration,
        duration_months = CASE
          WHEN v_transaction.re_registration_fee > 0 THEN v_transaction.duration_months
          ELSE duration_months + v_transaction.duration_months
        END,
        membership_kind = CASE
          WHEN v_transaction.re_registration_fee > 0 THEN 'daftar_ulang'
          ELSE 'extend'
        END,
        status = 'aktif',
        updated_at = now()
    WHERE id = v_membership.id
    RETURNING id INTO v_membership_id;
  ELSE
    SELECT * INTO v_membership
    FROM public.gym_memberships
    WHERE member_id = v_transaction.member_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Data keanggotaan Gym tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.pt_memberships (
      member_id, service_transaction_id, package_type, duration_months, start_date, end_date,
      regular_price, discount, gym_bonus_months, status
    ) VALUES (
      v_transaction.member_id, v_transaction.id, v_transaction.pt_package,
      v_transaction.duration_months, v_today,
      (v_today + make_interval(months => v_transaction.duration_months))::date,
      v_transaction.service_amount, v_transaction.discount, v_transaction.gym_bonus_months, 'aktif'
    );
    IF v_transaction.gym_bonus_months > 0 THEN
      v_expiration := greatest(v_membership.expiration_date, v_today)
        + make_interval(months => v_transaction.gym_bonus_months);
      UPDATE public.gym_memberships
      SET expiration_date = v_expiration::date,
          bonus_months = bonus_months + v_transaction.gym_bonus_months,
          status = 'aktif',
          updated_at = now()
      WHERE id = v_membership.id
      RETURNING id INTO v_membership_id;
    ELSE
      v_membership_id := v_membership.id;
    END IF;
  END IF;

  UPDATE public.service_transactions
  SET status = 'disetujui',
      reviewed_by = v_actor,
      reviewed_at = now(),
      gym_membership_id = v_membership_id
  WHERE id = v_transaction.id;

  RETURN v_transaction.id;
END;
$$;

CREATE FUNCTION public.reject_service_transaction(p_transaction_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.service_transactions
  SET status = 'ditolak',
      reviewed_by = v_actor,
      reviewed_at = now()
  WHERE id = p_transaction_id
    AND status = 'menunggu';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak tersedia untuk divalidasi.' USING ERRCODE = 'P0002';
  END IF;
  RETURN p_transaction_id;
END;
$$;

CREATE FUNCTION public.process_cashier_service_transaction(
  p_member_id uuid,
  p_duration_months integer,
  p_payment_method text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_transaction_id uuid;
BEGIN
  IF NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  v_transaction_id := public.create_service_transaction(
    'gym_extend', p_duration_months, NULL, p_payment_method, '', p_member_id
  );
  PERFORM public.approve_service_transaction(v_transaction_id);
  RETURN v_transaction_id;
END;
$$;

CREATE FUNCTION public.record_attendance(
  p_category text,
  p_record_id uuid,
  p_action text,
  p_attendance_type text DEFAULT 'gym'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_now timestamp without time zone := now() AT TIME ZONE 'Asia/Jakarta';
  v_date date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_time time := (now() AT TIME ZONE 'Asia/Jakarta')::time;
  v_id uuid;
  v_check_in time;
  v_check_out time;
  v_status text;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('check_in', 'check_out') THEN
    RAISE EXCEPTION 'Jenis aksi absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_attendance_type IS NULL OR p_attendance_type NOT IN ('gym', 'pt') THEN
    RAISE EXCEPTION 'Jenis absensi member tidak dikenal.' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'check_in' THEN
    IF p_category = 'pegawai' THEN
      IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_record_id AND status = 'Aktif') THEN
        RAISE EXCEPTION 'Pegawai aktif tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
      INSERT INTO public.employee_attendance (employee_id, attendance_date, check_in, status, recorded_by, record_source)
      VALUES (p_record_id, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
    ELSIF p_category = 'member' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.user_profiles
        WHERE id = p_record_id AND role = 'member' AND account_status = 'aktif'
      ) THEN
        RAISE EXCEPTION 'Member aktif tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
      INSERT INTO public.member_attendance (
        member_id, attendance_type, attendance_date, check_in, status, recorded_by, record_source
      ) VALUES (p_record_id, p_attendance_type, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
    ELSIF p_category = 'penjaga' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.staff_accounts
        WHERE id = p_record_id AND staff_type = 'penjaga' AND status = 'Aktif'
      ) THEN
        RAISE EXCEPTION 'Petugas jaga aktif tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
      INSERT INTO public.guard_attendance (staff_account_id, attendance_date, check_in, status, recorded_by, record_source)
      VALUES (p_record_id, v_date, v_time, 'Hadir', v_actor, 'scan')
      RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
    ELSE
      RAISE EXCEPTION 'Kategori absensi tidak dikenal.' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object(
      'id', v_id, 'action', p_action, 'category', p_category,
      'attendance_date', v_date, 'check_in', v_check_in,
      'check_out', v_check_out, 'status', v_status, 'timestamp', v_now
    );
  END IF;

  IF p_category = 'pegawai' THEN
    UPDATE public.employee_attendance
    SET check_out = v_time
    WHERE employee_id = p_record_id AND attendance_date = v_date
      AND check_out IS NULL AND status = 'Hadir'
    RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
  ELSIF p_category = 'member' THEN
    UPDATE public.member_attendance
    SET check_out = v_time, status = 'Selesai'
    WHERE member_id = p_record_id AND attendance_date = v_date
      AND attendance_type = p_attendance_type
      AND check_out IS NULL AND status = 'Hadir'
    RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
  ELSIF p_category = 'penjaga' THEN
    UPDATE public.guard_attendance
    SET check_out = v_time
    WHERE staff_account_id = p_record_id AND attendance_date = v_date
      AND check_out IS NULL AND status = 'Hadir'
    RETURNING id, check_in, check_out, status INTO v_id, v_check_in, v_check_out, v_status;
  ELSE
    RAISE EXCEPTION 'Kategori absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Absen masuk hari ini tidak ditemukan atau sudah ditutup.' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object(
    'id', v_id, 'action', p_action, 'category', p_category,
    'attendance_date', v_date, 'check_in', v_check_in,
    'check_out', v_check_out, 'status', v_status, 'timestamp', v_now
  );
END;
$$;

CREATE FUNCTION public.record_manual_attendance(
  p_category text,
  p_record_id uuid,
  p_status text,
  p_attendance_type text DEFAULT 'gym'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_date date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_time time := (now() AT TIME ZONE 'Asia/Jakarta')::time;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('Hadir', 'Izin', 'Sakit', 'Alpa') THEN
    RAISE EXCEPTION 'Status absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_category = 'pegawai' THEN
    IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_record_id AND status = 'Aktif') THEN
      RAISE EXCEPTION 'Pegawai aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.employee_attendance (employee_id, attendance_date, check_in, status, recorded_by, record_source)
    VALUES (p_record_id, v_date, v_time, p_status, v_actor, 'manual')
    RETURNING id INTO v_id;
  ELSIF p_category = 'member' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_profiles
      WHERE id = p_record_id AND role = 'member' AND account_status = 'aktif'
    ) THEN
      RAISE EXCEPTION 'Member aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    IF p_attendance_type IS NULL OR p_attendance_type NOT IN ('gym', 'pt') THEN
      RAISE EXCEPTION 'Jenis absensi member tidak dikenal.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.member_attendance (
      member_id, attendance_type, attendance_date, check_in, status, recorded_by, record_source
    ) VALUES (p_record_id, p_attendance_type, v_date, v_time, p_status, v_actor, 'manual')
    RETURNING id INTO v_id;
  ELSIF p_category = 'penjaga' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.staff_accounts
      WHERE id = p_record_id AND staff_type = 'penjaga' AND status = 'Aktif'
    ) THEN
      RAISE EXCEPTION 'Petugas jaga aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.guard_attendance (staff_account_id, attendance_date, check_in, status, recorded_by, record_source)
    VALUES (p_record_id, v_date, v_time, p_status, v_actor, 'manual')
    RETURNING id INTO v_id;
  ELSE
    RAISE EXCEPTION 'Kategori absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.update_manual_attendance(
  p_attendance_id uuid,
  p_category text,
  p_status text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_table text;
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('Hadir', 'Izin', 'Sakit', 'Alpa', 'Selesai') THEN
    RAISE EXCEPTION 'Status absensi tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  CASE p_category
    WHEN 'pegawai' THEN v_table := 'employee_attendance';
    WHEN 'member' THEN v_table := 'member_attendance';
    WHEN 'penjaga' THEN v_table := 'guard_attendance';
    ELSE RAISE EXCEPTION 'Kategori absensi tidak dikenal.' USING ERRCODE = '22023';
  END CASE;
  IF p_status = 'Selesai' AND p_category <> 'member' THEN
    RAISE EXCEPTION 'Status Selesai hanya berlaku untuk absensi member.' USING ERRCODE = '22023';
  END IF;
  EXECUTE format(
    'UPDATE public.%I SET status = $1 WHERE id = $2 AND record_source = ''manual'' RETURNING id',
    v_table
  ) INTO p_attendance_id USING p_status, p_attendance_id;
  IF p_attendance_id IS NULL THEN
    RAISE EXCEPTION 'Absensi manual tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  RETURN p_attendance_id;
END;
$$;

CREATE FUNCTION public.delete_attendance_record(p_attendance_id uuid, p_category text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_table text;
  v_deleted uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  CASE p_category
    WHEN 'pegawai' THEN v_table := 'employee_attendance';
    WHEN 'member' THEN v_table := 'member_attendance';
    WHEN 'penjaga' THEN v_table := 'guard_attendance';
    ELSE RAISE EXCEPTION 'Kategori absensi tidak dikenal.' USING ERRCODE = '22023';
  END CASE;
  EXECUTE format('DELETE FROM public.%I WHERE id = $1 RETURNING id', v_table)
  INTO v_deleted USING p_attendance_id;
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'Absensi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE FUNCTION public.checkout_product_sale(
  p_items jsonb,
  p_member_id uuid,
  p_payment_method text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_sale_id uuid := gen_random_uuid();
  v_code text;
  v_item jsonb;
  v_product public.products%ROWTYPE;
  v_product_id uuid;
  v_quantity integer;
  v_total bigint := 0;
  v_item_count integer;
  v_unique_count integer;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'transfer', 'kartu') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_member_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = p_member_id AND role = 'member' AND account_status = 'aktif'
  ) THEN
    RAISE EXCEPTION 'Member tidak aktif atau tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Keranjang produk kosong.' USING ERRCODE = '22023';
  END IF;
  SELECT count(*)::integer, count(DISTINCT value->>'product_id')::integer
  INTO v_item_count, v_unique_count
  FROM jsonb_array_elements(p_items);
  IF v_item_count <> v_unique_count THEN
    RAISE EXCEPTION 'Produk duplikat dalam keranjang.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items)
    ORDER BY value->>'product_id'
  LOOP
    BEGIN
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Produk atau jumlah dalam keranjang tidak valid.' USING ERRCODE = '22023';
    END;
    IF v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Jumlah produk harus lebih dari nol.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_product_id AND status = 'Aktif'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    IF v_product.stock < v_quantity THEN
      RAISE EXCEPTION 'Stok tidak mencukupi.' USING ERRCODE = '22023';
    END IF;
    v_total := v_total + v_product.unit_price * v_quantity;
  END LOOP;

  v_code := format(
    'SALE-%s-%s',
    to_char((now() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYYMMDD'),
    upper(substr(replace(v_sale_id::text, '-', ''), 1, 8))
  );
  INSERT INTO public.sales (id, code, member_id, cashier_id, payment_method, total_amount)
  VALUES (v_sale_id, v_code, p_member_id, v_actor, p_payment_method, v_total);

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    SELECT * INTO v_product FROM public.products WHERE id = v_product_id FOR UPDATE;
    INSERT INTO public.sale_items (sale_id, product_id, product_name, unit_price, quantity, subtotal)
    VALUES (
      v_sale_id, v_product.id, v_product.name, v_product.unit_price, v_quantity,
      v_product.unit_price * v_quantity
    );
    UPDATE public.products SET stock = stock - v_quantity WHERE id = v_product.id;
  END LOOP;
  RETURN v_sale_id;
END;
$$;

CREATE VIEW public.report_employee_attendance WITH (security_invoker = true) AS
SELECT attendance.id, employee.id AS employee_id, employee.full_name, employee.job_title,
  attendance.attendance_date, attendance.check_in, attendance.check_out, attendance.status
FROM public.employee_attendance AS attendance
JOIN public.employees AS employee ON employee.id = attendance.employee_id;

CREATE VIEW public.report_member_attendance WITH (security_invoker = true) AS
SELECT attendance.id, member.id AS member_id, member.full_name, attendance.attendance_date,
  attendance.check_in, attendance.check_out, attendance.status
FROM public.member_attendance AS attendance
JOIN public.user_profiles AS member ON member.id = attendance.member_id
WHERE attendance.attendance_type = 'gym';

CREATE VIEW public.report_pt_attendance WITH (security_invoker = true) AS
SELECT attendance.id, member.id AS member_id, member.full_name, attendance.attendance_date,
  attendance.check_in, attendance.check_out, attendance.status
FROM public.member_attendance AS attendance
JOIN public.user_profiles AS member ON member.id = attendance.member_id
WHERE attendance.attendance_type = 'pt';

CREATE VIEW public.report_employees WITH (security_invoker = true) AS
SELECT id, legacy_id, full_name, job_title, department, phone, status
FROM public.employees;

CREATE VIEW public.report_members WITH (security_invoker = true) AS
SELECT profile.id AS member_id, profile.full_name, profile.email, profile.phone,
  profile.account_status, membership.start_date, membership.expiration_date, membership.status AS membership_status
FROM public.user_profiles AS profile
LEFT JOIN public.gym_memberships AS membership ON membership.member_id = profile.id
WHERE profile.role = 'member';

CREATE VIEW public.report_transactions WITH (security_invoker = true) AS
SELECT transaction.id, transaction.code, transaction.kind, member.full_name AS customer,
  transaction.created_at, transaction.total_amount, transaction.status
FROM public.service_transactions AS transaction
JOIN public.user_profiles AS member ON member.id = transaction.member_id
UNION ALL
SELECT sale.id, sale.code, 'Penjualan produk'::text, coalesce(member.full_name, 'Pembeli umum'),
  sale.created_at, sale.total_amount, sale.status
FROM public.sales AS sale
LEFT JOIN public.user_profiles AS member ON member.id = sale.member_id;

CREATE VIEW public.report_finance WITH (security_invoker = true) AS
SELECT (transaction.created_at AT TIME ZONE 'Asia/Jakarta')::date AS report_date, 'Layanan'::text AS category, transaction.code AS description,
  transaction.total_amount AS income, 0::bigint AS expense,
  transaction.total_amount AS net_amount
FROM public.service_transactions AS transaction
WHERE transaction.status = 'disetujui'
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Produk'::text, sale.code, sale.total_amount, 0::bigint, sale.total_amount
FROM public.sales AS sale
UNION ALL
SELECT expense.expense_date, 'Operasional'::text, expense.description, 0::bigint, expense.amount, -expense.amount
FROM public.expenses AS expense;

CREATE VIEW public.report_overall WITH (security_invoker = true) AS
SELECT (employee.created_at AT TIME ZONE 'Asia/Jakarta')::date AS report_date, 'Data Pegawai'::text AS section, employee.id AS record_id,
  employee.full_name AS description, employee.status, 0::bigint AS value
FROM public.employees AS employee
UNION ALL
SELECT (member.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Data Member'::text, member.id, member.full_name, member.account_status, 0::bigint
FROM public.user_profiles AS member
WHERE member.role = 'member'
UNION ALL
SELECT (transaction.created_at AT TIME ZONE 'Asia/Jakarta')::date, transaction.kind, transaction.id, member.full_name,
  transaction.status, transaction.total_amount
FROM public.service_transactions AS transaction
JOIN public.user_profiles AS member ON member.id = transaction.member_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Pegawai'::text, attendance.id, employee.full_name,
  attendance.status, 0::bigint
FROM public.employee_attendance AS attendance
JOIN public.employees AS employee ON employee.id = attendance.employee_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Member'::text, attendance.id, member.full_name,
  attendance.status, 0::bigint
FROM public.member_attendance AS attendance
JOIN public.user_profiles AS member ON member.id = attendance.member_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Penjaga'::text, attendance.id, staff.full_name,
  attendance.status, 0::bigint
FROM public.guard_attendance AS attendance
JOIN public.staff_accounts AS staff ON staff.id = attendance.staff_account_id
UNION ALL
SELECT expense.expense_date, 'Pengeluaran'::text, expense.id, expense.description,
  expense.payment_method, expense.amount
FROM public.expenses AS expense
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Penjualan Produk'::text, sale.id,
  sale.code, sale.status, sale.total_amount
FROM public.sales AS sale
UNION ALL
SELECT (payroll.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Gaji'::text, payroll.id,
  employee.full_name, payroll.status, payroll.base_amount + payroll.bonus_amount
FROM public.payroll AS payroll
JOIN public.employees AS employee ON employee.id = payroll.employee_id
UNION ALL
SELECT payout.payout_date, 'Pencairan Akhir'::text, payout.id, payout.description,
  payout.payment_method, payout.amount
FROM public.payout_report_rows AS payout;

CREATE VIEW public.report_payouts WITH (security_invoker = true) AS
SELECT payout.id, payout.payout_date, payout.description, payout.amount, payout.payment_method,
  creator.full_name AS created_by_name
FROM public.payout_report_rows AS payout
JOIN public.user_profiles AS creator ON creator.id = payout.created_by;

GRANT SELECT ON
  public.report_employee_attendance, public.report_member_attendance, public.report_pt_attendance,
  public.report_employees, public.report_members, public.report_transactions, public.report_finance,
  public.report_overall, public.report_payouts
TO authenticated;

REVOKE ALL ON FUNCTION public.create_service_transaction(text, integer, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_service_transaction(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_service_transaction(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_cashier_service_transaction(uuid, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_attendance(text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_manual_attendance(text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_manual_attendance(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_attendance_record(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_service_transaction(text, integer, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_service_transaction(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_service_transaction(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_cashier_service_transaction(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_attendance(text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_manual_attendance(text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_manual_attendance(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_attendance_record(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) TO authenticated;
