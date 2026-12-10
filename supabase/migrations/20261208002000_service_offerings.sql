CREATE TABLE IF NOT EXISTS public.service_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  kind text NOT NULL CHECK (kind IN ('gym_activation', 'gym_extension', 'pt')),
  description text NOT NULL DEFAULT '',
  member_effect text NOT NULL DEFAULT '',
  price bigint NOT NULL CHECK (price >= 0),
  duration_value integer NOT NULL CHECK (duration_value > 0),
  duration_unit text NOT NULL CHECK (duration_unit IN ('days', 'months')),
  gym_bonus_months integer NOT NULL DEFAULT 0 CHECK (gym_bonus_months >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_offerings_bonus_only_for_pt
    CHECK (kind = 'pt' OR gym_bonus_months = 0)
);

CREATE INDEX IF NOT EXISTS service_offerings_active_kind_idx
  ON public.service_offerings (is_active, kind, name);

DROP TRIGGER IF EXISTS service_offerings_set_updated_at ON public.service_offerings;
CREATE TRIGGER service_offerings_set_updated_at
BEFORE UPDATE ON public.service_offerings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.service_offerings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_offerings_staff ON public.service_offerings;
CREATE POLICY service_offerings_staff ON public.service_offerings
FOR ALL TO authenticated
USING (public.has_app_role(ARRAY['kasir', 'super_admin']))
WITH CHECK (public.has_app_role(ARRAY['kasir', 'super_admin']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_offerings TO authenticated;

ALTER TABLE public.service_transactions
  ADD COLUMN duration_value integer NOT NULL DEFAULT 1 CHECK (duration_value > 0),
  ADD COLUMN duration_unit text NOT NULL DEFAULT 'months' CHECK (duration_unit IN ('days', 'months'));

UPDATE public.service_transactions
SET duration_value = duration_months,
    duration_unit = 'months';

ALTER TABLE public.gym_memberships
  ADD COLUMN duration_value integer NOT NULL DEFAULT 1 CHECK (duration_value > 0),
  ADD COLUMN duration_unit text NOT NULL DEFAULT 'months' CHECK (duration_unit IN ('days', 'months'));

UPDATE public.gym_memberships
SET duration_value = duration_months,
    duration_unit = 'months';

ALTER TABLE public.pt_memberships
  ADD COLUMN duration_value integer NOT NULL DEFAULT 1 CHECK (duration_value > 0),
  ADD COLUMN duration_unit text NOT NULL DEFAULT 'months' CHECK (duration_unit IN ('days', 'months'));

UPDATE public.pt_memberships
SET duration_value = duration_months,
    duration_unit = 'months';

ALTER TABLE public.service_transactions
  DROP CONSTRAINT service_transactions_payment_method_check,
  ADD CONSTRAINT service_transactions_payment_method_check
    CHECK (payment_method IN ('tunai', 'transfer', 'kartu', 'qris', 'gesek_tunai'));

ALTER TABLE public.sales
  DROP CONSTRAINT sales_payment_method_check,
  ADD CONSTRAINT sales_payment_method_check
    CHECK (payment_method IN ('tunai', 'transfer', 'kartu', 'qris', 'gesek_tunai'));

CREATE TABLE public.service_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  cashier_id uuid NOT NULL REFERENCES public.user_profiles (id) ON DELETE RESTRICT,
  payment_method text NOT NULL CHECK (payment_method IN ('tunai', 'qris', 'gesek_tunai')),
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'Selesai' CHECK (status = 'Selesai'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX service_sales_created_at_idx ON public.service_sales (created_at DESC);
CREATE INDEX service_sales_member_created_idx
  ON public.service_sales (member_id, created_at DESC);

CREATE TABLE public.service_sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_sale_id uuid NOT NULL REFERENCES public.service_sales (id) ON DELETE CASCADE,
  offering_id uuid REFERENCES public.service_offerings (id) ON DELETE SET NULL,
  service_transaction_id uuid UNIQUE REFERENCES public.service_transactions (id) ON DELETE SET NULL,
  offering_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('gym_activation', 'gym_extension', 'pt')),
  description text NOT NULL DEFAULT '',
  member_effect text NOT NULL DEFAULT '',
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  duration_value integer NOT NULL CHECK (duration_value > 0),
  duration_unit text NOT NULL CHECK (duration_unit IN ('days', 'months')),
  gym_bonus_months integer NOT NULL DEFAULT 0 CHECK (gym_bonus_months >= 0),
  subtotal bigint NOT NULL CHECK (subtotal >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_sale_items_subtotal_matches CHECK (subtotal = unit_price * quantity),
  CONSTRAINT service_sale_items_bonus_only_for_pt
    CHECK (kind = 'pt' OR gym_bonus_months = 0)
);

CREATE INDEX service_sale_items_sale_idx ON public.service_sale_items (service_sale_id);

ALTER TABLE public.service_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_sale_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_sales_select ON public.service_sales
FOR SELECT TO authenticated
USING (member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']));

CREATE POLICY service_sale_items_select ON public.service_sale_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.service_sales AS sale
    WHERE sale.id = service_sale_items.service_sale_id
      AND (sale.member_id = auth.uid() OR public.has_app_role(ARRAY['kasir', 'super_admin']))
  )
);

REVOKE ALL ON public.service_sales, public.service_sale_items FROM anon, authenticated;
GRANT SELECT ON public.service_sales, public.service_sale_items TO authenticated;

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
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'qris', 'gesek_tunai') THEN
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

CREATE FUNCTION public.checkout_service_offerings(
  p_member_id uuid,
  p_items jsonb,
  p_payment_method text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_member public.members%ROWTYPE;
  v_membership public.gym_memberships%ROWTYPE;
  v_offer public.service_offerings%ROWTYPE;
  v_item jsonb;
  v_offer_id uuid;
  v_quantity integer;
  v_item_count integer;
  v_unique_count integer;
  v_gym_offer_count integer := 0;
  v_gym_kind text;
  v_has_pt boolean := false;
  v_has_active_gym boolean := false;
  v_sale_id uuid := gen_random_uuid();
  v_sale_code text;
  v_total bigint := 0;
  v_duration_value integer;
  v_bonus_months integer;
  v_start date;
  v_expiration date;
  v_membership_id uuid;
  v_transaction_id uuid;
  v_transaction_code text;
  v_pass integer;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'qris', 'gesek_tunai') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_member_id IS NULL THEN
    RAISE EXCEPTION 'Member layanan harus dipilih.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_member
  FROM public.members
  WHERE id = p_member_id AND status = 'aktif'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member aktif tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Keranjang layanan kosong.' USING ERRCODE = '22023';
  END IF;
  SELECT count(*)::integer, count(DISTINCT value->>'offering_id')::integer
  INTO v_item_count, v_unique_count
  FROM jsonb_array_elements(p_items);
  IF v_item_count <> v_unique_count THEN
    RAISE EXCEPTION 'Layanan duplikat dalam keranjang.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items)
    ORDER BY value->>'offering_id'
  LOOP
    BEGIN
      v_offer_id := (v_item->>'offering_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Layanan atau jumlah dalam keranjang tidak valid.' USING ERRCODE = '22023';
    END;
    IF v_offer_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Jumlah layanan harus lebih dari nol.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_offer
    FROM public.service_offerings
    WHERE id = v_offer_id AND is_active
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Penawaran layanan aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    IF v_offer.kind IN ('gym_activation', 'gym_extension') THEN
      v_gym_offer_count := v_gym_offer_count + 1;
      v_gym_kind := v_offer.kind;
    ELSE
      v_has_pt := true;
    END IF;
    v_total := v_total + v_offer.price * v_quantity;
  END LOOP;

  IF v_gym_offer_count > 1 THEN
    RAISE EXCEPTION 'Pilih satu layanan Gym dalam satu transaksi.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_membership
  FROM public.gym_memberships
  WHERE member_id = p_member_id
  FOR UPDATE;
  v_has_active_gym := FOUND
    AND v_membership.status = 'aktif'
    AND v_membership.expiration_date >= v_today;
  IF v_gym_kind = 'gym_activation' AND v_has_active_gym THEN
    RAISE EXCEPTION 'Membership Gym masih aktif; gunakan perpanjangan.' USING ERRCODE = '22023';
  END IF;
  IF v_gym_kind = 'gym_extension' AND NOT FOUND THEN
    RAISE EXCEPTION 'Data keanggotaan Gym tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  IF v_has_pt AND NOT v_has_active_gym AND v_gym_kind NOT IN ('gym_activation', 'gym_extension') THEN
    RAISE EXCEPTION 'PT memerlukan membership Gym aktif dan belum kedaluwarsa.' USING ERRCODE = '22023';
  END IF;

  v_sale_code := format(
    'SERVICE-%s-%s',
    to_char(v_today, 'YYYYMMDD'),
    upper(substr(replace(v_sale_id::text, '-', ''), 1, 8))
  );
  INSERT INTO public.service_sales (
    id, code, member_id, cashier_id, payment_method, total_amount
  ) VALUES (
    v_sale_id, v_sale_code, p_member_id, v_actor, p_payment_method, v_total
  );

  FOR v_pass IN 1..2 LOOP
    FOR v_item IN
      SELECT value FROM jsonb_array_elements(p_items)
      ORDER BY value->>'offering_id'
    LOOP
      v_offer_id := (v_item->>'offering_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
      SELECT * INTO v_offer FROM public.service_offerings WHERE id = v_offer_id FOR UPDATE;
      IF (v_pass = 1 AND v_offer.kind = 'pt')
        OR (v_pass = 2 AND v_offer.kind <> 'pt') THEN
        CONTINUE;
      END IF;

      v_duration_value := v_offer.duration_value * v_quantity;
      v_bonus_months := v_offer.gym_bonus_months * v_quantity;
      IF v_offer.kind = 'gym_activation' THEN
        v_start := v_today;
        IF v_offer.duration_unit = 'days' THEN
          v_expiration := v_start + v_duration_value;
        ELSE
          v_expiration := (v_start + make_interval(months => v_duration_value))::date;
        END IF;
        INSERT INTO public.gym_memberships (
          member_id, start_date, expiration_date, duration_months, duration_value,
          duration_unit, bonus_months, membership_kind, status
        ) VALUES (
          p_member_id, v_start, v_expiration,
          CASE WHEN v_offer.duration_unit = 'months' THEN v_duration_value ELSE 1 END,
          v_duration_value, v_offer.duration_unit, 0, 'baru', 'aktif'
        )
        ON CONFLICT (member_id) DO UPDATE SET
          start_date = EXCLUDED.start_date,
          expiration_date = EXCLUDED.expiration_date,
          duration_months = EXCLUDED.duration_months,
          duration_value = EXCLUDED.duration_value,
          duration_unit = EXCLUDED.duration_unit,
          bonus_months = 0,
          membership_kind = 'baru',
          status = 'aktif',
          updated_at = now()
        RETURNING id INTO v_membership_id;
      ELSIF v_offer.kind = 'gym_extension' THEN
        SELECT * INTO v_membership
        FROM public.gym_memberships
        WHERE member_id = p_member_id
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Data keanggotaan Gym tidak ditemukan.' USING ERRCODE = 'P0002';
        END IF;
        v_start := greatest(v_membership.expiration_date, v_today);
        IF v_offer.duration_unit = 'days' THEN
          v_expiration := v_start + v_duration_value;
        ELSE
          v_expiration := (v_start + make_interval(months => v_duration_value))::date;
        END IF;
        UPDATE public.gym_memberships
        SET start_date = v_start,
            expiration_date = v_expiration,
            duration_months = CASE
              WHEN v_offer.duration_unit = 'months' THEN duration_months + v_duration_value
              ELSE duration_months
            END,
            duration_value = v_duration_value,
            duration_unit = v_offer.duration_unit,
            membership_kind = 'extend',
            status = 'aktif',
            updated_at = now()
        WHERE id = v_membership.id
        RETURNING id INTO v_membership_id;
      ELSE
        SELECT * INTO v_membership
        FROM public.gym_memberships
        WHERE member_id = p_member_id
        FOR UPDATE;
        IF NOT FOUND OR v_membership.status <> 'aktif' OR v_membership.expiration_date < v_today THEN
          RAISE EXCEPTION 'PT memerlukan membership Gym aktif dan belum kedaluwarsa.' USING ERRCODE = '22023';
        END IF;
        v_membership_id := v_membership.id;
        IF v_bonus_months > 0 THEN
          v_expiration := greatest(v_membership.expiration_date, v_today)
            + make_interval(months => v_bonus_months);
          UPDATE public.gym_memberships
          SET expiration_date = v_expiration,
              bonus_months = bonus_months + v_bonus_months,
              status = 'aktif',
              updated_at = now()
          WHERE id = v_membership_id;
        END IF;
        v_start := v_today;
        IF v_offer.duration_unit = 'days' THEN
          v_expiration := v_start + v_duration_value;
        ELSE
          v_expiration := (v_start + make_interval(months => v_duration_value))::date;
        END IF;
      END IF;

      v_transaction_id := gen_random_uuid();
      v_transaction_code := format(
        'SVC-%s-%s',
        to_char(v_today, 'YYYYMMDD'),
        upper(substr(replace(v_transaction_id::text, '-', ''), 1, 8))
      );
      INSERT INTO public.service_transactions (
        id, code, member_id, created_by, reviewed_by, gym_membership_id,
        kind, pt_package, duration_months, duration_value, duration_unit,
        service_amount, gym_bonus_months, total_amount, payment_method,
        status, reviewed_at
      ) VALUES (
        v_transaction_id, v_transaction_code, p_member_id, v_actor, v_actor, v_membership_id,
        CASE v_offer.kind
          WHEN 'gym_activation' THEN 'gym_baru'
          WHEN 'gym_extension' THEN 'gym_extend'
          ELSE 'pt'
        END,
        CASE WHEN v_offer.kind = 'pt' THEN 'bulanan' ELSE NULL END,
        CASE WHEN v_offer.duration_unit = 'months' THEN v_duration_value ELSE 1 END,
        v_duration_value, v_offer.duration_unit,
        v_offer.price * v_quantity, v_bonus_months, v_offer.price * v_quantity,
        p_payment_method, 'disetujui', now()
      );

      IF v_offer.kind = 'pt' THEN
        INSERT INTO public.pt_memberships (
          member_id, service_transaction_id, package_type, duration_months,
          duration_value, duration_unit, start_date, end_date, regular_price,
          gym_bonus_months, status
        ) VALUES (
          p_member_id, v_transaction_id, 'bulanan',
          CASE WHEN v_offer.duration_unit = 'months' THEN v_duration_value ELSE 1 END,
          v_duration_value, v_offer.duration_unit, v_start, v_expiration,
          v_offer.price * v_quantity, v_bonus_months, 'aktif'
        );
      END IF;

      INSERT INTO public.service_sale_items (
        service_sale_id, offering_id, service_transaction_id, offering_name,
        kind, description, member_effect, unit_price, quantity,
        duration_value, duration_unit, gym_bonus_months, subtotal
      ) VALUES (
        v_sale_id, v_offer.id, v_transaction_id, v_offer.name,
        v_offer.kind, v_offer.description, v_offer.member_effect, v_offer.price,
        v_quantity, v_offer.duration_value, v_offer.duration_unit,
        v_offer.gym_bonus_months, v_offer.price * v_quantity
      );
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'service_sale_id', v_sale_id,
    'code', v_sale_code,
    'total_amount', v_total
  );
END;
$$;

CREATE OR REPLACE VIEW public.report_transactions WITH (security_invoker = true) AS
SELECT transaction.id, transaction.code, transaction.kind, member.full_name AS customer,
  transaction.created_at, transaction.total_amount, transaction.status
FROM public.service_transactions AS transaction
JOIN public.members AS member ON member.id = transaction.member_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.service_sale_items AS item
  WHERE item.service_transaction_id = transaction.id
)
UNION ALL
SELECT sale.id, sale.code, 'Penjualan layanan'::text, member.full_name,
  sale.created_at, sale.total_amount, sale.status
FROM public.service_sales AS sale
JOIN public.members AS member ON member.id = sale.member_id
UNION ALL
SELECT sale.id, sale.code, 'Penjualan produk'::text, coalesce(member.full_name, 'Pembeli umum'),
  sale.created_at, sale.total_amount, sale.status
FROM public.sales AS sale
LEFT JOIN public.members AS member ON member.id = sale.member_id;

CREATE OR REPLACE VIEW public.report_finance WITH (security_invoker = true) AS
SELECT (transaction.created_at AT TIME ZONE 'Asia/Jakarta')::date AS report_date,
  'Layanan'::text AS category, transaction.code AS description,
  transaction.total_amount AS income, 0::bigint AS expense,
  transaction.total_amount AS net_amount
FROM public.service_transactions AS transaction
WHERE transaction.status = 'disetujui'
  AND NOT EXISTS (
    SELECT 1 FROM public.service_sale_items AS item
    WHERE item.service_transaction_id = transaction.id
  )
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Layanan'::text,
  sale.code, sale.total_amount, 0::bigint, sale.total_amount
FROM public.service_sales AS sale
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date, 'Produk'::text,
  sale.code, sale.total_amount, 0::bigint, sale.total_amount
FROM public.sales AS sale
UNION ALL
SELECT expense.expense_date, 'Operasional'::text, expense.description,
  0::bigint, expense.amount, -expense.amount
FROM public.expenses AS expense;

CREATE OR REPLACE VIEW public.report_overall WITH (security_invoker = true) AS
SELECT (employee.created_at AT TIME ZONE 'Asia/Jakarta')::date AS report_date,
  'Data Pegawai'::text AS section, employee.id AS record_id,
  employee.full_name AS description, employee.status, 0::bigint AS value
FROM public.employees AS employee
UNION ALL
SELECT (member.created_at AT TIME ZONE 'Asia/Jakarta')::date,
  'Data Member'::text, member.id, member.full_name, member.status, 0::bigint
FROM public.members AS member
UNION ALL
SELECT (transaction.created_at AT TIME ZONE 'Asia/Jakarta')::date,
  transaction.kind, transaction.id, member.full_name,
  transaction.status, transaction.total_amount
FROM public.service_transactions AS transaction
JOIN public.members AS member ON member.id = transaction.member_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.service_sale_items AS item
  WHERE item.service_transaction_id = transaction.id
)
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date,
  'Penjualan Layanan'::text, sale.id, member.full_name, sale.status, sale.total_amount
FROM public.service_sales AS sale
JOIN public.members AS member ON member.id = sale.member_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Pegawai'::text, attendance.id,
  employee.full_name, attendance.status, 0::bigint
FROM public.employee_attendance AS attendance
JOIN public.employees AS employee ON employee.id = attendance.employee_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Member'::text, attendance.id,
  member.full_name, attendance.status, 0::bigint
FROM public.member_attendance AS attendance
JOIN public.members AS member ON member.id = attendance.member_id
UNION ALL
SELECT attendance.attendance_date, 'Absensi Penjaga'::text, attendance.id,
  staff.full_name, attendance.status, 0::bigint
FROM public.guard_attendance AS attendance
JOIN public.staff_accounts AS staff ON staff.id = attendance.staff_account_id
UNION ALL
SELECT expense.expense_date, 'Pengeluaran'::text, expense.id,
  expense.description, expense.payment_method, expense.amount
FROM public.expenses AS expense
UNION ALL
SELECT (sale.created_at AT TIME ZONE 'Asia/Jakarta')::date,
  'Penjualan Produk'::text, sale.id, sale.code, sale.status, sale.total_amount
FROM public.sales AS sale
UNION ALL
SELECT (payroll.created_at AT TIME ZONE 'Asia/Jakarta')::date,
  'Gaji'::text, payroll.id, employee.full_name, payroll.status,
  payroll.base_amount + payroll.bonus_amount
FROM public.payroll AS payroll
JOIN public.employees AS employee ON employee.id = payroll.employee_id
UNION ALL
SELECT payout.payout_date, 'Pencairan Akhir'::text, payout.id,
  payout.description, payout.payment_method, payout.amount
FROM public.payout_report_rows AS payout;

REVOKE ALL ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.checkout_service_offerings(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_service_offerings(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
