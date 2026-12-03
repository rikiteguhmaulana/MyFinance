-- ==============================================================================
-- Migration 08: Phase 2 — Financial Accounts & Transactions Schema, Constraints, RLS
-- ==============================================================================

-- 1. Pastikan categories memiliki composite unique (family_id, id) untuk FK lintas tabel anti-spoofing
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_categories_family_id_id'
          AND conrelid = 'public.categories'::regclass
    ) THEN
        ALTER TABLE public.categories
        ADD CONSTRAINT uq_categories_family_id_id UNIQUE (family_id, id);
    END IF;
END $$;

-- 2. Tabel public.accounts (Dompet, Rekening Bank, E-Wallet, Tunai, Investasi)
CREATE TABLE IF NOT EXISTS public.accounts (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 60),
    type TEXT NOT NULL CHECK (type IN ('bank', 'ewallet', 'cash', 'investment', 'other')),
    institution TEXT NULL CHECK (institution IS NULL OR char_length(pg_catalog.btrim(institution)) <= 60),
    initial_balance BIGINT NOT NULL DEFAULT 0 CHECK (initial_balance >= 0),
    current_balance BIGINT NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#3B82F6' CHECK (color ~* '^#[0-9A-Fa-f]{6}$'),
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    CONSTRAINT uq_accounts_family_id_id UNIQUE (family_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_account_name
    ON public.accounts (family_id, lower(pg_catalog.btrim(name)))
    WHERE (is_archived = FALSE);

CREATE INDEX IF NOT EXISTS idx_accounts_family_active
    ON public.accounts (family_id, is_archived, type);

DROP TRIGGER IF EXISTS trg_accounts_set_updated_at ON public.accounts;
CREATE TRIGGER trg_accounts_set_updated_at
BEFORE UPDATE ON public.accounts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Tabel public.transactions (Pemasukan, Pengeluaran, & Transfer Atomik)
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    destination_account_id UUID NULL,
    category_id UUID NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    transaction_date DATE NOT NULL,
    description TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(description)) BETWEEN 1 AND 150),
    notes TEXT NULL CHECK (notes IS NULL OR char_length(notes) <= 500),
    transfer_group_id UUID NULL,
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    -- Composite Foreign Keys menjamin account & category selalu dari family_id yang sama
    CONSTRAINT fk_transactions_account
        FOREIGN KEY (family_id, account_id) REFERENCES public.accounts(family_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_transactions_destination_account
        FOREIGN KEY (family_id, destination_account_id) REFERENCES public.accounts(family_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_transactions_category
        FOREIGN KEY (family_id, category_id) REFERENCES public.categories(family_id, id) ON DELETE RESTRICT,

    -- Business Rule Constraints:
    -- 1. Transfer wajib punya destination_account_id berbeda dari account_id, dan category_id harus NULL
    -- 2. Income & Expense wajib punya category_id, dan destination_account_id harus NULL
    CONSTRAINT chk_transactions_type_integrity CHECK (
        (
            type = 'transfer'
            AND destination_account_id IS NOT NULL
            AND destination_account_id <> account_id
            AND category_id IS NULL
        )
        OR
        (
            type IN ('income', 'expense')
            AND destination_account_id IS NULL
            AND category_id IS NOT NULL
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_transactions_family_date
    ON public.transactions (family_id, transaction_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_family_type_date
    ON public.transactions (family_id, type, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_account
    ON public.transactions (family_id, account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_dest_account
    ON public.transactions (family_id, destination_account_id)
    WHERE (destination_account_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_transactions_transfer_group
    ON public.transactions (family_id, transfer_group_id)
    WHERE (transfer_group_id IS NOT NULL);

DROP TRIGGER IF EXISTS trg_transactions_set_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_set_updated_at
BEFORE UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Aktifkan RLS & Kebijakan Granular (Semua mutasi wajib melalui SECURITY DEFINER RPC)
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

-- Policies public.accounts
DROP POLICY IF EXISTS accounts_select ON public.accounts;
CREATE POLICY accounts_select ON public.accounts FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS accounts_insert ON public.accounts;
CREATE POLICY accounts_insert ON public.accounts FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS accounts_update ON public.accounts;
CREATE POLICY accounts_update ON public.accounts FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS accounts_delete ON public.accounts;
CREATE POLICY accounts_delete ON public.accounts FOR DELETE TO authenticated
USING (false);

-- Policies public.transactions
DROP POLICY IF EXISTS transactions_select ON public.transactions;
CREATE POLICY transactions_select ON public.transactions FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS transactions_insert ON public.transactions;
CREATE POLICY transactions_insert ON public.transactions FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS transactions_update ON public.transactions;
CREATE POLICY transactions_update ON public.transactions FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS transactions_delete ON public.transactions;
CREATE POLICY transactions_delete ON public.transactions FOR DELETE TO authenticated
USING (false);

-- 5. PostgreSQL Privilege Hardening (SELECT only untuk client; mutasi hanya via RPC)
REVOKE ALL ON TABLE public.accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.accounts TO authenticated;

REVOKE ALL ON TABLE public.transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.transactions TO authenticated;
