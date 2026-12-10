ALTER TABLE public.employees
  ADD COLUMN nip text,
  ADD COLUMN gender text NOT NULL DEFAULT ''
    CHECK (gender IN ('', 'L', 'P'));

CREATE UNIQUE INDEX employees_nip_unique_idx
  ON public.employees (nip)
  WHERE nip IS NOT NULL AND nip <> '';