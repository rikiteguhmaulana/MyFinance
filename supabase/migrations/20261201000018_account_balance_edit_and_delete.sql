-- ==============================================================================
-- Migration 18: Account Balance Correction (update_account) & Synchronized Delete (delete_account)
-- ==============================================================================

-- 1. Hapus overload lama 5 parameter agar PostgREST tidak ambigu saat memanggil RPC
DROP FUNCTION IF EXISTS public.update_account(UUID, TEXT, TEXT, TEXT, TEXT);

-- 2. RPC: update_account (Owner & Admin — mendukung koreksi Saldo Awal & Saldo Saat Ini secara atomik)
CREATE OR REPLACE FUNCTION public.update_account(
    p_account_id UUID,
    p_name TEXT,
    p_type TEXT,
    p_institution TEXT DEFAULT NULL,
    p_color TEXT DEFAULT '#3B82F6',
    p_initial_balance BIGINT DEFAULT NULL,
    p_current_balance BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_clean_inst TEXT;
    v_fam_id UUID;
    v_fam_status TEXT;
    v_acc RECORD;
    v_new_initial BIGINT;
    v_new_current BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
        RAISE EXCEPTION 'INVALID_ACCOUNT_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_type NOT IN ('bank', 'ewallet', 'cash', 'investment', 'other') THEN
        RAISE EXCEPTION 'INVALID_ACCOUNT_TYPE' USING ERRCODE = '22023';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
    END IF;

    IF p_initial_balance IS NOT NULL AND p_initial_balance < 0 THEN
        RAISE EXCEPTION 'INVALID_INITIAL_BALANCE: Must be >= 0' USING ERRCODE = '22023';
    END IF;

    v_clean_inst := NULLIF(pg_catalog.btrim(COALESCE(p_institution, '')), '');

    -- Pre-lock lookup
    SELECT family_id INTO v_fam_id
    FROM public.accounts
    WHERE id = p_account_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can update accounts' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Account Row Lock
    SELECT * INTO v_acc
    FROM public.accounts
    WHERE id = p_account_id AND family_id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Hitung sinkronisasi saldo awal & saldo saat ini
    v_new_initial := COALESCE(p_initial_balance, v_acc.initial_balance);

    IF p_current_balance IS NOT NULL THEN
        v_new_current := p_current_balance;
    ELSIF p_initial_balance IS NOT NULL THEN
        -- Pergeseran saldo awal otomatis menggeser saldo saat ini dengan delta yang sama
        v_new_current := v_acc.current_balance + (p_initial_balance - v_acc.initial_balance);
    ELSE
        v_new_current := v_acc.current_balance;
    END IF;

    UPDATE public.accounts
    SET name = v_clean_name,
        type = p_type,
        institution = v_clean_inst,
        color = p_color,
        initial_balance = v_new_initial,
        current_balance = v_new_current,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'ACCOUNT_UPDATED',
        'account_id', p_account_id,
        'initial_balance', v_new_initial,
        'current_balance', v_new_current
    );
END;
$$;

-- 3. RPC: delete_account (Owner & Admin — Hapus permanen akun + sinkronisasi atomik seluruh modul terkait)
CREATE OR REPLACE FUNCTION public.delete_account(
    p_account_id UUID,
    p_delete_linked_data BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_tx_count INTEGER := 0;
    v_bp_count INTEGER := 0;
    v_ds_count INTEGER := 0;
    v_deleted_tx_count INTEGER := 0;
    v_reverted_bp_count INTEGER := 0;
    v_reverted_ds_count INTEGER := 0;
    v_bp RECORD;
    v_bill RECORD;
    v_new_bill_paid BIGINT;
    v_new_bill_status TEXT;
    v_ds RECORD;
    v_debt RECORD;
    v_new_debt_settled BIGINT;
    v_new_debt_status TEXT;
    v_group_ids UUID[];
    v_tx RECORD;
    v_delta BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.accounts
    WHERE id = p_account_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can delete accounts' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Deterministic Lock pada seluruh akun keluarga (ORDER BY id ASC anti-deadlock saat reversal transfer)
    PERFORM 1 FROM public.accounts
    WHERE family_id = v_fam_id
    ORDER BY id ASC
    FOR UPDATE;

    IF NOT EXISTS (
        SELECT 1 FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id
    ) THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Hitung data historis terkait akun ini
    SELECT count(*)::INTEGER INTO v_tx_count
    FROM public.transactions
    WHERE family_id = v_fam_id
      AND (account_id = p_account_id OR destination_account_id = p_account_id);

    SELECT count(*)::INTEGER INTO v_bp_count
    FROM public.bill_payments
    WHERE family_id = v_fam_id AND account_id = p_account_id;

    SELECT count(*)::INTEGER INTO v_ds_count
    FROM public.debt_settlements
    WHERE family_id = v_fam_id AND account_id = p_account_id;

    IF (v_tx_count > 0 OR v_bp_count > 0 OR v_ds_count > 0) AND NOT COALESCE(p_delete_linked_data, FALSE) THEN
        RAISE EXCEPTION 'ACCOUNT_HAS_LINKED_RECORDS: Akun masih terhubung dengan % transaksi, % pembayaran tagihan, dan % pelunasan hutang/piutang.',
            v_tx_count, v_bp_count, v_ds_count
            USING ERRCODE = 'P0005';
    END IF;

    -- A. Sinkronisasi & rollback pembayaran tagihan (public.bill_payments -> public.bills)
    FOR v_bp IN
        SELECT id, bill_id, amount
        FROM public.bill_payments
        WHERE family_id = v_fam_id AND account_id = p_account_id
        FOR UPDATE
    LOOP
        SELECT * INTO v_bill
        FROM public.bills
        WHERE id = v_bp.bill_id AND family_id = v_fam_id
        FOR UPDATE;

        IF FOUND THEN
            v_new_bill_paid := GREATEST(0, v_bill.paid_amount - v_bp.amount);
            IF v_new_bill_paid <= 0 THEN
                v_new_bill_status := 'unpaid';
            ELSIF v_new_bill_paid < v_bill.amount THEN
                v_new_bill_status := 'partially_paid';
            ELSE
                v_new_bill_status := 'paid';
            END IF;

            UPDATE public.bills
            SET paid_amount = v_new_bill_paid,
                status = v_new_bill_status,
                paid_at = CASE WHEN v_new_bill_status = 'paid' THEN paid_at ELSE NULL END,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_bill.id;
        END IF;

        DELETE FROM public.bill_payments WHERE id = v_bp.id;
        v_reverted_bp_count := v_reverted_bp_count + 1;
    END LOOP;

    -- B. Sinkronisasi & rollback pelunasan hutang/piutang (public.debt_settlements -> public.debts)
    FOR v_ds IN
        SELECT id, debt_id, principal_amount
        FROM public.debt_settlements
        WHERE family_id = v_fam_id AND account_id = p_account_id
        FOR UPDATE
    LOOP
        SELECT * INTO v_debt
        FROM public.debts
        WHERE id = v_ds.debt_id AND family_id = v_fam_id
        FOR UPDATE;

        IF FOUND THEN
            v_new_debt_settled := GREATEST(0, v_debt.settled_amount - v_ds.principal_amount);
            IF v_new_debt_settled <= 0 THEN
                v_new_debt_status := 'open';
            ELSIF v_new_debt_settled < v_debt.principal_amount THEN
                v_new_debt_status := 'partially_settled';
            ELSE
                v_new_debt_status := 'settled';
            END IF;

            UPDATE public.debts
            SET settled_amount = v_new_debt_settled,
                status = v_new_debt_status,
                settled_at = CASE WHEN v_new_debt_status = 'settled' THEN settled_at ELSE NULL END,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.id;
        END IF;

        DELETE FROM public.debt_settlements WHERE id = v_ds.id;
        v_reverted_ds_count := v_reverted_ds_count + 1;
    END LOOP;

    -- C. Sinkronisasi transaksi & reversal saldo akun lawan pada transfer / biaya admin terkait
    SELECT array_agg(DISTINCT transfer_group_id) INTO v_group_ids
    FROM public.transactions
    WHERE family_id = v_fam_id
      AND transfer_group_id IS NOT NULL
      AND (account_id = p_account_id OR destination_account_id = p_account_id);

    FOR v_tx IN
        SELECT id, account_id, destination_account_id, type, amount
        FROM public.transactions
        WHERE family_id = v_fam_id
          AND (
              account_id = p_account_id
              OR destination_account_id = p_account_id
              OR (v_group_ids IS NOT NULL AND transfer_group_id = ANY(v_group_ids))
          )
        FOR UPDATE
    LOOP
        IF v_tx.type = 'transfer' THEN
            IF v_tx.account_id = p_account_id AND v_tx.destination_account_id IS NOT NULL AND v_tx.destination_account_id <> p_account_id THEN
                UPDATE public.accounts
                SET current_balance = current_balance - v_tx.amount,
                    updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_tx.destination_account_id;
            ELSIF v_tx.destination_account_id = p_account_id AND v_tx.account_id <> p_account_id THEN
                UPDATE public.accounts
                SET current_balance = current_balance + v_tx.amount,
                    updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_tx.account_id;
            END IF;
        ELSIF v_tx.account_id <> p_account_id THEN
            -- Reversal biaya admin transfer pada akun lawan yang berada dalam transfer_group_id yang sama
            v_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
            UPDATE public.accounts
            SET current_balance = current_balance - v_delta,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_tx.account_id;
        END IF;

        v_deleted_tx_count := v_deleted_tx_count + 1;
    END LOOP;

    DELETE FROM public.transactions
    WHERE family_id = v_fam_id
      AND (
          account_id = p_account_id
          OR destination_account_id = p_account_id
          OR (v_group_ids IS NOT NULL AND transfer_group_id = ANY(v_group_ids))
      );

    -- D. Lepaskan referensi nullable secara eksplisit (mencegah konflik composite FK family_id NOT NULL)
    UPDATE public.savings_goals
    SET linked_account_id = NULL,
        updated_at = pg_catalog.clock_timestamp()
    WHERE family_id = v_fam_id AND linked_account_id = p_account_id;

    UPDATE public.bills
    SET default_account_id = NULL,
        updated_at = pg_catalog.clock_timestamp()
    WHERE family_id = v_fam_id AND default_account_id = p_account_id;

    UPDATE public.debts
    SET disbursement_account_id = NULL,
        record_cash_movement = FALSE,
        updated_at = pg_catalog.clock_timestamp()
    WHERE family_id = v_fam_id AND disbursement_account_id = p_account_id;

    -- E. Hapus akun secara permanen
    DELETE FROM public.accounts
    WHERE id = p_account_id AND family_id = v_fam_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'ACCOUNT_DELETED',
        'account_id', p_account_id,
        'deleted_transactions', v_deleted_tx_count,
        'reverted_bill_payments', v_reverted_bp_count,
        'reverted_debt_settlements', v_reverted_ds_count
    );
END;
$$;

-- Pemberian Hak Eksekusi RPC ke authenticated
GRANT EXECUTE ON FUNCTION public.update_account(UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account(UUID, BOOLEAN) TO authenticated;
