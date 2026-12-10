CREATE TYPE public.app_role AS ENUM ('member', 'kasir', 'super_admin');

CREATE TABLE public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  legacy_id text UNIQUE,
  full_name text NOT NULL,
  birth_place text NOT NULL DEFAULT '',
  birth_date date,
  gender text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL,
  address text NOT NULL DEFAULT '',
  role public.app_role NOT NULL DEFAULT 'member',
  account_status text NOT NULL DEFAULT 'aktif' CHECK (account_status IN ('aktif', 'nonaktif')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_profiles_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT user_profiles_gender_valid CHECK (gender IN ('', 'L', 'P'))
);

CREATE UNIQUE INDEX user_profiles_email_lower_idx ON public.user_profiles (lower(email));

CREATE TABLE public.gym_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL UNIQUE REFERENCES public.user_profiles (id) ON DELETE CASCADE,
  start_date date NOT NULL,
  expiration_date date NOT NULL,
  duration_months integer NOT NULL CHECK (duration_months > 0),
  bonus_months integer NOT NULL DEFAULT 0 CHECK (bonus_months >= 0),
  membership_kind text NOT NULL CHECK (membership_kind IN ('baru', 'extend', 'daftar_ulang')),
  status text NOT NULL CHECK (status IN ('aktif', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gym_memberships_date_order CHECK (expiration_date >= start_date)
);

CREATE TABLE public.service_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  member_id uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  gym_membership_id uuid REFERENCES public.gym_memberships (id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('gym_baru', 'gym_extend', 'pt')),
  pt_package text CHECK (pt_package IN ('bulanan', 'paket_3', 'paket_4')),
  duration_months integer NOT NULL CHECK (duration_months > 0),
  service_amount bigint NOT NULL CHECK (service_amount >= 0),
  registration_fee bigint NOT NULL DEFAULT 0 CHECK (registration_fee >= 0),
  extension_fee bigint NOT NULL DEFAULT 0 CHECK (extension_fee >= 0),
  re_registration_fee bigint NOT NULL DEFAULT 0 CHECK (re_registration_fee >= 0),
  discount bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
  gym_bonus_months integer NOT NULL DEFAULT 0 CHECK (gym_bonus_months >= 0),
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('tunai', 'transfer', 'kartu')),
  receipt_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'disetujui', 'ditolak')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CONSTRAINT service_transactions_kind_package CHECK (
    (kind = 'pt' AND pt_package IS NOT NULL)
    OR (kind <> 'pt' AND pt_package IS NULL)
  )
);

CREATE INDEX service_transactions_member_created_idx
  ON public.service_transactions (member_id, created_at DESC);
CREATE INDEX service_transactions_status_created_idx
  ON public.service_transactions (status, created_at DESC);

CREATE TABLE public.pt_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE CASCADE,
  service_transaction_id uuid NOT NULL UNIQUE REFERENCES public.service_transactions (id) ON DELETE RESTRICT,
  package_type text NOT NULL CHECK (package_type IN ('bulanan', 'paket_3', 'paket_4')),
  duration_months integer NOT NULL CHECK (duration_months > 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  regular_price bigint NOT NULL CHECK (regular_price >= 0),
  discount bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
  gym_bonus_months integer NOT NULL DEFAULT 0 CHECK (gym_bonus_months >= 0),
  status text NOT NULL CHECK (status IN ('aktif', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pt_memberships_date_order CHECK (end_date >= start_date)
);

CREATE INDEX pt_memberships_member_end_idx
  ON public.pt_memberships (member_id, end_date DESC);

CREATE TABLE public.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL,
  promotion_type text NOT NULL DEFAULT 'informasi' CHECK (promotion_type = 'informasi'),
  discount_value bigint NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promotions_date_order CHECK (end_date >= start_date)
);

CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id text UNIQUE,
  full_name text NOT NULL,
  job_title text NOT NULL,
  department text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id text UNIQUE,
  profile_id uuid UNIQUE REFERENCES public.user_profiles (id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees (id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  staff_type text NOT NULL CHECK (staff_type IN ('kasir', 'super_admin', 'penjaga')),
  status text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_accounts_profile_required_for_admin CHECK (
    staff_type = 'penjaga' OR profile_id IS NOT NULL
  ),
  CONSTRAINT staff_accounts_email_lowercase CHECK (email = lower(email))
);

CREATE UNIQUE INDEX staff_accounts_email_lower_idx ON public.staff_accounts (lower(email));

CREATE TABLE public.employee_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees (id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  check_in time NOT NULL,
  check_out time,
  status text NOT NULL DEFAULT 'Hadir' CHECK (status IN ('Hadir', 'Izin', 'Sakit', 'Alpa')),
  recorded_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_attendance_one_per_day UNIQUE (employee_id, attendance_date),
  CONSTRAINT employee_attendance_checkout_after_checkin CHECK (check_out IS NULL OR check_out >= check_in)
);

CREATE INDEX employee_attendance_date_idx ON public.employee_attendance (attendance_date DESC);

CREATE TABLE public.member_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE CASCADE,
  attendance_type text NOT NULL DEFAULT 'gym' CHECK (attendance_type IN ('gym', 'pt')),
  attendance_date date NOT NULL,
  check_in time NOT NULL,
  check_out time,
  status text NOT NULL DEFAULT 'Hadir' CHECK (status IN ('Hadir', 'Selesai', 'Izin', 'Sakit', 'Alpa')),
  recorded_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_attendance_one_per_day UNIQUE (member_id, attendance_date),
  CONSTRAINT member_attendance_checkout_after_checkin CHECK (check_out IS NULL OR check_out >= check_in)
);

CREATE INDEX member_attendance_date_idx ON public.member_attendance (attendance_date DESC);

CREATE TABLE public.guard_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_account_id uuid NOT NULL REFERENCES public.staff_accounts (id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  check_in time NOT NULL,
  check_out time,
  status text NOT NULL DEFAULT 'Hadir' CHECK (status IN ('Hadir', 'Izin', 'Sakit', 'Alpa')),
  recorded_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guard_attendance_one_per_day UNIQUE (staff_account_id, attendance_date),
  CONSTRAINT guard_attendance_checkout_after_checkin CHECK (check_out IS NULL OR check_out >= check_in)
);

CREATE INDEX guard_attendance_date_idx ON public.guard_attendance (attendance_date DESC);

CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id text UNIQUE,
  name text NOT NULL,
  category text NOT NULL,
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  status text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Nonaktif')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  member_id uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  cashier_id uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  payment_method text NOT NULL CHECK (payment_method IN ('tunai', 'transfer', 'kartu')),
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'Selesai' CHECK (status = 'Selesai'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sales_created_at_idx ON public.sales (created_at DESC);

CREATE TABLE public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales (id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE RESTRICT,
  product_name text NOT NULL,
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  subtotal bigint NOT NULL CHECK (subtotal >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_items_subtotal_matches CHECK (subtotal = unit_price * quantity)
);

CREATE INDEX sale_items_sale_idx ON public.sale_items (sale_id);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  amount bigint NOT NULL CHECK (amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('tunai', 'transfer')),
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX expenses_date_idx ON public.expenses (expense_date DESC);

CREATE TABLE public.payroll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees (id) ON DELETE RESTRICT,
  period date NOT NULL,
  base_amount bigint NOT NULL CHECK (base_amount >= 0),
  bonus_amount bigint NOT NULL DEFAULT 0 CHECK (bonus_amount >= 0),
  status text NOT NULL DEFAULT 'Belum dibayar' CHECK (status IN ('Belum dibayar', 'Dibayar')),
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_one_employee_per_period UNIQUE (employee_id, period),
  CONSTRAINT payroll_period_first_day CHECK (extract(day FROM period) = 1),
  CONSTRAINT payroll_paid_state_matches CHECK ((status = 'Dibayar') = (paid_at IS NOT NULL))
);

CREATE TABLE public.gym_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  gym_name text NOT NULL DEFAULT 'MaxGym Performance',
  address text NOT NULL DEFAULT 'Sukabumi, Jawa Barat',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  opening_hours text NOT NULL DEFAULT '06:00–22:00',
  business_timezone text NOT NULL DEFAULT 'Asia/Jakarta' CHECK (business_timezone = 'Asia/Jakarta'),
  updated_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.qr_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('penjaga', 'pegawai', 'member')),
  staff_account_id uuid REFERENCES public.staff_accounts (id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees (id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.user_profiles (id) ON DELETE CASCADE,
  payload text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qr_codes_one_identity CHECK (
    num_nonnulls(staff_account_id, employee_id, member_id) = 1
  ),
  CONSTRAINT qr_codes_category_matches_identity CHECK (
    (category = 'penjaga' AND staff_account_id IS NOT NULL AND employee_id IS NULL AND member_id IS NULL)
    OR (category = 'pegawai' AND employee_id IS NOT NULL AND staff_account_id IS NULL AND member_id IS NULL)
    OR (category = 'member' AND member_id IS NOT NULL AND staff_account_id IS NULL AND employee_id IS NULL)
  )
);

CREATE UNIQUE INDEX qr_codes_staff_unique_idx ON public.qr_codes (staff_account_id) WHERE staff_account_id IS NOT NULL;
CREATE UNIQUE INDEX qr_codes_employee_unique_idx ON public.qr_codes (employee_id) WHERE employee_id IS NOT NULL;
CREATE UNIQUE INDEX qr_codes_member_unique_idx ON public.qr_codes (member_id) WHERE member_id IS NOT NULL;

CREATE TABLE public.payout_report_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_date date NOT NULL,
  description text NOT NULL,
  amount bigint NOT NULL CHECK (amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('tunai', 'transfer')),
  created_by uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX payout_report_rows_date_idx ON public.payout_report_rows (payout_date DESC);

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_profiles_set_updated_at
BEFORE UPDATE ON public.user_profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER promotions_set_updated_at
BEFORE UPDATE ON public.promotions
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER employees_set_updated_at
BEFORE UPDATE ON public.employees
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER staff_accounts_set_updated_at
BEFORE UPDATE ON public.staff_accounts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER products_set_updated_at
BEFORE UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER gym_settings_set_updated_at
BEFORE UPDATE ON public.gym_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER qr_codes_set_updated_at
BEFORE UPDATE ON public.qr_codes
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.current_app_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT profile.role::text
  FROM public.user_profiles AS profile
  WHERE profile.id = auth.uid()
    AND profile.account_status = 'aktif'
$$;

CREATE FUNCTION public.has_app_role(required_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT coalesce(public.current_app_role() = ANY(required_roles), false)
$$;

CREATE FUNCTION public.can_access_module(module_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT CASE public.current_app_role()
    WHEN 'super_admin' THEN module_key IN (
      'dashboard', 'employee-attendance', 'member-attendance', 'scanner', 'members',
      'products', 'cashier', 'transactions', 'qr', 'reports', 'expenses', 'settings',
      'employees', 'payroll', 'staff'
    )
    WHEN 'kasir' THEN module_key IN (
      'dashboard', 'employee-attendance', 'member-attendance', 'scanner', 'members',
      'products', 'cashier', 'transactions', 'qr', 'reports', 'expenses', 'settings'
    )
    ELSE false
  END
$$;

REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_app_role(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_module(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_app_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_app_role(text[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_module(text) TO anon, authenticated;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'user_profiles', 'gym_memberships', 'pt_memberships', 'service_transactions', 'promotions',
    'employees', 'staff_accounts', 'employee_attendance', 'member_attendance', 'guard_attendance',
    'products', 'sales', 'sale_items', 'expenses', 'payroll', 'gym_settings', 'qr_codes',
    'payout_report_rows'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END;
$$;

CREATE POLICY user_profiles_select ON public.user_profiles
FOR SELECT TO authenticated
USING (id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY user_profiles_update ON public.user_profiles
FOR UPDATE TO authenticated
USING (id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY gym_memberships_select ON public.gym_memberships
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY pt_memberships_select ON public.pt_memberships
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY service_transactions_select ON public.service_transactions
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY service_transactions_admin_write ON public.service_transactions
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY promotions_public_read ON public.promotions
FOR SELECT TO anon, authenticated
USING (is_active AND start_date <= (now() AT TIME ZONE 'Asia/Jakarta')::date
  AND end_date >= (now() AT TIME ZONE 'Asia/Jakarta')::date);

CREATE POLICY promotions_admin_write ON public.promotions
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY employees_super_admin ON public.employees
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['super_admin']))
WITH CHECK (public.has_app_role(ARRAY['super_admin']));

CREATE POLICY staff_accounts_super_admin ON public.staff_accounts
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['super_admin']))
WITH CHECK (public.has_app_role(ARRAY['super_admin']));

CREATE POLICY employee_attendance_admin ON public.employee_attendance
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY member_attendance_select ON public.member_attendance
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY member_attendance_admin_write ON public.member_attendance
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY guard_attendance_admin ON public.guard_attendance
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY products_admin ON public.products
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY sales_select ON public.sales
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY sales_admin_write ON public.sales
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY sale_items_select ON public.sale_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sales AS sale
    WHERE sale.id = sale_items.sale_id
      AND (sale.member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']))
  )
);

CREATE POLICY sale_items_admin_write ON public.sale_items
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY expenses_admin ON public.expenses
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY payroll_super_admin ON public.payroll
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['super_admin']))
WITH CHECK (public.has_app_role(ARRAY['super_admin']));

CREATE POLICY gym_settings_public_read ON public.gym_settings
FOR SELECT TO anon, authenticated
USING (true);

CREATE POLICY gym_settings_admin_write ON public.gym_settings
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY qr_codes_admin ON public.qr_codes
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY payout_report_rows_admin ON public.payout_report_rows
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.promotions, public.gym_settings TO anon;
GRANT SELECT ON
  public.user_profiles, public.gym_memberships, public.pt_memberships, public.service_transactions,
  public.promotions, public.employees, public.staff_accounts, public.employee_attendance,
  public.member_attendance, public.guard_attendance, public.products, public.sales, public.sale_items,
  public.expenses, public.payroll, public.gym_settings, public.qr_codes, public.payout_report_rows
TO authenticated;
GRANT UPDATE (full_name, birth_place, birth_date, gender, phone, address)
ON public.user_profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON
  public.promotions, public.employees, public.staff_accounts, public.employee_attendance,
  public.member_attendance, public.guard_attendance, public.products, public.expenses,
  public.payroll, public.gym_settings, public.qr_codes, public.payout_report_rows
TO authenticated;
