ALTER TABLE public.qr_codes
ADD COLUMN label text NOT NULL DEFAULT '';

CREATE FUNCTION public.set_admin_record_actor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
  ELSIF current_user <> 'service_role' THEN
    RAISE EXCEPTION 'Sesi petugas diperlukan untuk mencatat data.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER expenses_set_actor
BEFORE INSERT ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.set_admin_record_actor();

CREATE TRIGGER payroll_set_actor
BEFORE INSERT ON public.payroll
FOR EACH ROW EXECUTE FUNCTION public.set_admin_record_actor();

CREATE TRIGGER qr_codes_set_actor
BEFORE INSERT ON public.qr_codes
FOR EACH ROW EXECUTE FUNCTION public.set_admin_record_actor();

CREATE TRIGGER payout_report_rows_set_actor
BEFORE INSERT ON public.payout_report_rows
FOR EACH ROW EXECUTE FUNCTION public.set_admin_record_actor();
