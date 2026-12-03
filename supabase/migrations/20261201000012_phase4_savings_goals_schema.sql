-- ==============================================================================
-- Migration 12: Phase 4 — Savings Goals & Planning Allocations Schema, RLS, Privileges
-- ==============================================================================

-- 1. Tabel public.savings_goals (Wishlist, Dana Darurat, Tabungan Impian)
CREATE TABLE IF NOT EXISTS public.savings_goals (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 80),
    goal_type TEXT NOT NULL DEFAULT 'savings' CHECK (goal_type IN ('purchase', 'emergency_fund', 'savings')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
    target_amount BIGINT NOT NULL CHECK (target_amount > 0),
    allocated_amount BIGINT NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
    target_date DATE NULL,
    linked_account_id UUID NULL,
    realized_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
    color TEXT NOT NULL DEFAULT '#8B5CF6' CHECK (color ~* '^#[0-9A-Fa-f]{6}$'),
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 400),
    completed_at TIMESTAMPTZ NULL,
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT uq_savings_goals_family_id_id UNIQUE (family_id, id),
    CONSTRAINT fk_savings_goals_linked_account
        FOREIGN KEY (family_id, linked_account_id) REFERENCES public.accounts(family_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_savings_goals_family_status
    ON public.savings_goals (family_id, status, target_date);

DROP TRIGGER IF EXISTS trg_savings_goals_set_updated_at ON public.savings_goals;
CREATE TRIGGER trg_savings_goals_set_updated_at
BEFORE UPDATE ON public.savings_goals
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Tabel public.goal_allocations (Riwayat Perencanaan Alokasi — BUKAN Transaksi Pengeluaran)
CREATE TABLE IF NOT EXISTS public.goal_allocations (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    goal_id UUID NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('allocate', 'release')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    allocation_date DATE NOT NULL,
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT fk_goal_allocations_goal
        FOREIGN KEY (family_id, goal_id) REFERENCES public.savings_goals(family_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_goal_allocations_goal_date
    ON public.goal_allocations (family_id, goal_id, allocation_date DESC, created_at DESC);

-- 3. Aktifkan RLS & Kebijakan Granular (Mutasi hanya via SECURITY DEFINER RPC)
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS savings_goals_select ON public.savings_goals;
CREATE POLICY savings_goals_select ON public.savings_goals FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS savings_goals_insert ON public.savings_goals;
CREATE POLICY savings_goals_insert ON public.savings_goals FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS savings_goals_update ON public.savings_goals;
CREATE POLICY savings_goals_update ON public.savings_goals FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS savings_goals_delete ON public.savings_goals;
CREATE POLICY savings_goals_delete ON public.savings_goals FOR DELETE TO authenticated
USING (false);

DROP POLICY IF EXISTS goal_allocations_select ON public.goal_allocations;
CREATE POLICY goal_allocations_select ON public.goal_allocations FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS goal_allocations_insert ON public.goal_allocations;
CREATE POLICY goal_allocations_insert ON public.goal_allocations FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS goal_allocations_update ON public.goal_allocations;
CREATE POLICY goal_allocations_update ON public.goal_allocations FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS goal_allocations_delete ON public.goal_allocations;
CREATE POLICY goal_allocations_delete ON public.goal_allocations FOR DELETE TO authenticated
USING (false);

-- 4. PostgreSQL Privilege Hardening (SELECT only untuk client)
REVOKE ALL ON TABLE public.savings_goals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.savings_goals TO authenticated;

REVOKE ALL ON TABLE public.goal_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.goal_allocations TO authenticated;
