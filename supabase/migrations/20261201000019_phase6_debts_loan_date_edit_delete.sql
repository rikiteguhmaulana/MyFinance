-- ==============================================================================
-- Migration 19: Phase 6 Upgrade — Tanggal Peminjaman (loan_date), Edit Pokok,
--               & Hapus Permanen Tersinkronisasi (Debts & Settlements)
-- ==============================================================================

-- 1. Tambah kolom loan_date (Tanggal Peminjaman) pada public.debts secara idempoten
ALTER TABLE public.debts
    ADD COLUMN IF NOT EXISTS loan_date DATE;

UPDATE public.debts
SET loan_date = (created_at AT TIME ZONE 'Asia/Jakarta')::date
WHERE loan_date IS NULL;

ALTER TABLE public.debts
    ALTER COLUMN loan_date SET DEFAULT CURRENT_DATE,
    ALTER COLUMN loan_date SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_debts_family_loan_date
    ON public.debts (family_id, loan_date DESC);

-- 2. Hapus overload lama agar PostgREST tidak ambigu saat memanggil RPC
DROP FUNCTION IF EXISTS public.create_debt(UUID, TEXT, TEXT, BIGINT, TEXT, DATE, BOOLEAN, UUID, TEXT);
DROP FUNCTION IF EXISTS public.update_debt(UUID, TEXT, TEXT, DATE, TEXT);
DROP FUNCTION IF EXISTS public.delete_debt(UUID);

-- 3. RPC: create_debt (kini mendukung p_loan_date)
CREATE OR REPLACE FUNCTION public.create_debt(
    p_family_id UUID,
    p_type TEXT,
    p_counterparty_name TEXT,
    p_principal_amount BIGINT,
    p_description TEXT,
    p_loan_date DATE DEFAULT CURRENT_DATE,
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
    v_loan_date DATE;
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

    v_loan_date := COALESCE(p_loan_date, CURRENT_DATE);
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
            UPDATE public.accounts
            SET current_balance = current_balance + p_principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = p_disbursement_account_id;
        ELSE
            UPDATE public.accounts
            SET current_balance = current_balance - p_principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = p_disbursement_account_id;
        END IF;
    END IF;

    INSERT INTO public.debts (
        family_id, type, counterparty_name, principal_amount, settled_amount,
        loan_date, due_date, status, disbursement_account_id, record_cash_movement,
        description, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_type, v_clean_party, p_principal_amount, 0,
        v_loan_date, p_due_date, 'open',
        CASE WHEN COALESCE(p_record_cash_movement, false) THEN p_disbursement_account_id ELSE NULL END,
        COALESCE(p_record_cash_movement, false),
        v_clean_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_debt_id;

    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_CREATED', 'debt_id', v_new_debt_id);
END;
$$;

-- 4. RPC: update_debt (Choice B — mendukung edit nominal pokok, tgl peminjaman, jatuh tempo, & sinkronisasi saldo rekening)
CREATE OR REPLACE FUNCTION public.update_debt(
    p_debt_id UUID,
    p_counterparty_name TEXT,
    p_description TEXT,
    p_principal_amount BIGINT DEFAULT NULL,
    p_loan_date DATE DEFAULT NULL,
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
    v_new_principal BIGINT;
    v_delta BIGINT;
    v_new_status TEXT;
    v_new_settled_at TIMESTAMPTZ;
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

    IF p_principal_amount IS NOT NULL AND p_principal_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023';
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

    SELECT role INTO v_caller_role
    FROM public.family_members WHERE family_id = v_fam_id AND user_id = auth.uid();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Lock Debt
    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_debt.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only edit their own debt records' USING ERRCODE = '42501';
    END IF;

    v_new_principal := COALESCE(p_principal_amount, v_debt.principal_amount);
    IF v_new_principal < v_debt.settled_amount THEN
        RAISE EXCEPTION 'PRINCIPAL_BELOW_SETTLED: Nominal pokok tidak boleh lebih kecil dari jumlah yang sudah dilunasi (%).',
            v_debt.settled_amount USING ERRCODE = 'P0005';
    END IF;

    v_delta := v_new_principal - v_debt.principal_amount;

    -- Sinkronkan saldo rekening pencairan jika pokok berubah dan pencairan awal dicatat ke akun
    IF v_delta <> 0 AND v_debt.record_cash_movement IS TRUE AND v_debt.disbursement_account_id IS NOT NULL THEN
        PERFORM 1 FROM public.accounts
        WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id
        FOR UPDATE;

        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts
            SET current_balance = current_balance + v_delta,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id;
        ELSE
            UPDATE public.accounts
            SET current_balance = current_balance - v_delta,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id;
        END IF;
    END IF;

    -- Hitung ulang status pelunasan berdasarkan pokok baru
    IF v_debt.settled_amount >= v_new_principal THEN
        v_new_status := 'settled';
        v_new_settled_at := COALESCE(v_debt.settled_at, pg_catalog.clock_timestamp());
    ELSIF v_debt.settled_amount > 0 THEN
        v_new_status := 'partially_settled';
        v_new_settled_at := NULL;
    ELSE
        v_new_status := 'open';
        v_new_settled_at := NULL;
    END IF;

    UPDATE public.debts
    SET counterparty_name = v_clean_party,
        description = v_clean_desc,
        principal_amount = v_new_principal,
        loan_date = COALESCE(p_loan_date, v_debt.loan_date),
        due_date = p_due_date,
        status = v_new_status,
        settled_at = v_new_settled_at,
        notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_debt_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'DEBT_UPDATED',
        'debt_id', p_debt_id,
        'principal_amount', v_new_principal,
        'debt_status', v_new_status
    );
END;
$$;

-- 5. RPC: delete_debt (Choice B — Hapus permanen + sinkronisasi atomik semua cicilan, rekening, & transaksi bunga)
CREATE OR REPLACE FUNCTION public.delete_debt(
    p_debt_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_caller_role TEXT;
    v_debt RECORD;
    v_s RECORD;
    v_total_cash BIGINT;
    v_reverted_settlements INTEGER := 0;
    v_deleted_interest_txs INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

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

    SELECT role INTO v_caller_role
    FROM public.family_members WHERE family_id = v_fam_id AND user_id = auth.uid();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Deterministic Lock: seluruh akun keluarga & baris debt
    PERFORM 1 FROM public.accounts WHERE family_id = v_fam_id ORDER BY id ASC FOR UPDATE;

    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_debt.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own debt records' USING ERRCODE = '42501';
    END IF;

    -- A. Balikkan seluruh riwayat pelunasan (saldo akun + hapus transaksi bunga/biaya operasional terkait)
    FOR v_s IN
        SELECT id, account_id, principal_amount, interest_fee_amount, interest_transaction_id
        FROM public.debt_settlements
        WHERE family_id = v_fam_id AND debt_id = p_debt_id
        FOR UPDATE
    LOOP
        v_total_cash := v_s.principal_amount + v_s.interest_fee_amount;

        IF v_debt.type = 'payable' THEN
            -- Pembayaran hutang sebelumnya mengurangi saldo -> kembalikan saldo (+)
            UPDATE public.accounts
            SET current_balance = current_balance + v_total_cash,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_s.account_id AND family_id = v_fam_id;
        ELSE
            -- Penerimaan piutang sebelumnya menambah saldo -> kembalikan saldo (-)
            UPDATE public.accounts
            SET current_balance = current_balance - v_total_cash,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_s.account_id AND family_id = v_fam_id;
        END IF;

        IF v_s.interest_transaction_id IS NOT NULL THEN
            DELETE FROM public.transactions
            WHERE id = v_s.interest_transaction_id AND family_id = v_fam_id;
            v_deleted_interest_txs := v_deleted_interest_txs + 1;
        END IF;

        DELETE FROM public.debt_settlements WHERE id = v_s.id;
        v_reverted_settlements := v_reverted_settlements + 1;
    END LOOP;

    -- B. Balikkan mutasi saldo awal jika pencairan sebelumnya dicatat ke akun
    IF v_debt.record_cash_movement IS TRUE AND v_debt.disbursement_account_id IS NOT NULL THEN
        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts
            SET current_balance = current_balance - v_debt.principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id;
        ELSE
            UPDATE public.accounts
            SET current_balance = current_balance + v_debt.principal_amount,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id;
        END IF;
    END IF;

    -- C. Hapus catatan hutang/piutang
    DELETE FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'DEBT_DELETED',
        'debt_id', p_debt_id,
        'reverted_settlements', v_reverted_settlements,
        'deleted_interest_transactions', v_deleted_interest_txs
    );
END;
$$;

-- 6. RPC: delete_debt_settlement (Choice B — Hapus 1 riwayat cicilan & sinkronkan saldo akun, transaksi bunga, dan status hutang)
CREATE OR REPLACE FUNCTION public.delete_debt_settlement(
    p_settlement_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_caller_role TEXT;
    v_s RECORD;
    v_debt RECORD;
    v_total_cash BIGINT;
    v_new_settled BIGINT;
    v_new_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.debt_settlements WHERE id = p_settlement_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_s
    FROM public.debt_settlements
    WHERE id = p_settlement_id AND family_id = v_fam_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_s.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own settlement records' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_debt
    FROM public.debts
    WHERE id = v_s.debt_id AND family_id = v_fam_id
    FOR UPDATE;

    PERFORM 1 FROM public.accounts
    WHERE id = v_s.account_id AND family_id = v_fam_id
    FOR UPDATE;

    v_total_cash := v_s.principal_amount + v_s.interest_fee_amount;

    -- 1. Balikkan saldo rekening
    IF v_debt.type = 'payable' THEN
        UPDATE public.accounts
        SET current_balance = current_balance + v_total_cash,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_s.account_id AND family_id = v_fam_id;
    ELSE
        UPDATE public.accounts
        SET current_balance = current_balance - v_total_cash,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_s.account_id AND family_id = v_fam_id;
    END IF;

    -- 2. Hapus transaksi bunga/biaya operasional jika ada
    IF v_s.interest_transaction_id IS NOT NULL THEN
        DELETE FROM public.transactions
        WHERE id = v_s.interest_transaction_id AND family_id = v_fam_id;
    END IF;

    -- 3. Hapus baris settlement
    DELETE FROM public.debt_settlements WHERE id = p_settlement_id;

    -- 4. Sinkronkan ulang settled_amount & status pada public.debts
    v_new_settled := GREATEST(0, v_debt.settled_amount - v_s.principal_amount);
    IF v_new_settled <= 0 THEN
        v_new_status := 'open';
    ELSIF v_new_settled < v_debt.principal_amount THEN
        v_new_status := 'partially_settled';
    ELSE
        v_new_status := 'settled';
    END IF;

    UPDATE public.debts
    SET settled_amount = v_new_settled,
        status = v_new_status,
        settled_at = CASE WHEN v_new_status = 'settled' THEN settled_at ELSE NULL END,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = v_debt.id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'SETTLEMENT_DELETED',
        'debt_id', v_debt.id,
        'new_settled_amount', v_new_settled,
        'new_debt_status', v_new_status
    );
END;
$$;

-- Hak eksekusi RPC ke authenticated
GRANT EXECUTE ON FUNCTION public.create_debt(UUID, TEXT, TEXT, BIGINT, TEXT, DATE, DATE, BOOLEAN, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_debt(UUID, TEXT, TEXT, BIGINT, DATE, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_debt(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_debt_settlement(UUID) TO authenticated;
