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

NOTIFY pgrst, 'reload schema';
