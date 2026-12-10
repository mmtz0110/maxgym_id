CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid UNIQUE REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  legacy_id text UNIQUE,
  full_name text NOT NULL,
  birth_place text NOT NULL DEFAULT '',
  birth_date date,
  gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'L', 'P')),
  phone text NOT NULL DEFAULT '',
  email text,
  address text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'nonaktif')),
  source text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT members_profile_id_matches_id CHECK (profile_id IS NULL OR profile_id = id),
  CONSTRAINT members_email_lowercase CHECK (email IS NULL OR email = lower(email))
);

CREATE INDEX members_status_created_idx ON public.members (status, created_at DESC);

INSERT INTO public.members (
  id, profile_id, legacy_id, full_name, birth_place, birth_date, gender, phone,
  email, address, status, source, created_at, updated_at
)
SELECT
  profile.id, profile.id, profile.legacy_id, profile.full_name, profile.birth_place,
  profile.birth_date, profile.gender, profile.phone, profile.email, profile.address,
  profile.account_status, 'account', profile.created_at, profile.updated_at
FROM public.user_profiles AS profile
WHERE profile.role = 'member';

ALTER TABLE public.gym_memberships
  DROP CONSTRAINT gym_memberships_member_id_fkey,
  ADD CONSTRAINT gym_memberships_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE CASCADE;

ALTER TABLE public.service_transactions
  DROP CONSTRAINT service_transactions_member_id_fkey,
  ADD CONSTRAINT service_transactions_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE RESTRICT;

ALTER TABLE public.pt_memberships
  DROP CONSTRAINT pt_memberships_member_id_fkey,
  ADD CONSTRAINT pt_memberships_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE CASCADE;

ALTER TABLE public.member_attendance
  DROP CONSTRAINT member_attendance_member_id_fkey,
  ADD CONSTRAINT member_attendance_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE CASCADE;

ALTER TABLE public.sales
  DROP CONSTRAINT sales_member_id_fkey,
  ADD CONSTRAINT sales_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE SET NULL;

ALTER TABLE public.qr_codes
  DROP CONSTRAINT qr_codes_member_id_fkey,
  ADD CONSTRAINT qr_codes_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE CASCADE;

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY members_select ON public.members
FOR SELECT TO authenticated
USING (profile_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

GRANT SELECT ON public.members TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.members FROM anon, authenticated;

CREATE FUNCTION public.sync_member_registry_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.role = 'member' THEN
    INSERT INTO public.members (
      id, profile_id, legacy_id, full_name, birth_place, birth_date, gender,
      phone, email, address, status, source, created_at, updated_at
    ) VALUES (
      NEW.id, NEW.id, NEW.legacy_id, NEW.full_name, NEW.birth_place, NEW.birth_date,
      NEW.gender, NEW.phone, NEW.email, NEW.address, NEW.account_status, 'account',
      NEW.created_at, NEW.updated_at
    )
    ON CONFLICT (id) DO UPDATE SET
      profile_id = EXCLUDED.profile_id,
      legacy_id = EXCLUDED.legacy_id,
      full_name = EXCLUDED.full_name,
      birth_place = EXCLUDED.birth_place,
      birth_date = EXCLUDED.birth_date,
      gender = EXCLUDED.gender,
      phone = EXCLUDED.phone,
      email = EXCLUDED.email,
      address = EXCLUDED.address,
      status = EXCLUDED.status,
      source = 'account',
      updated_at = EXCLUDED.updated_at;
  ELSE
    UPDATE public.members
    SET status = 'nonaktif',
        updated_at = NEW.updated_at
    WHERE profile_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_member_registry_profile() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER user_profiles_sync_member_registry
AFTER INSERT OR UPDATE ON public.user_profiles
FOR EACH ROW EXECUTE FUNCTION public.sync_member_registry_profile();

CREATE TRIGGER members_set_updated_at
BEFORE UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE VIEW public.report_member_attendance WITH (security_invoker = true) AS
SELECT attendance.id, member.id AS member_id, member.full_name, attendance.attendance_date,
  attendance.check_in, attendance.check_out, attendance.status
FROM public.member_attendance AS attendance
JOIN public.members AS member ON member.id = attendance.member_id
WHERE attendance.attendance_type = 'gym';

CREATE OR REPLACE VIEW public.report_pt_attendance WITH (security_invoker = true) AS
SELECT attendance.id, member.id AS member_id, member.full_name, attendance.attendance_date,
  attendance.check_in, attendance.check_out, attendance.status
FROM public.member_attendance AS attendance
JOIN public.members AS member ON member.id = attendance.member_id
WHERE attendance.attendance_type = 'pt';

CREATE OR REPLACE VIEW public.report_members WITH (security_invoker = true) AS
SELECT member.id AS member_id, member.full_name, member.email, member.phone,
  member.status AS account_status, membership.start_date, membership.expiration_date,
  membership.status AS membership_status
FROM public.members AS member
LEFT JOIN public.gym_memberships AS membership ON membership.member_id = member.id;

CREATE OR REPLACE VIEW public.report_transactions WITH (security_invoker = true) AS
SELECT transaction.id, transaction.code, transaction.kind, member.full_name AS customer,
  transaction.created_at, transaction.total_amount, transaction.status
FROM public.service_transactions AS transaction
JOIN public.members AS member ON member.id = transaction.member_id
UNION ALL
SELECT sale.id, sale.code, 'Penjualan produk'::text, coalesce(member.full_name, 'Pembeli umum'),
  sale.created_at, sale.total_amount, sale.status
FROM public.sales AS sale
LEFT JOIN public.members AS member ON member.id = sale.member_id;

CREATE OR REPLACE VIEW public.report_overall WITH (security_invoker = true) AS
SELECT (employee.created_at AT TIME ZONE 'Asia/Jakarta')::date AS report_date, 'Data Pegawai'::text AS section, employee.id AS record_id,
  employee.full_name AS description, employee.status, 0::bigint AS value
FROM public.employees AS employee
UNION ALL
SELECT (member.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Data Member'::text, member.id, member.full_name, member.status, 0::bigint
FROM public.members AS member
UNION ALL
SELECT (transaction.created_at AT TIME ZONE 'Asia/Jakarta')::date, transaction.kind, transaction.id, member.full_name,
  transaction.status, transaction.total_amount
FROM public.service_transactions AS transaction
JOIN public.members AS member ON member.id = transaction.member_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Pegawai'::text, attendance.id, employee.full_name,
  attendance.status, 0::bigint
FROM public.employee_attendance AS attendance
JOIN public.employees AS employee ON employee.id = attendance.employee_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Member'::text, attendance.id, member.full_name,
  attendance.status, 0::bigint
FROM public.member_attendance AS attendance
JOIN public.members AS member ON member.id = attendance.member_id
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

CREATE OR REPLACE FUNCTION public.record_attendance(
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
      IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = p_record_id AND status = 'aktif') THEN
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

CREATE OR REPLACE FUNCTION public.record_manual_attendance(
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
    IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = p_record_id AND status = 'aktif') THEN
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

CREATE OR REPLACE FUNCTION public.checkout_product_sale(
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
    SELECT 1 FROM public.members WHERE id = p_member_id AND status = 'aktif'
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
