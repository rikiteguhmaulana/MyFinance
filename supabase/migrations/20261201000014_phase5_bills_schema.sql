-- ==============================================================================
-- Migration 14: Phase 5 — Bills & Recurring Reminders Schema, RLS, Privileges
-- ==============================================================================

-- 1. Tabel public.bills
CREATE TABLE IF NOT EXISTS public.bills (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    category_id UUID NOT NULL,
    default_account_id UUID NULL,
    name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 80),
    amount BIGINT NOT NULL CHECK (amount > 0),
    paid_amount BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    due_date DATE NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('once', 'monthly', 'quarterly', 'yearly')),
    auto_generate_next BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partially_paid', 'paid')),
    paid_at TIMESTAMPTZ NULL,
    next_generated_bill_id UUID NULL REFERENCES public.bills(id) ON DELETE SET NULL,
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 400),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT uq_bills_family_id_id UNIQUE (family_id, id),
    CONSTRAINT fk_bills_category
        FOREIGN KEY (family_id, category_id) REFERENCES public.categories(family_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bills_default_account
        FOREIGN KEY (family_id, default_account_id) REFERENCES public.accounts(family_id, id) ON DELETE SET NULL,
    CONSTRAINT chk_bills_paid_not_exceed_amount CHECK (paid_amount <= amount)
);

CREATE INDEX IF NOT EXISTS idx_bills_family_status_due
    ON public.bills (family_id, status, due_date ASC);

DROP TRIGGER IF EXISTS trg_bills_set_updated_at ON public.bills;
CREATE TRIGGER trg_bills_set_updated_at
BEFORE UPDATE ON public.bills
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Tabel public.bill_payments (Riwayat Pelunasan Parsial / Penuh Terkait Transaksi Riil)
CREATE TABLE IF NOT EXISTS public.bill_payments (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    bill_id UUID NOT NULL,
    account_id UUID NOT NULL,
    transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    payment_date DATE NOT NULL,
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    CONSTRAINT fk_bill_payments_bill
        FOREIGN KEY (family_id, bill_id) REFERENCES public.bills(family_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_bill_payments_account
        FOREIGN KEY (family_id, account_id) REFERENCES public.accounts(family_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bill_payments_bill_date
    ON public.bill_payments (family_id, bill_id, payment_date DESC, created_at DESC);

-- 3. Aktifkan RLS & Kebijakan Granular (Mutasi hanya melalui RPC)
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bills_select ON public.bills;
CREATE POLICY bills_select ON public.bills FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS bills_insert ON public.bills;
CREATE POLICY bills_insert ON public.bills FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS bills_update ON public.bills;
CREATE POLICY bills_update ON public.bills FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS bills_delete ON public.bills;
CREATE POLICY bills_delete ON public.bills FOR DELETE TO authenticated
USING (false);

DROP POLICY IF EXISTS bill_payments_select ON public.bill_payments;
CREATE POLICY bill_payments_select ON public.bill_payments FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS bill_payments_insert ON public.bill_payments;
CREATE POLICY bill_payments_insert ON public.bill_payments FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS bill_payments_update ON public.bill_payments;
CREATE POLICY bill_payments_update ON public.bill_payments FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS bill_payments_delete ON public.bill_payments;
CREATE POLICY bill_payments_delete ON public.bill_payments FOR DELETE TO authenticated
USING (false);

-- 4. PostgreSQL Privilege Hardening (SELECT only untuk client)
REVOKE ALL ON TABLE public.bills FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bills TO authenticated;

REVOKE ALL ON TABLE public.bill_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bill_payments TO authenticated;
