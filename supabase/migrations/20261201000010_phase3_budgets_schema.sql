-- ==============================================================================
-- Migration 10: Phase 3 — Budgets & Category Spending Limits Schema, RLS, Privileges
-- ==============================================================================

-- 1. Tabel public.budgets
CREATE TABLE IF NOT EXISTS public.budgets (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    category_id UUID NOT NULL,
    period_month TEXT NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    limit_amount BIGINT NOT NULL CHECK (limit_amount > 0),
    alert_threshold_pct INTEGER NOT NULL DEFAULT 80 CHECK (alert_threshold_pct BETWEEN 50 AND 100),
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    -- Composite Foreign Key mencegah spoofing kategori lintas keluarga
    CONSTRAINT fk_budgets_category
        FOREIGN KEY (family_id, category_id) REFERENCES public.categories(family_id, id) ON DELETE RESTRICT,

    -- Maksimal 1 batas anggaran per kategori per bulan dalam satu keluarga
    CONSTRAINT uq_budgets_family_category_period
        UNIQUE (family_id, category_id, period_month)
);

CREATE INDEX IF NOT EXISTS idx_budgets_family_period
    ON public.budgets (family_id, period_month);

DROP TRIGGER IF EXISTS trg_budgets_set_updated_at ON public.budgets;
CREATE TRIGGER trg_budgets_set_updated_at
BEFORE UPDATE ON public.budgets
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Aktifkan RLS & Kebijakan Granular (Mutasi hanya melalui RPC)
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS budgets_select ON public.budgets;
CREATE POLICY budgets_select ON public.budgets FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS budgets_insert ON public.budgets;
CREATE POLICY budgets_insert ON public.budgets FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS budgets_update ON public.budgets;
CREATE POLICY budgets_update ON public.budgets FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS budgets_delete ON public.budgets;
CREATE POLICY budgets_delete ON public.budgets FOR DELETE TO authenticated
USING (false);

-- 3. PostgreSQL Privilege Hardening (SELECT only untuk client)
REVOKE ALL ON TABLE public.budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.budgets TO authenticated;
