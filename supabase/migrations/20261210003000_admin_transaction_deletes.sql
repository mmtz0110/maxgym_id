CREATE FUNCTION public.delete_admin_transaction(p_table text, p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_deleted integer := 0;
  v_service_transaction_ids uuid[];
BEGIN
  IF v_actor IS NULL OR NOT public.has_app_role(ARRAY['kasir', 'super_admin']) THEN
    RAISE EXCEPTION 'Aksi ini hanya untuk petugas.' USING ERRCODE = '42501';
  END IF;

  IF p_table = 'service_transactions' THEN
    DELETE FROM public.pt_memberships WHERE service_transaction_id = p_id;
    DELETE FROM public.service_transactions WHERE id = p_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF p_table = 'service_sales' THEN
    PERFORM 1 FROM public.service_sales WHERE id = p_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Transaksi tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    SELECT array_agg(service_transaction_id)
    INTO v_service_transaction_ids
    FROM public.service_sale_items
    WHERE service_sale_id = p_id AND service_transaction_id IS NOT NULL;

    IF coalesce(cardinality(v_service_transaction_ids), 0) > 0 THEN
      DELETE FROM public.pt_memberships
      WHERE service_transaction_id = ANY(v_service_transaction_ids);
      DELETE FROM public.service_transactions
      WHERE id = ANY(v_service_transaction_ids);
    END IF;

    DELETE FROM public.service_sales WHERE id = p_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF p_table = 'sales' THEN
    DELETE FROM public.sales WHERE id = p_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSE
    RAISE EXCEPTION 'Jenis transaksi tidak dikenal.' USING ERRCODE = '22023';
  END IF;

  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_admin_transaction(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_admin_transaction(text, uuid) TO authenticated;