-- ==============================================================================
-- Migration 16: Phase 6 — Debts (Payable & Receivable) Schema, RLS, Privileges
-- ==============================================================================

-- 1. Tabel public.debts (Hutang & Piutang — Terpisah dari Arus Kas Operasional)
CREATE TABLE IF NOT EXISTS public.debts (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('payable', 'receivable')),
    counterparty_name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(counterparty_name)) BETWEEN 1 AND 100),
    principal_amount BIGINT NOT NULL CHECK (principal_amount > 0),
    settled_amount BIGINT NOT NULL DEFAULT 0 CHECK (settled_amount >= 0),
    due_date DATE NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_settled', 'settled')),
    disbursement_account_id UUID NULL,
    record_cash_movement BOOLEAN NOT NULL DEFAULT FALSE,
    settled_at TIMESTAMPTZ NULL,
    description TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(description)) BETWEEN 1 AND 150),
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 400),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT uq_debts_family_id_id UNIQUE (family_id, id),
    CONSTRAINT fk_debts_disbursement_account
        FOREIGN KEY (family_id, disbursement_account_id) REFERENCES public.accounts(family_id, id) ON DELETE SET NULL,
    CONSTRAINT chk_debts_settled_not_exceed_principal CHECK (settled_amount <= principal_amount)
);

CREATE INDEX IF NOT EXISTS idx_debts_family_type_status
    ON public.debts (family_id, type, status, due_date ASC);

DROP TRIGGER IF EXISTS trg_debts_set_updated_at ON public.debts;
CREATE TRIGGER trg_debts_set_updated_at
BEFORE UPDATE ON public.debts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Tabel public.debt_settlements (Riwayat Pelunasan Pokok + Opsional Bunga/Biaya)
CREATE TABLE IF NOT EXISTS public.debt_settlements (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    debt_id UUID NOT NULL,
    account_id UUID NOT NULL,
    principal_amount BIGINT NOT NULL CHECK (principal_amount > 0),
    interest_fee_amount BIGINT NOT NULL DEFAULT 0 CHECK (interest_fee_amount >= 0),
    interest_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
    settlement_date DATE NOT NULL,
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT fk_debt_settlements_debt
        FOREIGN KEY (family_id, debt_id) REFERENCES public.debts(family_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_debt_settlements_account
        FOREIGN KEY (family_id, account_id) REFERENCES public.accounts(family_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_debt_settlements_debt_date
    ON public.debt_settlements (family_id, debt_id, settlement_date DESC, created_at DESC);

-- 3. Aktifkan RLS & Kebijakan Granular (Mutasi hanya melalui RPC)
ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debt_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS debts_select ON public.debts;
CREATE POLICY debts_select ON public.debts FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS debts_insert ON public.debts;
CREATE POLICY debts_insert ON public.debts FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS debts_update ON public.debts;
CREATE POLICY debts_update ON public.debts FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS debts_delete ON public.debts;
CREATE POLICY debts_delete ON public.debts FOR DELETE TO authenticated
USING (false);

DROP POLICY IF EXISTS debt_settlements_select ON public.debt_settlements;
CREATE POLICY debt_settlements_select ON public.debt_settlements FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS debt_settlements_insert ON public.debt_settlements;
CREATE POLICY debt_settlements_insert ON public.debt_settlements FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS debt_settlements_update ON public.debt_settlements;
CREATE POLICY debt_settlements_update ON public.debt_settlements FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS debt_settlements_delete ON public.debt_settlements;
CREATE POLICY debt_settlements_delete ON public.debt_settlements FOR DELETE TO authenticated
USING (false);

-- 4. PostgreSQL Privilege Hardening (SELECT only untuk client)
REVOKE ALL ON TABLE public.debts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.debts TO authenticated;

REVOKE ALL ON TABLE public.debt_settlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.debt_settlements TO authenticated;
