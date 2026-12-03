-- ==============================================================================
-- Migration 17: Phase 6 — Atomic Debts & Settlements RPCs
-- Business Rules:
--   1. Loan received (payable) is a liability, NOT income.
--   2. Loan given (receivable) is an asset, NOT expense.
--   3. Principal settlement is NOT expense/income; optional interest/fee IS recorded separately.
-- ==============================================================================

-- 1. RPC: create_debt (Semua anggota aktif keluarga)
CREATE OR REPLACE FUNCTION public.create_debt(
    p_family_id UUID,
    p_type TEXT,
    p_counterparty_name TEXT,
    p_principal_amount BIGINT,
    p_description TEXT,
    p_due_date DATE DEFAULT NULL,
    p_record_cash_movement BOOLEAN DEFAULT FALSE,
    p_disbursement_account_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_party TEXT;
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_fam_status TEXT;
    v_acc_archived BOOLEAN;
    v_new_debt_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_type NOT IN ('payable', 'receivable') THEN
        RAISE EXCEPTION 'INVALID_DEBT_TYPE: Must be payable or receivable' USING ERRCODE = '22023';
    END IF;

    v_clean_party := pg_catalog.btrim(p_counterparty_name);
    IF char_length(v_clean_party) < 1 OR char_length(v_clean_party) > 100 THEN
        RAISE EXCEPTION 'INVALID_COUNTERPARTY_NAME' USING ERRCODE = '22000';
    END IF;

    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN
        RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000';
    END IF;

    IF p_principal_amount IS NULL OR p_principal_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023';
    END IF;

    IF COALESCE(p_record_cash_movement, false) IS TRUE AND p_disbursement_account_id IS NULL THEN
        RAISE EXCEPTION 'DISBURSEMENT_ACCOUNT_REQUIRED' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Jika mencairkan/menerima dana ke akun sekarang: sesuaikan saldo rekening (BUKAN income/expense!)
    IF COALESCE(p_record_cash_movement, false) IS TRUE THEN
        SELECT is_archived INTO v_acc_archived
        FROM public.accounts
        WHERE id = p_disbursement_account_id AND family_id = p_family_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
        IF v_acc_archived THEN
            RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
        END IF;

        IF p_type = 'payable' THEN
            -- Menerima pinjaman -> saldo akun bertambah, liabilitas bertambah (BUKAN income)
            UPDATE public.accounts
            SET current_balance = current_balance + p_principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = p_disbursement_account_id;
        ELSE
            -- Memberikan pinjaman -> saldo akun berkurang, piutang bertambah (BUKAN expense)
            UPDATE public.accounts
            SET current_balance = current_balance - p_principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = p_disbursement_account_id;
        END IF;
    END IF;

    INSERT INTO public.debts (
        family_id, type, counterparty_name, principal_amount, settled_amount,
        due_date, status, disbursement_account_id, record_cash_movement,
        description, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_type, v_clean_party, p_principal_amount, 0,
        p_due_date, 'open',
        CASE WHEN COALESCE(p_record_cash_movement, false) THEN p_disbursement_account_id ELSE NULL END,
        COALESCE(p_record_cash_movement, false),
        v_clean_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_debt_id;

    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_CREATED', 'debt_id', v_new_debt_id);
END;
$$;

-- 2. RPC: update_debt (Choice B — update metadata tanpa merusak saldo pokok)
CREATE OR REPLACE FUNCTION public.update_debt(
    p_debt_id UUID,
    p_counterparty_name TEXT,
    p_description TEXT,
    p_due_date DATE DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_party TEXT;
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_fam_id UUID;
    v_fam_status TEXT;
    v_caller_role TEXT;
    v_debt RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_party := pg_catalog.btrim(p_counterparty_name);
    IF char_length(v_clean_party) < 1 OR char_length(v_clean_party) > 100 THEN
        RAISE EXCEPTION 'INVALID_COUNTERPARTY_NAME' USING ERRCODE = '22000';
    END IF;

    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN
        RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000';
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members WHERE family_id = v_fam_id AND user_id = auth.uid();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_debt.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only edit their own debt records' USING ERRCODE = '42501';
    END IF;

    UPDATE public.debts
    SET counterparty_name = v_clean_party,
        description = v_clean_desc,
        due_date = p_due_date,
        notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_debt_id;

    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_UPDATED', 'debt_id', p_debt_id);
END;
$$;

-- 3. RPC: record_debt_settlement (Pelunasan Pokok Non-Flow + Opsional Bunga/Biaya sebagai Flow)
CREATE OR REPLACE FUNCTION public.record_debt_settlement(
    p_debt_id UUID,
    p_account_id UUID,
    p_principal_amount BIGINT,
    p_interest_fee_amount BIGINT DEFAULT 0,
    p_settlement_date DATE DEFAULT CURRENT_DATE,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_debt RECORD;
    v_acc_archived BOOLEAN;
    v_remaining BIGINT;
    v_interest BIGINT;
    v_total_cash BIGINT;
    v_new_settled BIGINT;
    v_new_status TEXT;
    v_clean_notes TEXT;
    v_interest_cat_id UUID;
    v_interest_tx_id UUID;
    v_settlement_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_principal_amount IS NULL OR p_principal_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_interest := COALESCE(p_interest_fee_amount, 0);
    IF v_interest < 0 THEN
        RAISE EXCEPTION 'INVALID_INTEREST_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = v_fam_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Locks: Debt & Account
    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_debt.status = 'settled' THEN
        RAISE EXCEPTION 'DEBT_ALREADY_SETTLED' USING ERRCODE = 'P0005';
    END IF;

    v_remaining := v_debt.principal_amount - v_debt.settled_amount;
    IF p_principal_amount > v_remaining THEN
        RAISE EXCEPTION 'OVERPAYMENT_NOT_ALLOWED: Principal payment exceeds remaining debt' USING ERRCODE = 'P0005';
    END IF;

    SELECT is_archived INTO v_acc_archived
    FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_acc_archived THEN
        RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    v_total_cash := p_principal_amount + v_interest;

    -- 1. Mutasi saldo akun riil (Pokok + Bunga/Biaya)
    IF v_debt.type = 'payable' THEN
        UPDATE public.accounts
        SET current_balance = current_balance - v_total_cash,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_account_id;
    ELSE
        UPDATE public.accounts
        SET current_balance = current_balance + v_total_cash,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_account_id;
    END IF;

    -- 2. HANYA komponen bunga/biaya (jika > 0) yang dicatat sebagai transaksi operasional income/expense!
    IF v_interest > 0 THEN
        IF v_debt.type = 'payable' THEN
            SELECT id INTO v_interest_cat_id
            FROM public.categories
            WHERE family_id = v_fam_id AND type = 'expense' AND is_archived = false
              AND lower(btrim(name)) IN ('biaya admin bank', 'pengeluaran lainnya')
            ORDER BY CASE WHEN lower(btrim(name)) = 'biaya admin bank' THEN 0 ELSE 1 END
            LIMIT 1;

            IF v_interest_cat_id IS NULL THEN
                SELECT id INTO v_interest_cat_id
                FROM public.categories
                WHERE family_id = v_fam_id AND type = 'expense' AND is_archived = false
                LIMIT 1;
            END IF;

            INSERT INTO public.transactions (
                family_id, account_id, destination_account_id, category_id, type,
                amount, transaction_date, description, notes, created_by, created_at, updated_at
            ) VALUES (
                v_fam_id, p_account_id, NULL, v_interest_cat_id, 'expense',
                v_interest, p_settlement_date,
                pg_catalog.substr('Bunga/Biaya Hutang: ' || v_debt.counterparty_name, 1, 150),
                v_clean_notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
            ) RETURNING id INTO v_interest_tx_id;
        ELSE
            SELECT id INTO v_interest_cat_id
            FROM public.categories
            WHERE family_id = v_fam_id AND type = 'income' AND is_archived = false
              AND lower(btrim(name)) IN ('investasi', 'pemasukan lainnya')
            ORDER BY CASE WHEN lower(btrim(name)) = 'investasi' THEN 0 ELSE 1 END
            LIMIT 1;

            IF v_interest_cat_id IS NULL THEN
                SELECT id INTO v_interest_cat_id
                FROM public.categories
                WHERE family_id = v_fam_id AND type = 'income' AND is_archived = false
                LIMIT 1;
            END IF;

            INSERT INTO public.transactions (
                family_id, account_id, destination_account_id, category_id, type,
                amount, transaction_date, description, notes, created_by, created_at, updated_at
            ) VALUES (
                v_fam_id, p_account_id, NULL, v_interest_cat_id, 'income',
                v_interest, p_settlement_date,
                pg_catalog.substr('Bunga/Bagi Hasil Piutang: ' || v_debt.counterparty_name, 1, 150),
                v_clean_notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
            ) RETURNING id INTO v_interest_tx_id;
        END IF;
    END IF;

    -- 3. Catat log pelunasan
    INSERT INTO public.debt_settlements (
        family_id, debt_id, account_id, principal_amount, interest_fee_amount,
        interest_transaction_id, settlement_date, notes, created_by, created_at
    ) VALUES (
        v_fam_id, p_debt_id, p_account_id, p_principal_amount, v_interest,
        v_interest_tx_id, p_settlement_date, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_settlement_id;

    -- 4. Update progres pelunasan pokok & status
    v_new_settled := v_debt.settled_amount + p_principal_amount;
    IF v_new_settled >= v_debt.principal_amount THEN
        v_new_status := 'settled';
    ELSE
        v_new_status := 'partially_settled';
    END IF;

    UPDATE public.debts
    SET settled_amount = v_new_settled,
        status = v_new_status,
        settled_at = CASE WHEN v_new_status = 'settled' THEN pg_catalog.clock_timestamp() ELSE NULL END,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_debt_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', CASE WHEN v_new_status = 'settled' THEN 'DEBT_SETTLED' ELSE 'DEBT_PARTIALLY_SETTLED' END,
        'settlement_id', v_settlement_id,
        'interest_transaction_id', v_interest_tx_id
    );
END;
$$;

-- 4. RPC: delete_debt (Choice B — hanya untuk hutang/piutang yang belum memiliki cicilan; balikkan saldo jika awal dicairkan)
CREATE OR REPLACE FUNCTION public.delete_debt(
    p_debt_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_caller_role TEXT;
    v_debt RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members WHERE family_id = v_fam_id AND user_id = auth.uid();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_debt.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own debt records' USING ERRCODE = '42501';
    END IF;

    IF v_debt.settled_amount > 0 THEN
        RAISE EXCEPTION 'CANNOT_DELETE_SETTLED_DEBT: Debts with recorded settlements cannot be deleted' USING ERRCODE = 'P0005';
    END IF;

    -- Balikkan mutasi saldo awal jika sebelumnya dicatat ke akun
    IF v_debt.record_cash_movement IS TRUE AND v_debt.disbursement_account_id IS NOT NULL THEN
        PERFORM 1 FROM public.accounts WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id FOR UPDATE;
        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts
            SET current_balance = current_balance - v_debt.principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id;
        ELSE
            UPDATE public.accounts
            SET current_balance = current_balance + v_debt.principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id;
        END IF;
    END IF;

    DELETE FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id;
END;
$$;

-- Pemberian Hak Eksekusi 4 RPC Phase 6 ke authenticated
GRANT EXECUTE ON FUNCTION public.create_debt(UUID, TEXT, TEXT, BIGINT, TEXT, DATE, BOOLEAN, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_debt(UUID, TEXT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_debt_settlement(UUID, UUID, BIGINT, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_debt(UUID) TO authenticated;
