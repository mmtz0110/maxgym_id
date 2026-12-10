ALTER TABLE public.service_transactions
  ADD COLUMN receipt_path text;

CREATE OR REPLACE FUNCTION public.payment_proof_is_referenced(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.sales AS sale WHERE sale.receipt_path = p_path
  ) OR EXISTS (
    SELECT 1 FROM public.service_transactions AS transaction
    WHERE transaction.receipt_path = p_path
  )
$$;

ALTER FUNCTION public.create_service_transaction(text, integer, text, text, text, uuid)
  RENAME TO create_service_transaction_legacy;

REVOKE ALL ON FUNCTION public.create_service_transaction_legacy(text, integer, text, text, text, uuid)
FROM PUBLIC, authenticated;

CREATE FUNCTION public.create_service_transaction(
  p_kind text,
  p_duration_months integer,
  p_pt_package text,
  p_payment_method text,
  p_receipt_name text,
  p_member_id uuid DEFAULT NULL,
  p_receipt_path text DEFAULT NULL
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
  v_transaction_id uuid;
BEGIN
  IF v_actor IS NULL OR v_role IS NULL OR v_role NOT IN ('member', 'kasir', 'super_admin') THEN
    RAISE EXCEPTION 'Sesi tidak memiliki akses untuk membuat transaksi.' USING ERRCODE = '42501';
  END IF;

  v_member_id := CASE WHEN v_role = 'member' THEN v_actor ELSE p_member_id END;
  IF v_role = 'member' AND p_member_id IS NOT NULL AND p_member_id <> v_actor THEN
    RAISE EXCEPTION 'Member hanya dapat membuat transaksi untuk akunnya sendiri.' USING ERRCODE = '42501';
  END IF;

  IF v_role = 'member' AND p_payment_method = 'transfer' THEN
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
    RAISE EXCEPTION 'Bukti transfer hanya dapat dikirim untuk pembayaran transfer member.' USING ERRCODE = '22023';
  END IF;

  v_transaction_id := public.create_service_transaction_legacy(
    p_kind,
    p_duration_months,
    p_pt_package,
    p_payment_method,
    p_receipt_name,
    p_member_id
  );

  IF p_receipt_path IS NOT NULL THEN
    UPDATE public.service_transactions
    SET receipt_path = p_receipt_path
    WHERE id = v_transaction_id;
  END IF;

  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_service_transaction(text, integer, text, text, text, uuid, text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_service_transaction(text, integer, text, text, text, uuid, text)
TO authenticated;
