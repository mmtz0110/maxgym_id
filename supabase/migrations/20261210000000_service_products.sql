ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS service_kind text,
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS member_effect text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS duration_value integer,
  ADD COLUMN IF NOT EXISTS duration_unit text,
  ADD COLUMN IF NOT EXISTS gym_bonus_months integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS source_service_offering_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS products_source_service_offering_idx
  ON public.products (source_service_offering_id)
  WHERE source_service_offering_id IS NOT NULL;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_product_type_check,
  ADD CONSTRAINT products_product_type_check
    CHECK (product_type IN ('product', 'service')),
  DROP CONSTRAINT IF EXISTS products_service_metadata_check,
  ADD CONSTRAINT products_service_metadata_check
    CHECK (
      (
        product_type = 'product'
        AND service_kind IS NULL
        AND duration_value IS NULL
        AND duration_unit IS NULL
        AND gym_bonus_months = 0
        AND source_service_offering_id IS NULL
      )
      OR (
        product_type = 'service'
        AND category = 'Layanan Gym'
        AND stock = 0
        AND service_kind IN ('gym_activation', 'gym_extension', 'pt')
        AND duration_value > 0
        AND duration_unit IN ('days', 'months')
        AND gym_bonus_months >= 0
        AND (service_kind = 'pt' OR gym_bonus_months = 0)
      )
    ),
  DROP CONSTRAINT IF EXISTS products_source_service_offering_id_fkey,
  ADD CONSTRAINT products_source_service_offering_id_fkey
    FOREIGN KEY (source_service_offering_id)
    REFERENCES public.service_offerings (id)
    ON DELETE SET NULL;

INSERT INTO public.products (
  name, category, unit_price, stock, status, product_type, service_kind,
  description, member_effect, duration_value, duration_unit, gym_bonus_months,
  source_service_offering_id, created_at, updated_at
)
SELECT
  offering.name, 'Layanan Gym', offering.price, 0,
  CASE WHEN offering.is_active THEN 'Aktif' ELSE 'Nonaktif' END,
  'service', offering.kind, offering.description, offering.member_effect,
  offering.duration_value, offering.duration_unit, offering.gym_bonus_months,
  offering.id, offering.created_at, offering.updated_at
FROM public.service_offerings AS offering
ON CONFLICT (source_service_offering_id) WHERE source_service_offering_id IS NOT NULL
DO NOTHING;

ALTER TABLE public.service_sale_items
  ADD COLUMN IF NOT EXISTS product_id uuid;

ALTER TABLE public.service_sale_items
  DROP CONSTRAINT IF EXISTS service_sale_items_product_id_fkey,
  ADD CONSTRAINT service_sale_items_product_id_fkey
    FOREIGN KEY (product_id)
    REFERENCES public.products (id)
    ON DELETE SET NULL;

DROP POLICY IF EXISTS products_member_active_select ON public.products;
CREATE POLICY products_member_active_select ON public.products
FOR SELECT TO authenticated
USING (
  product_type = 'product'
  AND status = 'Aktif'
  AND public.has_app_role(ARRAY['member'])
);

DROP POLICY IF EXISTS products_anon_active_select ON public.products;
CREATE POLICY products_anon_active_select ON public.products
FOR SELECT TO anon
USING (product_type = 'product' AND status = 'Aktif');

CREATE OR REPLACE VIEW public.service_product_offerings AS
SELECT id, name, service_kind AS kind, description, member_effect,
  unit_price AS price, duration_value, duration_unit, gym_bonus_months,
  (status = 'Aktif') AS is_active, NULL::uuid AS created_by, created_at, updated_at
FROM public.products
WHERE product_type = 'service';

REVOKE ALL ON public.service_product_offerings FROM anon, authenticated;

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
    WHERE id = v_product_id
      AND product_type = 'product'
      AND status = 'Aktif'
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
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_product_id AND product_type = 'product'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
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

CREATE OR REPLACE FUNCTION public.checkout_service_offerings(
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
  v_offer public.service_product_offerings%ROWTYPE;
  v_item jsonb;
  v_product_id uuid;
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
  SELECT count(*)::integer, count(DISTINCT value->>'product_id')::integer
  INTO v_item_count, v_unique_count
  FROM jsonb_array_elements(p_items);
  IF v_item_count <> v_unique_count THEN
    RAISE EXCEPTION 'Layanan duplikat dalam keranjang.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items)
    ORDER BY value->>'product_id'
  LOOP
    BEGIN
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Layanan atau jumlah dalam keranjang tidak valid.' USING ERRCODE = '22023';
    END;
    IF v_product_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Jumlah layanan harus lebih dari nol.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.products
    WHERE id = v_product_id AND product_type = 'service' AND status = 'Aktif'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Penawaran layanan aktif tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO v_offer FROM public.service_product_offerings WHERE id = v_product_id;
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
      ORDER BY value->>'product_id'
    LOOP
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
      PERFORM 1 FROM public.products
      WHERE id = v_product_id AND product_type = 'service' AND status = 'Aktif'
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Penawaran layanan aktif tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
      SELECT * INTO v_offer FROM public.service_product_offerings WHERE id = v_product_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Penawaran layanan aktif tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;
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
        service_sale_id, offering_id, product_id, service_transaction_id, offering_name,
        kind, description, member_effect, unit_price, quantity,
        duration_value, duration_unit, gym_bonus_months, subtotal
      ) VALUES (
        v_sale_id, NULL, v_product_id, v_transaction_id, v_offer.name,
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

REVOKE ALL ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.checkout_service_offerings(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_product_sale(jsonb, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_service_offerings(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
