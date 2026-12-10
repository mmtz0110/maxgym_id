ALTER TABLE public.sales
  ALTER COLUMN cashier_id DROP NOT NULL,
  ADD COLUMN guest_name text,
  ADD COLUMN guest_email text,
  ADD COLUMN receipt_email_status text NOT NULL DEFAULT 'not_sent',
  DROP CONSTRAINT sales_payment_method_check,
  ADD CONSTRAINT sales_payment_method_check
    CHECK (payment_method IN ('tunai', 'transfer', 'kartu', 'qris')),
  ADD CONSTRAINT sales_guest_name_check
    CHECK (guest_name IS NULL OR char_length(btrim(guest_name)) BETWEEN 1 AND 120),
  ADD CONSTRAINT sales_guest_email_check
    CHECK (
      guest_email IS NULL OR (
        char_length(guest_email) <= 254
        AND guest_email ~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'
      )
    ),
  ADD CONSTRAINT sales_guest_contact_pair_check
    CHECK ((guest_name IS NULL) = (guest_email IS NULL)),
  ADD CONSTRAINT sales_receipt_email_status_check
    CHECK (receipt_email_status IN ('not_sent', 'sent', 'failed'));

GRANT SELECT (id, name, category, unit_price, stock) ON public.products TO anon;

CREATE POLICY products_anon_active_select ON public.products
FOR SELECT TO anon
USING (status = 'Aktif');

CREATE FUNCTION public.create_guest_product_order(
  p_guest_name text,
  p_guest_email text,
  p_items jsonb,
  p_payment_method text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_sale_id uuid := gen_random_uuid();
  v_code text;
  v_guest_name text := btrim(p_guest_name);
  v_guest_email text := lower(btrim(p_guest_email));
  v_item jsonb;
  v_product public.products%ROWTYPE;
  v_product_id uuid;
  v_product_ids uuid[] := ARRAY[]::uuid[];
  v_quantity integer;
  v_total bigint := 0;
BEGIN
  IF v_guest_name IS NULL OR char_length(v_guest_name) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Nama pemesan harus berisi 1 sampai 120 karakter.' USING ERRCODE = '22023';
  END IF;
  IF v_guest_email IS NULL
    OR char_length(p_guest_email) > 254
    OR v_guest_email !~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Alamat email pemesan tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'qris') THEN
    RAISE EXCEPTION 'Metode pembayaran pesanan tamu harus tunai atau qris.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Keranjang produk tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Keranjang harus berisi 1 sampai 30 produk.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items)
    ORDER BY value->>'product_id'
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Rincian produk tidak valid.' USING ERRCODE = '22023';
    END IF;
    BEGIN
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity := (v_item->>'quantity')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Produk atau jumlah dalam keranjang tidak valid.' USING ERRCODE = '22023';
    END;
    IF v_product_id IS NULL OR v_quantity IS NULL OR v_quantity NOT BETWEEN 1 AND 99 THEN
      RAISE EXCEPTION 'Jumlah produk harus antara 1 dan 99.' USING ERRCODE = '22023';
    END IF;
    IF v_product_id = ANY(v_product_ids) THEN
      RAISE EXCEPTION 'Produk duplikat dalam keranjang.' USING ERRCODE = '22023';
    END IF;
    v_product_ids := array_append(v_product_ids, v_product_id);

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
  INSERT INTO public.sales (
    id, code, member_id, cashier_id, guest_name, guest_email,
    payment_method, total_amount, status
  )
  VALUES (
    v_sale_id, v_code, NULL, NULL, v_guest_name, v_guest_email,
    p_payment_method, v_total, 'menunggu'
  );

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    SELECT * INTO v_product FROM public.products WHERE id = v_product_id;
    INSERT INTO public.sale_items (sale_id, product_id, product_name, unit_price, quantity, subtotal)
    VALUES (
      v_sale_id, v_product.id, v_product.name, v_product.unit_price, v_quantity,
      v_product.unit_price * v_quantity
    );
  END LOOP;

  RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.create_guest_product_order(text, text, jsonb, text)
FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.create_guest_product_order(text, text, jsonb, text)
TO anon;
