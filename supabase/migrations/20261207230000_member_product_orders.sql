ALTER TABLE public.sales
  ALTER COLUMN cashier_id DROP NOT NULL,
  ADD COLUMN reviewed_by uuid REFERENCES public.user_profiles (id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN receipt_path text;

ALTER TABLE public.sales
  DROP CONSTRAINT sales_status_check,
  ADD CONSTRAINT sales_status_check CHECK (status IN ('Selesai', 'menunggu', 'ditolak'));

CREATE POLICY products_member_active_select ON public.products
FOR SELECT TO authenticated
USING (status = 'Aktif' AND public.has_app_role(ARRAY['member']));

CREATE FUNCTION public.create_member_product_order(
  p_items jsonb,
  p_payment_method text,
  p_receipt_path text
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
  v_product_ids uuid[] := ARRAY[]::uuid[];
  v_quantity integer;
  v_total bigint := 0;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['member']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk member aktif.' USING ERRCODE = '42501';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'transfer') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak dikenal.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Keranjang produk tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Keranjang produk kosong.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method = 'transfer' THEN
    IF p_receipt_path IS NULL
      OR p_receipt_path !~ ('^' || v_actor::text || '/[^/].*$')
      OR p_receipt_path ~ '(^|/)\.\.?(/|$)'
      OR NOT EXISTS (
        SELECT 1
        FROM storage.objects AS object
        WHERE object.bucket_id = 'payment-proofs'
          AND object.name = p_receipt_path
      ) THEN
      RAISE EXCEPTION 'Bukti transfer member tidak valid atau belum diunggah.' USING ERRCODE = '22023';
    END IF;
  ELSIF p_receipt_path IS NOT NULL THEN
    RAISE EXCEPTION 'Bukti transfer hanya dapat dikirim untuk pembayaran transfer.' USING ERRCODE = '22023';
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
    IF v_product_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Jumlah produk harus lebih dari nol.' USING ERRCODE = '22023';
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
    id, code, member_id, cashier_id, payment_method, total_amount, status, receipt_path
  )
  VALUES (v_sale_id, v_code, v_actor, NULL, p_payment_method, v_total, 'menunggu', p_receipt_path);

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
  RETURN v_sale_id;
END;
$$;

CREATE FUNCTION public.review_member_product_order(
  p_sale_id uuid,
  p_decision text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_sale public.sales%ROWTYPE;
  v_item public.sale_items%ROWTYPE;
  v_product public.products%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Keputusan pesanan tidak dikenal.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND status = 'menunggu' AND cashier_id IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pesanan tidak tersedia untuk ditinjau.' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'reject' THEN
    UPDATE public.sales
    SET status = 'ditolak', reviewed_by = v_actor, reviewed_at = now()
    WHERE id = v_sale.id;
    RETURN v_sale.id;
  END IF;

  FOR v_item IN
    SELECT * FROM public.sale_items
    WHERE sale_id = v_sale.id
    ORDER BY product_id
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produk pesanan tidak lagi tersedia.' USING ERRCODE = 'P0002';
    END IF;
    IF v_product.status <> 'Aktif' THEN
      RAISE EXCEPTION 'Produk pesanan tidak lagi tersedia.' USING ERRCODE = 'P0002';
    END IF;
    IF v_product.stock < v_item.quantity THEN
      RAISE EXCEPTION 'Stok tidak mencukupi untuk menyetujui pesanan.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.products
    SET stock = stock - v_item.quantity
    WHERE id = v_product.id;
  END LOOP;

  UPDATE public.sales
  SET status = 'Selesai', cashier_id = v_actor, reviewed_by = v_actor, reviewed_at = now()
  WHERE id = v_sale.id;
  RETURN v_sale.id;
END;
$$;

CREATE FUNCTION public.clear_rejected_order_proof(p_sale_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_sale_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sales
  SET receipt_path = NULL
  WHERE id = p_sale_id AND status = 'ditolak'
  RETURNING id INTO v_sale_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bukti hanya dapat dihapus dari pesanan yang ditolak.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_sale_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_member_product_order(jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.review_member_product_order(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_rejected_order_proof(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_member_product_order(jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_member_product_order(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_rejected_order_proof(uuid) TO authenticated;
