INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT SELECT, INSERT, DELETE ON storage.objects TO authenticated;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.payment_proof_is_referenced(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales AS sale
    WHERE sale.receipt_path = p_path
  )
$$;

REVOKE ALL ON FUNCTION public.payment_proof_is_referenced(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payment_proof_is_referenced(text) TO authenticated;

CREATE POLICY payment_proof_member_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.has_app_role(ARRAY['member'])
);

CREATE POLICY payment_proof_member_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.has_app_role(ARRAY['member'])
);

CREATE POLICY payment_proof_staff_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND public.has_app_role(ARRAY['kasir', 'super_admin'])
);

CREATE POLICY payment_proof_member_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.has_app_role(ARRAY['member'])
  AND NOT public.payment_proof_is_referenced(name)
);

CREATE POLICY payment_proof_staff_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND public.has_app_role(ARRAY['kasir', 'super_admin'])
);
