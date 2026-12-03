-- ==============================================================================
-- Migration 22: Enforce 3-Tier Household Hierarchy (Owner=Bapak, Admin=Ibu, Member=Anak)
--               Across ALL Financial RPCs (Accounts, Ledger, Budgets, Goals, Bills, Debts)
-- ==============================================================================
-- Rules enforced via public.can_manage_family_record(family_id, created_by):
--   - Owner (Bapak): Full access (create/edit/delete/use ALL accounts & records).
--   - Admin (Ibu)  : Can view ALL, create/edit/delete Admin's & Member's records/accounts;
--                    CANNOT edit/delete/spend from Owner's accounts or records.
--   - Member (Anak): Can create/edit/delete ONLY their OWN personal accounts & records;
--                    CANNOT view or touch Owner's or Admin's accounts or records.
-- ==============================================================================

-- ============================
-- A. ACCOUNTS RPCs (5 RPCs)
-- ============================

-- 1. create_account (Owner, Admin, DAN Member bisa membuat dompet pribadi di ruang aktif)
CREATE OR REPLACE FUNCTION public.create_account(
    p_family_id UUID,
    p_name TEXT,
    p_type TEXT,
    p_initial_balance BIGINT DEFAULT 0,
    p_institution TEXT DEFAULT NULL,
    p_color TEXT DEFAULT '#3B82F6'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_clean_inst TEXT;
    v_status TEXT;
    v_new_acc_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 60 THEN
        RAISE EXCEPTION 'INVALID_ACCOUNT_NAME: Must be between 1 and 60 characters' USING ERRCODE = '22000';
    END IF;

    IF p_type NOT IN ('bank', 'ewallet', 'cash', 'investment', 'other') THEN
        RAISE EXCEPTION 'INVALID_ACCOUNT_TYPE' USING ERRCODE = '22023';
    END IF;

    IF p_initial_balance IS NULL OR p_initial_balance < 0 THEN
        RAISE EXCEPTION 'INVALID_INITIAL_BALANCE: Must be >= 0' USING ERRCODE = '22023';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
    END IF;

    v_clean_inst := NULLIF(pg_catalog.btrim(COALESCE(p_institution, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_status
    FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.accounts (
        family_id, name, type, institution, initial_balance, current_balance,
        color, is_archived, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, v_clean_name, p_type, v_clean_inst, p_initial_balance, p_initial_balance,
        p_color, false, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_acc_id;

    RETURN pg_catalog.jsonb_build_object('status', 'ACCOUNT_CREATED', 'account_id', v_new_acc_id);
END;
$$;

-- 2. update_account (Owner semua; Admin milik Admin/Member; Member hanya milik sendiri)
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

    SELECT family_id INTO v_fam_id FROM public.accounts WHERE id = p_account_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT * INTO v_acc FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_acc.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengedit akun ini' USING ERRCODE = '42501';
    END IF;

    v_new_initial := COALESCE(p_initial_balance, v_acc.initial_balance);
    IF p_current_balance IS NOT NULL THEN
        v_new_current := p_current_balance;
    ELSIF p_initial_balance IS NOT NULL THEN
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

-- 3. archive_account
CREATE OR REPLACE FUNCTION public.archive_account(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_acc_owner UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.accounts WHERE id = p_account_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengarsipkan akun ini' USING ERRCODE = '42501';
    END IF;

    UPDATE public.accounts SET is_archived = true, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;
END;
$$;

-- 4. unarchive_account
CREATE OR REPLACE FUNCTION public.unarchive_account(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_acc_owner UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.accounts WHERE id = p_account_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengaktifkan akun ini' USING ERRCODE = '42501';
    END IF;

    UPDATE public.accounts SET is_archived = false, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;
END;
$$;

-- 5. delete_account (Enforces can_manage_family_record + full cross-module sync)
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
    v_acc_owner UUID;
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

    SELECT family_id INTO v_fam_id FROM public.accounts WHERE id = p_account_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    PERFORM 1 FROM public.accounts WHERE family_id = v_fam_id ORDER BY id ASC FOR UPDATE;

    SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk menghapus akun ini' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::INTEGER INTO v_tx_count
    FROM public.transactions
    WHERE family_id = v_fam_id AND (account_id = p_account_id OR destination_account_id = p_account_id);

    SELECT count(*)::INTEGER INTO v_bp_count
    FROM public.bill_payments
    WHERE family_id = v_fam_id AND account_id = p_account_id;

    SELECT count(*)::INTEGER INTO v_ds_count
    FROM public.debt_settlements
    WHERE family_id = v_fam_id AND account_id = p_account_id;

    IF (v_tx_count > 0 OR v_bp_count > 0 OR v_ds_count > 0) AND NOT COALESCE(p_delete_linked_data, FALSE) THEN
        RAISE EXCEPTION 'ACCOUNT_HAS_LINKED_RECORDS: Akun masih terhubung dengan % transaksi, % pembayaran tagihan, dan % pelunasan hutang/piutang.',
            v_tx_count, v_bp_count, v_ds_count USING ERRCODE = 'P0005';
    END IF;

    FOR v_bp IN
        SELECT id, bill_id, amount FROM public.bill_payments
        WHERE family_id = v_fam_id AND account_id = p_account_id FOR UPDATE
    LOOP
        SELECT * INTO v_bill FROM public.bills WHERE id = v_bp.bill_id AND family_id = v_fam_id FOR UPDATE;
        IF FOUND THEN
            v_new_bill_paid := GREATEST(0, v_bill.paid_amount - v_bp.amount);
            v_new_bill_status := CASE WHEN v_new_bill_paid <= 0 THEN 'unpaid' WHEN v_new_bill_paid < v_bill.amount THEN 'partially_paid' ELSE 'paid' END;
            UPDATE public.bills
            SET paid_amount = v_new_bill_paid, status = v_new_bill_status,
                paid_at = CASE WHEN v_new_bill_status = 'paid' THEN paid_at ELSE NULL END,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_bill.id;
        END IF;
        DELETE FROM public.bill_payments WHERE id = v_bp.id;
        v_reverted_bp_count := v_reverted_bp_count + 1;
    END LOOP;

    FOR v_ds IN
        SELECT id, debt_id, principal_amount FROM public.debt_settlements
        WHERE family_id = v_fam_id AND account_id = p_account_id FOR UPDATE
    LOOP
        SELECT * INTO v_debt FROM public.debts WHERE id = v_ds.debt_id AND family_id = v_fam_id FOR UPDATE;
        IF FOUND THEN
            v_new_debt_settled := GREATEST(0, v_debt.settled_amount - v_ds.principal_amount);
            v_new_debt_status := CASE WHEN v_new_debt_settled <= 0 THEN 'open' WHEN v_new_debt_settled < v_debt.principal_amount THEN 'partially_settled' ELSE 'settled' END;
            UPDATE public.debts
            SET settled_amount = v_new_debt_settled, status = v_new_debt_status,
                settled_at = CASE WHEN v_new_debt_status = 'settled' THEN settled_at ELSE NULL END,
                updated_at = pg_catalog.clock_timestamp()
            WHERE id = v_debt.id;
        END IF;
        DELETE FROM public.debt_settlements WHERE id = v_ds.id;
        v_reverted_ds_count := v_reverted_ds_count + 1;
    END LOOP;

    SELECT array_agg(DISTINCT transfer_group_id) INTO v_group_ids
    FROM public.transactions
    WHERE family_id = v_fam_id AND transfer_group_id IS NOT NULL
      AND (account_id = p_account_id OR destination_account_id = p_account_id);

    FOR v_tx IN
        SELECT id, account_id, destination_account_id, type, amount
        FROM public.transactions
        WHERE family_id = v_fam_id
          AND (account_id = p_account_id OR destination_account_id = p_account_id OR (v_group_ids IS NOT NULL AND transfer_group_id = ANY(v_group_ids)))
        FOR UPDATE
    LOOP
        IF v_tx.type = 'transfer' THEN
            IF v_tx.account_id = p_account_id AND v_tx.destination_account_id IS NOT NULL AND v_tx.destination_account_id <> p_account_id THEN
                UPDATE public.accounts SET current_balance = current_balance - v_tx.amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_tx.destination_account_id;
            ELSIF v_tx.destination_account_id = p_account_id AND v_tx.account_id <> p_account_id THEN
                UPDATE public.accounts SET current_balance = current_balance + v_tx.amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_tx.account_id;
            END IF;
        ELSIF v_tx.account_id <> p_account_id THEN
            v_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
            UPDATE public.accounts SET current_balance = current_balance - v_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_tx.account_id;
        END IF;
        v_deleted_tx_count := v_deleted_tx_count + 1;
    END LOOP;

    DELETE FROM public.transactions
    WHERE family_id = v_fam_id
      AND (account_id = p_account_id OR destination_account_id = p_account_id OR (v_group_ids IS NOT NULL AND transfer_group_id = ANY(v_group_ids)));

    UPDATE public.savings_goals SET linked_account_id = NULL, updated_at = pg_catalog.clock_timestamp() WHERE family_id = v_fam_id AND linked_account_id = p_account_id;
    UPDATE public.bills SET default_account_id = NULL, updated_at = pg_catalog.clock_timestamp() WHERE family_id = v_fam_id AND default_account_id = p_account_id;
    UPDATE public.debts SET disbursement_account_id = NULL, record_cash_movement = FALSE, updated_at = pg_catalog.clock_timestamp() WHERE family_id = v_fam_id AND disbursement_account_id = p_account_id;

    DELETE FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'ACCOUNT_DELETED',
        'account_id', p_account_id,
        'deleted_transactions', v_deleted_tx_count,
        'reverted_bill_payments', v_reverted_bp_count,
        'reverted_debt_settlements', v_reverted_ds_count
    );
END;
$$;

-- ============================
-- B. TRANSACTIONS & TRANSFERS RPCs (4 RPCs)
-- ============================

-- 6. create_transaction (harus memiliki hak kelola atas akun yang dipakai)
CREATE OR REPLACE FUNCTION public.create_transaction(
    p_family_id UUID,
    p_account_id UUID,
    p_category_id UUID,
    p_type TEXT,
    p_amount BIGINT,
    p_transaction_date DATE,
    p_description TEXT,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_fam_status TEXT;
    v_acc_archived BOOLEAN;
    v_acc_owner UUID;
    v_cat_type TEXT;
    v_cat_archived BOOLEAN;
    v_delta BIGINT;
    v_new_tx_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION 'INVALID_TRANSACTION_TYPE' USING ERRCODE = '22023';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN
        RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000';
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT is_archived, created_by INTO v_acc_archived, v_acc_owner
    FROM public.accounts WHERE id = p_account_id AND family_id = p_family_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_acc_archived THEN
        RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;
    IF NOT public.can_manage_family_record(p_family_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mencatat transaksi pada akun ini' USING ERRCODE = '42501';
    END IF;

    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories WHERE id = p_category_id AND family_id = p_family_id;
    IF NOT FOUND OR v_cat_archived OR v_cat_type <> p_type THEN
        RAISE EXCEPTION 'INVALID_CATEGORY' USING ERRCODE = '22023';
    END IF;

    v_delta := CASE WHEN p_type = 'income' THEN p_amount ELSE -p_amount END;

    UPDATE public.accounts
    SET current_balance = current_balance + v_delta, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;

    INSERT INTO public.transactions (
        family_id, account_id, destination_account_id, category_id, type,
        amount, transaction_date, description, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_account_id, NULL, p_category_id, p_type,
        p_amount, p_transaction_date, v_clean_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_tx_id;

    RETURN pg_catalog.jsonb_build_object('status', 'TRANSACTION_CREATED', 'transaction_id', v_new_tx_id);
END;
$$;

-- 7. create_transfer (harus memiliki hak kelola atas kedua akun)
CREATE OR REPLACE FUNCTION public.create_transfer(
    p_family_id UUID,
    p_from_account_id UUID,
    p_to_account_id UUID,
    p_amount BIGINT,
    p_transaction_date DATE,
    p_description TEXT DEFAULT 'Transfer Antar Akun',
    p_notes TEXT DEFAULT NULL,
    p_admin_fee BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_fam_status TEXT;
    v_from_archived BOOLEAN;
    v_from_owner UUID;
    v_to_archived BOOLEAN;
    v_to_owner UUID;
    v_group_id UUID;
    v_transfer_id UUID;
    v_fee_tx_id UUID;
    v_fee_cat_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_from_account_id = p_to_account_id THEN
        RAISE EXCEPTION 'SAME_ACCOUNT_TRANSFER' USING ERRCODE = '22023';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;
    IF p_admin_fee IS NULL OR p_admin_fee < 0 THEN
        RAISE EXCEPTION 'INVALID_ADMIN_FEE' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := COALESCE(NULLIF(pg_catalog.btrim(p_description), ''), 'Transfer Antar Akun');
    IF char_length(v_clean_desc) > 150 THEN
        v_clean_desc := pg_catalog.substr(v_clean_desc, 1, 150);
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    PERFORM 1 FROM public.accounts
    WHERE family_id = p_family_id AND id IN (p_from_account_id, p_to_account_id)
    ORDER BY id ASC FOR UPDATE;

    SELECT is_archived, created_by INTO v_from_archived, v_from_owner
    FROM public.accounts WHERE id = p_from_account_id AND family_id = p_family_id;
    IF NOT FOUND OR v_from_archived THEN
        RAISE EXCEPTION 'SOURCE_ACCOUNT_INVALID' USING ERRCODE = 'P0004';
    END IF;
    IF NOT public.can_manage_family_record(p_family_id, v_from_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Tidak diizinkan mentransfer dari akun sumber ini' USING ERRCODE = '42501';
    END IF;

    SELECT is_archived, created_by INTO v_to_archived, v_to_owner
    FROM public.accounts WHERE id = p_to_account_id AND family_id = p_family_id;
    IF NOT FOUND OR v_to_archived THEN
        RAISE EXCEPTION 'DESTINATION_ACCOUNT_INVALID' USING ERRCODE = 'P0004';
    END IF;
    IF NOT public.can_manage_family_record(p_family_id, v_to_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Tidak diizinkan mentransfer ke akun tujuan ini' USING ERRCODE = '42501';
    END IF;

    v_group_id := pg_catalog.gen_random_uuid();

    UPDATE public.accounts
    SET current_balance = current_balance - (p_amount + p_admin_fee), updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_from_account_id;

    UPDATE public.accounts
    SET current_balance = current_balance + p_amount, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_to_account_id;

    INSERT INTO public.transactions (
        family_id, account_id, destination_account_id, category_id, type,
        amount, transaction_date, description, notes, transfer_group_id,
        created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_from_account_id, p_to_account_id, NULL, 'transfer',
        p_amount, p_transaction_date, v_clean_desc, v_clean_notes, v_group_id,
        auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_transfer_id;

    IF p_admin_fee > 0 THEN
        SELECT id INTO v_fee_cat_id
        FROM public.categories
        WHERE family_id = p_family_id AND type = 'expense' AND is_archived = false AND lower(btrim(name)) = 'biaya admin bank'
        LIMIT 1;
        IF v_fee_cat_id IS NULL THEN
            SELECT id INTO v_fee_cat_id
            FROM public.categories
            WHERE family_id = p_family_id AND type = 'expense' AND is_archived = false
            ORDER BY is_system DESC, created_at ASC LIMIT 1;
        END IF;

        INSERT INTO public.transactions (
            family_id, account_id, destination_account_id, category_id, type,
            amount, transaction_date, description, notes, transfer_group_id,
            created_by, created_at, updated_at
        ) VALUES (
            p_family_id, p_from_account_id, NULL, v_fee_cat_id, 'expense',
            p_admin_fee, p_transaction_date, 'Biaya Admin: ' || v_clean_desc, v_clean_notes, v_group_id,
            auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
        ) RETURNING id INTO v_fee_tx_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'TRANSFER_CREATED',
        'transfer_id', v_transfer_id,
        'fee_transaction_id', v_fee_tx_id,
        'transfer_group_id', v_group_id
    );
END;
$$;

-- 8. update_transaction (Owner semua; Admin milik Admin/Member — BUKAN Owner; Member hanya sendiri)
CREATE OR REPLACE FUNCTION public.update_transaction(
    p_transaction_id UUID,
    p_account_id UUID,
    p_category_id UUID,
    p_amount BIGINT,
    p_transaction_date DATE,
    p_description TEXT,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_fam_id UUID;
    v_fam_status TEXT;
    v_tx RECORD;
    v_new_acc_archived BOOLEAN;
    v_new_acc_owner UUID;
    v_cat_type TEXT;
    v_old_delta BIGINT;
    v_new_delta BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN
        RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000';
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.transactions WHERE id = p_transaction_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT * INTO v_tx FROM public.transactions WHERE id = p_transaction_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_tx.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengedit transaksi ini' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.accounts
    WHERE family_id = v_fam_id
      AND id IN (v_tx.account_id, COALESCE(v_tx.destination_account_id, v_tx.account_id), COALESCE(p_account_id, v_tx.account_id))
    ORDER BY id ASC FOR UPDATE;

    IF v_tx.type = 'transfer' THEN
        UPDATE public.accounts
        SET current_balance = current_balance + v_tx.amount - p_amount, updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.account_id;

        UPDATE public.accounts
        SET current_balance = current_balance - v_tx.amount + p_amount, updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.destination_account_id;

        UPDATE public.transactions
        SET amount = p_amount, transaction_date = p_transaction_date,
            description = v_clean_desc, notes = v_clean_notes, updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_transaction_id;
    ELSE
        SELECT is_archived, created_by INTO v_new_acc_archived, v_new_acc_owner
        FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
        IF v_new_acc_archived AND p_account_id <> v_tx.account_id THEN
            RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
        END IF;
        IF NOT public.can_manage_family_record(v_fam_id, v_new_acc_owner) THEN
            RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin memindahkan transaksi ke akun ini' USING ERRCODE = '42501';
        END IF;

        SELECT type INTO v_cat_type FROM public.categories WHERE id = p_category_id AND family_id = v_fam_id;
        IF NOT FOUND OR v_cat_type <> v_tx.type THEN
            RAISE EXCEPTION 'CATEGORY_TYPE_MISMATCH' USING ERRCODE = '22023';
        END IF;

        v_old_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
        v_new_delta := CASE WHEN v_tx.type = 'income' THEN p_amount ELSE -p_amount END;

        UPDATE public.accounts SET current_balance = current_balance - v_old_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_tx.account_id;
        UPDATE public.accounts SET current_balance = current_balance + v_new_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;

        UPDATE public.transactions
        SET account_id = p_account_id, category_id = p_category_id, amount = p_amount,
            transaction_date = p_transaction_date, description = v_clean_desc, notes = v_clean_notes,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_transaction_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object('status', 'TRANSACTION_UPDATED', 'transaction_id', p_transaction_id);
END;
$$;

-- 9. delete_transaction
CREATE OR REPLACE FUNCTION public.delete_transaction(p_transaction_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_tx RECORD;
    v_leg RECORD;
    v_delta BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.transactions WHERE id = p_transaction_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT * INTO v_tx FROM public.transactions WHERE id = p_transaction_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_tx.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk menghapus transaksi ini' USING ERRCODE = '42501';
    END IF;

    IF v_tx.transfer_group_id IS NOT NULL THEN
        PERFORM 1 FROM public.transactions
        WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id ORDER BY id ASC FOR UPDATE;

        PERFORM 1 FROM public.accounts
        WHERE family_id = v_fam_id
          AND id IN (
              SELECT account_id FROM public.transactions WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id
              UNION
              SELECT destination_account_id FROM public.transactions WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id AND destination_account_id IS NOT NULL
          )
        ORDER BY id ASC FOR UPDATE;

        FOR v_leg IN (
            SELECT * FROM public.transactions WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id ORDER BY id ASC
        ) LOOP
            IF v_leg.type = 'transfer' THEN
                UPDATE public.accounts SET current_balance = current_balance + v_leg.amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_leg.account_id;
                UPDATE public.accounts SET current_balance = current_balance - v_leg.amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_leg.destination_account_id;
            ELSE
                v_delta := CASE WHEN v_leg.type = 'income' THEN v_leg.amount ELSE -v_leg.amount END;
                UPDATE public.accounts SET current_balance = current_balance - v_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_leg.account_id;
            END IF;
        END LOOP;

        DELETE FROM public.transactions WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id;
    ELSE
        PERFORM 1 FROM public.accounts WHERE id = v_tx.account_id AND family_id = v_fam_id FOR UPDATE;
        v_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
        UPDATE public.accounts SET current_balance = current_balance - v_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_tx.account_id;
        DELETE FROM public.transactions WHERE id = p_transaction_id;
    END IF;
END;
$$;

-- ============================
-- C. BUDGETS RPCs (4 RPCs)
-- ============================

-- 10. upsert_budget (Owner, Admin, DAN Member bisa membuat anggaran pribadinya)
CREATE OR REPLACE FUNCTION public.upsert_budget(
    p_family_id UUID,
    p_category_id UUID,
    p_period_month TEXT,
    p_limit_amount BIGINT,
    p_alert_threshold_pct INTEGER DEFAULT 80,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_status TEXT;
    v_cat_type TEXT;
    v_cat_archived BOOLEAN;
    v_clean_notes TEXT;
    v_budget_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_period_month IS NULL OR p_period_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'INVALID_PERIOD_MONTH' USING ERRCODE = '22000';
    END IF;
    IF p_limit_amount IS NULL OR p_limit_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_LIMIT_AMOUNT' USING ERRCODE = '22023';
    END IF;
    IF p_alert_threshold_pct IS NULL OR p_alert_threshold_pct < 50 OR p_alert_threshold_pct > 100 THEN
        RAISE EXCEPTION 'INVALID_ALERT_THRESHOLD' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories WHERE id = p_category_id AND family_id = p_family_id;
    IF NOT FOUND OR v_cat_archived OR v_cat_type <> 'expense' THEN
        RAISE EXCEPTION 'INVALID_BUDGET_CATEGORY' USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_budget_id
    FROM public.budgets
    WHERE family_id = p_family_id
      AND created_by = auth.uid()
      AND category_id = p_category_id
      AND period_month = p_period_month
    FOR UPDATE;

    IF FOUND THEN
        UPDATE public.budgets
        SET limit_amount = p_limit_amount,
            alert_threshold_pct = p_alert_threshold_pct,
            notes = v_clean_notes,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_budget_id;
    ELSE
        INSERT INTO public.budgets (
            family_id, category_id, period_month, limit_amount, alert_threshold_pct,
            notes, created_by, created_at, updated_at
        ) VALUES (
            p_family_id, p_category_id, p_period_month, p_limit_amount, p_alert_threshold_pct,
            v_clean_notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
        ) RETURNING id INTO v_budget_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object('status', 'BUDGET_SAVED', 'budget_id', v_budget_id);
END;
$$;

-- 11. update_budget
CREATE OR REPLACE FUNCTION public.update_budget(
    p_budget_id UUID,
    p_limit_amount BIGINT,
    p_alert_threshold_pct INTEGER DEFAULT 80,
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
    v_budget_owner UUID;
    v_clean_notes TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_limit_amount IS NULL OR p_limit_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_LIMIT_AMOUNT' USING ERRCODE = '22023';
    END IF;
    IF p_alert_threshold_pct IS NULL OR p_alert_threshold_pct < 50 OR p_alert_threshold_pct > 100 THEN
        RAISE EXCEPTION 'INVALID_ALERT_THRESHOLD' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.budgets WHERE id = p_budget_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT created_by INTO v_budget_owner FROM public.budgets WHERE id = p_budget_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_budget_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengedit anggaran ini' USING ERRCODE = '42501';
    END IF;

    UPDATE public.budgets
    SET limit_amount = p_limit_amount, alert_threshold_pct = p_alert_threshold_pct,
        notes = v_clean_notes, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_budget_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BUDGET_UPDATED', 'budget_id', p_budget_id);
END;
$$;

-- 12. delete_budget
CREATE OR REPLACE FUNCTION public.delete_budget(p_budget_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
    v_budget_owner UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.budgets WHERE id = p_budget_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT created_by INTO v_budget_owner FROM public.budgets WHERE id = p_budget_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.can_manage_family_record(v_fam_id, v_budget_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk menghapus anggaran ini' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.budgets WHERE id = p_budget_id AND family_id = v_fam_id;
END;
$$;

-- 13. copy_budgets_from_month (Salin anggaran milik caller dari bulan lalu ke bulan target)
CREATE OR REPLACE FUNCTION public.copy_budgets_from_month(
    p_family_id UUID,
    p_source_month TEXT,
    p_target_month TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_status TEXT;
    v_copied_count INTEGER := 0;
    v_src RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;
    IF p_source_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR p_target_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'INVALID_PERIOD_MONTH' USING ERRCODE = '22000';
    END IF;
    IF p_source_month = p_target_month THEN
        RAISE EXCEPTION 'SAME_PERIOD_COPY' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    FOR v_src IN
        SELECT b.category_id, b.limit_amount, b.alert_threshold_pct, b.notes
        FROM public.budgets b
        JOIN public.categories c ON c.id = b.category_id AND c.family_id = b.family_id
        WHERE b.family_id = p_family_id
          AND b.period_month = p_source_month
          AND b.created_by = auth.uid()
          AND c.type = 'expense'
          AND c.is_archived = false
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM public.budgets
            WHERE family_id = p_family_id
              AND created_by = auth.uid()
              AND category_id = v_src.category_id
              AND period_month = p_target_month
        ) THEN
            INSERT INTO public.budgets (
                family_id, category_id, period_month, limit_amount, alert_threshold_pct,
                notes, created_by, created_at, updated_at
            ) VALUES (
                p_family_id, v_src.category_id, p_target_month, v_src.limit_amount, v_src.alert_threshold_pct,
                v_src.notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
            );
            v_copied_count := v_copied_count + 1;
        END IF;
    END LOOP;

    RETURN pg_catalog.jsonb_build_object('status', 'BUDGETS_COPIED', 'copied_count', v_copied_count);
END;
$$;

-- ============================
-- D. SAVINGS GOALS RPCs (6 RPCs)
-- ============================

CREATE OR REPLACE FUNCTION public.create_savings_goal(
    p_family_id UUID, p_name TEXT, p_goal_type TEXT, p_target_amount BIGINT,
    p_target_date DATE DEFAULT NULL, p_priority TEXT DEFAULT 'medium',
    p_linked_account_id UUID DEFAULT NULL, p_color TEXT DEFAULT '#8B5CF6', p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_name TEXT; v_clean_notes TEXT; v_fam_status TEXT; v_acc_owner UUID; v_new_goal_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN RAISE EXCEPTION 'INVALID_GOAL_NAME' USING ERRCODE = '22000'; END IF;
    IF p_goal_type NOT IN ('purchase', 'emergency_fund', 'savings') THEN RAISE EXCEPTION 'INVALID_GOAL_TYPE' USING ERRCODE = '22023'; END IF;
    IF p_priority NOT IN ('low', 'medium', 'high') THEN RAISE EXCEPTION 'INVALID_PRIORITY' USING ERRCODE = '22023'; END IF;
    IF p_target_amount IS NULL OR p_target_amount <= 0 THEN RAISE EXCEPTION 'INVALID_TARGET_AMOUNT' USING ERRCODE = '22023'; END IF;
    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.family_members WHERE family_id = p_family_id AND user_id = auth.uid()) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    IF p_linked_account_id IS NOT NULL THEN
        SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_linked_account_id AND family_id = p_family_id AND is_archived = false;
        IF NOT FOUND OR NOT public.can_manage_family_record(p_family_id, v_acc_owner) THEN
            RAISE EXCEPTION 'LINKED_ACCOUNT_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
    END IF;

    INSERT INTO public.savings_goals (
        family_id, name, goal_type, priority, status, target_amount, allocated_amount,
        target_date, linked_account_id, color, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, v_clean_name, p_goal_type, p_priority, 'active', p_target_amount, 0,
        p_target_date, p_linked_account_id, p_color, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_goal_id;

    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_CREATED', 'goal_id', v_new_goal_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_savings_goal(
    p_goal_id UUID, p_name TEXT, p_goal_type TEXT, p_target_amount BIGINT,
    p_target_date DATE DEFAULT NULL, p_priority TEXT DEFAULT 'medium',
    p_linked_account_id UUID DEFAULT NULL, p_color TEXT DEFAULT '#8B5CF6', p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_name TEXT; v_clean_notes TEXT; v_fam_id UUID; v_fam_status TEXT; v_goal RECORD; v_acc_owner UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN RAISE EXCEPTION 'INVALID_GOAL_NAME' USING ERRCODE = '22000'; END IF;
    IF p_goal_type NOT IN ('purchase', 'emergency_fund', 'savings') THEN RAISE EXCEPTION 'INVALID_GOAL_TYPE' USING ERRCODE = '22023'; END IF;
    IF p_priority NOT IN ('low', 'medium', 'high') THEN RAISE EXCEPTION 'INVALID_PRIORITY' USING ERRCODE = '22023'; END IF;
    IF p_target_amount IS NULL OR p_target_amount <= 0 THEN RAISE EXCEPTION 'INVALID_TARGET_AMOUNT' USING ERRCODE = '22023'; END IF;
    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_goal.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengedit target ini' USING ERRCODE = '42501';
    END IF;

    IF p_linked_account_id IS NOT NULL THEN
        SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_linked_account_id AND family_id = v_fam_id AND is_archived = false;
        IF NOT FOUND OR NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
            RAISE EXCEPTION 'LINKED_ACCOUNT_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
    END IF;

    UPDATE public.savings_goals
    SET name = v_clean_name, goal_type = p_goal_type, target_amount = p_target_amount,
        target_date = p_target_date, priority = p_priority, linked_account_id = p_linked_account_id,
        color = p_color, notes = v_clean_notes, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_goal_id;

    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_UPDATED', 'goal_id', p_goal_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_goal_allocation(
    p_goal_id UUID, p_direction TEXT, p_amount BIGINT, p_allocation_date DATE, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_goal RECORD; v_next_allocated BIGINT; v_clean_notes TEXT; v_alloc_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    IF p_direction NOT IN ('allocate', 'release') THEN RAISE EXCEPTION 'INVALID_DIRECTION' USING ERRCODE = '22023'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_goal.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mengubah alokasi target ini' USING ERRCODE = '42501';
    END IF;
    IF v_goal.status <> 'active' THEN RAISE EXCEPTION 'GOAL_NOT_ACTIVE' USING ERRCODE = 'P0004'; END IF;

    IF p_direction = 'allocate' THEN
        v_next_allocated := v_goal.allocated_amount + p_amount;
    ELSE
        v_next_allocated := v_goal.allocated_amount - p_amount;
        IF v_next_allocated < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_ALLOCATION' USING ERRCODE = 'P0005'; END IF;
    END IF;

    UPDATE public.savings_goals SET allocated_amount = v_next_allocated, updated_at = pg_catalog.clock_timestamp() WHERE id = p_goal_id;
    INSERT INTO public.goal_allocations (family_id, goal_id, direction, amount, allocation_date, notes, created_by, created_at)
    VALUES (v_fam_id, p_goal_id, p_direction, p_amount, p_allocation_date, v_clean_notes, auth.uid(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_alloc_id;

    RETURN pg_catalog.jsonb_build_object('status', 'ALLOCATION_RECORDED', 'allocation_id', v_alloc_id, 'allocated_amount', v_next_allocated);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_savings_goal(p_goal_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_goal RECORD;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_goal.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_goal.status <> 'active' THEN RAISE EXCEPTION 'GOAL_NOT_ACTIVE' USING ERRCODE = 'P0004'; END IF;

    UPDATE public.savings_goals SET status = 'completed', completed_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp() WHERE id = p_goal_id;
    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_COMPLETED', 'goal_id', p_goal_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.realize_goal_purchase(
    p_goal_id UUID, p_account_id UUID, p_category_id UUID, p_amount BIGINT,
    p_transaction_date DATE, p_description TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_goal RECORD; v_acc_archived BOOLEAN; v_acc_owner UUID;
    v_cat_type TEXT; v_cat_archived BOOLEAN; v_clean_desc TEXT; v_clean_notes TEXT; v_new_tx_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_goal.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin merealisasikan target ini' USING ERRCODE = '42501';
    END IF;
    IF v_goal.status <> 'active' THEN RAISE EXCEPTION 'GOAL_NOT_ACTIVE' USING ERRCODE = 'P0004'; END IF;

    SELECT is_archived, created_by INTO v_acc_archived, v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_acc_archived THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE = 'P0004'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menggunakan akun ini' USING ERRCODE = '42501';
    END IF;

    SELECT type, is_archived INTO v_cat_type, v_cat_archived FROM public.categories WHERE id = p_category_id AND family_id = v_fam_id;
    IF NOT FOUND OR v_cat_archived OR v_cat_type <> 'expense' THEN RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023'; END IF;

    v_clean_desc := pg_catalog.substr(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''), 'Realisasi: ' || v_goal.name), 1, 150);
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    UPDATE public.accounts SET current_balance = current_balance - p_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;
    INSERT INTO public.transactions (family_id, account_id, destination_account_id, category_id, type, amount, transaction_date, description, notes, created_by, created_at, updated_at)
    VALUES (v_fam_id, p_account_id, NULL, p_category_id, 'expense', p_amount, p_transaction_date, v_clean_desc, v_clean_notes, COALESCE(v_goal.created_by, auth.uid()), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_tx_id;

    UPDATE public.savings_goals SET status = 'completed', realized_transaction_id = v_new_tx_id, completed_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp() WHERE id = p_goal_id;
    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_REALIZED', 'goal_id', p_goal_id, 'transaction_id', v_new_tx_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_savings_goal(p_goal_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_goal RECORD;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_goal.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk menghapus target ini' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id;
END;
$$;

-- ============================
-- E. BILLS RPCs (4 RPCs)
-- ============================

CREATE OR REPLACE FUNCTION public.create_bill(
    p_family_id UUID, p_name TEXT, p_category_id UUID, p_amount BIGINT, p_due_date DATE,
    p_frequency TEXT DEFAULT 'monthly', p_auto_generate_next BOOLEAN DEFAULT TRUE,
    p_default_account_id UUID DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_name TEXT; v_clean_notes TEXT; v_fam_status TEXT; v_cat_type TEXT; v_cat_archived BOOLEAN; v_acc_owner UUID; v_new_bill_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN RAISE EXCEPTION 'INVALID_BILL_NAME' USING ERRCODE = '22000'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;
    IF p_frequency NOT IN ('once', 'monthly', 'quarterly', 'yearly') THEN RAISE EXCEPTION 'INVALID_FREQUENCY' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.family_members WHERE family_id = p_family_id AND user_id = auth.uid()) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT type, is_archived INTO v_cat_type, v_cat_archived FROM public.categories WHERE id = p_category_id AND family_id = p_family_id;
    IF NOT FOUND OR v_cat_archived OR v_cat_type <> 'expense' THEN RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023'; END IF;

    IF p_default_account_id IS NOT NULL THEN
        SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_default_account_id AND family_id = p_family_id AND is_archived = false;
        IF NOT FOUND OR NOT public.can_manage_family_record(p_family_id, v_acc_owner) THEN
            RAISE EXCEPTION 'DEFAULT_ACCOUNT_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
    END IF;

    INSERT INTO public.bills (
        family_id, category_id, default_account_id, name, amount, paid_amount,
        due_date, frequency, auto_generate_next, status, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_category_id, p_default_account_id, v_clean_name, p_amount, 0,
        p_due_date, p_frequency, COALESCE(p_auto_generate_next, true), 'unpaid',
        v_clean_notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_bill_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BILL_CREATED', 'bill_id', v_new_bill_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_bill(
    p_bill_id UUID, p_name TEXT, p_category_id UUID, p_amount BIGINT, p_due_date DATE,
    p_frequency TEXT DEFAULT 'monthly', p_auto_generate_next BOOLEAN DEFAULT TRUE,
    p_default_account_id UUID DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_name TEXT; v_clean_notes TEXT; v_fam_id UUID; v_fam_status TEXT; v_bill RECORD; v_cat_type TEXT; v_acc_owner UUID; v_next_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN RAISE EXCEPTION 'INVALID_BILL_NAME' USING ERRCODE = '22000'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;
    IF p_frequency NOT IN ('once', 'monthly', 'quarterly', 'yearly') THEN RAISE EXCEPTION 'INVALID_FREQUENCY' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_bill.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk mengedit tagihan ini' USING ERRCODE = '42501';
    END IF;
    IF p_amount < v_bill.paid_amount THEN RAISE EXCEPTION 'AMOUNT_BELOW_PAID' USING ERRCODE = 'P0005'; END IF;

    SELECT type INTO v_cat_type FROM public.categories WHERE id = p_category_id AND family_id = v_fam_id;
    IF NOT FOUND OR v_cat_type <> 'expense' THEN RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023'; END IF;

    IF p_default_account_id IS NOT NULL THEN
        SELECT created_by INTO v_acc_owner FROM public.accounts WHERE id = p_default_account_id AND family_id = v_fam_id AND is_archived = false;
        IF NOT FOUND OR NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
            RAISE EXCEPTION 'DEFAULT_ACCOUNT_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
    END IF;

    v_next_status := CASE WHEN v_bill.paid_amount = 0 THEN 'unpaid' WHEN v_bill.paid_amount >= p_amount THEN 'paid' ELSE 'partially_paid' END;

    UPDATE public.bills
    SET name = v_clean_name, category_id = p_category_id, default_account_id = p_default_account_id,
        amount = p_amount, due_date = p_due_date, frequency = p_frequency,
        auto_generate_next = COALESCE(p_auto_generate_next, true), status = v_next_status,
        paid_at = CASE WHEN v_next_status = 'paid' THEN COALESCE(v_bill.paid_at, pg_catalog.clock_timestamp()) ELSE NULL END,
        notes = v_clean_notes, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_bill_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BILL_UPDATED', 'bill_id', p_bill_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_bill(
    p_bill_id UUID, p_account_id UUID, p_amount BIGINT, p_payment_date DATE, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_bill RECORD; v_acc_archived BOOLEAN; v_acc_owner UUID;
    v_remaining BIGINT; v_new_paid BIGINT; v_new_status TEXT; v_clean_notes TEXT;
    v_tx_desc TEXT; v_new_tx_id UUID; v_new_payment_id UUID; v_next_due_date DATE; v_next_bill_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_bill.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin membayar tagihan ini' USING ERRCODE = '42501';
    END IF;
    IF v_bill.status = 'paid' THEN RAISE EXCEPTION 'BILL_ALREADY_PAID' USING ERRCODE = 'P0005'; END IF;

    v_remaining := v_bill.amount - v_bill.paid_amount;
    IF p_amount > v_remaining THEN RAISE EXCEPTION 'OVERPAYMENT_NOT_ALLOWED' USING ERRCODE = 'P0005'; END IF;

    SELECT is_archived, created_by INTO v_acc_archived, v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_acc_archived THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE = 'P0004'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menggunakan akun pembayaran ini' USING ERRCODE = '42501';
    END IF;

    UPDATE public.accounts SET current_balance = current_balance - p_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;

    v_tx_desc := pg_catalog.substr('Bayar Tagihan: ' || v_bill.name, 1, 150);
    INSERT INTO public.transactions (family_id, account_id, destination_account_id, category_id, type, amount, transaction_date, description, notes, created_by, created_at, updated_at)
    VALUES (v_fam_id, p_account_id, NULL, v_bill.category_id, 'expense', p_amount, p_payment_date, v_tx_desc, v_clean_notes, COALESCE(v_bill.created_by, auth.uid()), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_tx_id;

    INSERT INTO public.bill_payments (family_id, bill_id, account_id, transaction_id, amount, payment_date, notes, created_by, created_at)
    VALUES (v_fam_id, p_bill_id, p_account_id, v_new_tx_id, p_amount, p_payment_date, v_clean_notes, COALESCE(v_bill.created_by, auth.uid()), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_payment_id;

    v_new_paid := v_bill.paid_amount + p_amount;
    v_new_status := CASE WHEN v_new_paid >= v_bill.amount THEN 'paid' ELSE 'partially_paid' END;

    IF v_new_status = 'paid' AND v_bill.frequency <> 'once' AND v_bill.auto_generate_next IS TRUE AND v_bill.next_generated_bill_id IS NULL THEN
        v_next_due_date := CASE v_bill.frequency
            WHEN 'monthly' THEN (v_bill.due_date + INTERVAL '1 month')::DATE
            WHEN 'quarterly' THEN (v_bill.due_date + INTERVAL '3 months')::DATE
            ELSE (v_bill.due_date + INTERVAL '1 year')::DATE
        END;
        INSERT INTO public.bills (family_id, category_id, default_account_id, name, amount, paid_amount, due_date, frequency, auto_generate_next, status, notes, created_by, created_at, updated_at)
        VALUES (v_fam_id, v_bill.category_id, v_bill.default_account_id, v_bill.name, v_bill.amount, 0, v_next_due_date, v_bill.frequency, true, 'unpaid', v_bill.notes, COALESCE(v_bill.created_by, auth.uid()), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
        RETURNING id INTO v_next_bill_id;
    END IF;

    UPDATE public.bills
    SET paid_amount = v_new_paid, status = v_new_status,
        paid_at = CASE WHEN v_new_status = 'paid' THEN pg_catalog.clock_timestamp() ELSE NULL END,
        next_generated_bill_id = COALESCE(v_next_bill_id, next_generated_bill_id),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_bill_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', CASE WHEN v_new_status = 'paid' THEN 'BILL_PAID' ELSE 'BILL_PARTIALLY_PAID' END,
        'payment_id', v_new_payment_id, 'transaction_id', v_new_tx_id, 'next_bill_id', v_next_bill_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_bill(p_bill_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_bill RECORD;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_bill.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menghapus tagihan ini' USING ERRCODE = '42501';
    END IF;
    IF v_bill.paid_amount > 0 THEN RAISE EXCEPTION 'CANNOT_DELETE_PAID_BILL' USING ERRCODE = 'P0005'; END IF;

    DELETE FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id;
END;
$$;

-- ============================
-- F. DEBTS & SETTLEMENTS RPCs (5 RPCs)
-- ============================

CREATE OR REPLACE FUNCTION public.create_debt(
    p_family_id UUID, p_type TEXT, p_counterparty_name TEXT, p_principal_amount BIGINT,
    p_description TEXT, p_loan_date DATE DEFAULT CURRENT_DATE, p_due_date DATE DEFAULT NULL,
    p_record_cash_movement BOOLEAN DEFAULT FALSE, p_disbursement_account_id UUID DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_party TEXT; v_clean_desc TEXT; v_clean_notes TEXT; v_loan_date DATE;
    v_fam_status TEXT; v_acc_archived BOOLEAN; v_acc_owner UUID; v_new_debt_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    IF p_type NOT IN ('payable', 'receivable') THEN RAISE EXCEPTION 'INVALID_DEBT_TYPE' USING ERRCODE = '22023'; END IF;
    v_clean_party := pg_catalog.btrim(p_counterparty_name);
    IF char_length(v_clean_party) < 1 OR char_length(v_clean_party) > 100 THEN RAISE EXCEPTION 'INVALID_COUNTERPARTY_NAME' USING ERRCODE = '22000'; END IF;
    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000'; END IF;
    IF p_principal_amount IS NULL OR p_principal_amount <= 0 THEN RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023'; END IF;
    IF COALESCE(p_record_cash_movement, false) IS TRUE AND p_disbursement_account_id IS NULL THEN RAISE EXCEPTION 'DISBURSEMENT_ACCOUNT_REQUIRED' USING ERRCODE = '22023'; END IF;
    v_loan_date := COALESCE(p_loan_date, CURRENT_DATE);
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = p_family_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.family_members WHERE family_id = p_family_id AND user_id = auth.uid()) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    IF COALESCE(p_record_cash_movement, false) IS TRUE THEN
        SELECT is_archived, created_by INTO v_acc_archived, v_acc_owner
        FROM public.accounts WHERE id = p_disbursement_account_id AND family_id = p_family_id FOR UPDATE;
        IF NOT FOUND OR v_acc_archived THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE = 'P0004'; END IF;
        IF NOT public.can_manage_family_record(p_family_id, v_acc_owner) THEN
            RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menggunakan akun pencairan ini' USING ERRCODE = '42501';
        END IF;

        IF p_type = 'payable' THEN
            UPDATE public.accounts SET current_balance = current_balance + p_principal_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = p_disbursement_account_id;
        ELSE
            UPDATE public.accounts SET current_balance = current_balance - p_principal_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = p_disbursement_account_id;
        END IF;
    END IF;

    INSERT INTO public.debts (
        family_id, type, counterparty_name, principal_amount, settled_amount, loan_date, due_date,
        status, disbursement_account_id, record_cash_movement, description, notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_type, v_clean_party, p_principal_amount, 0, v_loan_date, p_due_date, 'open',
        CASE WHEN COALESCE(p_record_cash_movement, false) THEN p_disbursement_account_id ELSE NULL END,
        COALESCE(p_record_cash_movement, false), v_clean_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_debt_id;

    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_CREATED', 'debt_id', v_new_debt_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_debt(
    p_debt_id UUID, p_counterparty_name TEXT, p_description TEXT,
    p_principal_amount BIGINT DEFAULT NULL, p_loan_date DATE DEFAULT NULL,
    p_due_date DATE DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_clean_party TEXT; v_clean_desc TEXT; v_clean_notes TEXT; v_fam_id UUID; v_fam_status TEXT;
    v_debt RECORD; v_new_principal BIGINT; v_delta BIGINT; v_new_status TEXT; v_new_settled_at TIMESTAMPTZ;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    v_clean_party := pg_catalog.btrim(p_counterparty_name);
    IF char_length(v_clean_party) < 1 OR char_length(v_clean_party) > 100 THEN RAISE EXCEPTION 'INVALID_COUNTERPARTY_NAME' USING ERRCODE = '22000'; END IF;
    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN RAISE EXCEPTION 'INVALID_DESCRIPTION' USING ERRCODE = '22000'; END IF;
    IF p_principal_amount IS NOT NULL AND p_principal_amount <= 0 THEN RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_debt.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mengedit catatan hutang/piutang ini' USING ERRCODE = '42501';
    END IF;

    v_new_principal := COALESCE(p_principal_amount, v_debt.principal_amount);
    IF v_new_principal < v_debt.settled_amount THEN RAISE EXCEPTION 'PRINCIPAL_BELOW_SETTLED' USING ERRCODE = 'P0005'; END IF;
    v_delta := v_new_principal - v_debt.principal_amount;

    IF v_delta <> 0 AND v_debt.record_cash_movement IS TRUE AND v_debt.disbursement_account_id IS NOT NULL THEN
        PERFORM 1 FROM public.accounts WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id FOR UPDATE;
        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts SET current_balance = current_balance + v_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_debt.disbursement_account_id;
        ELSE
            UPDATE public.accounts SET current_balance = current_balance - v_delta, updated_at = pg_catalog.clock_timestamp() WHERE id = v_debt.disbursement_account_id;
        END IF;
    END IF;

    IF v_debt.settled_amount >= v_new_principal THEN
        v_new_status := 'settled'; v_new_settled_at := COALESCE(v_debt.settled_at, pg_catalog.clock_timestamp());
    ELSIF v_debt.settled_amount > 0 THEN
        v_new_status := 'partially_settled'; v_new_settled_at := NULL;
    ELSE
        v_new_status := 'open'; v_new_settled_at := NULL;
    END IF;

    UPDATE public.debts
    SET counterparty_name = v_clean_party, description = v_clean_desc, principal_amount = v_new_principal,
        loan_date = COALESCE(p_loan_date, v_debt.loan_date), due_date = p_due_date,
        status = v_new_status, settled_at = v_new_settled_at, notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_debt_id;

    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_UPDATED', 'debt_id', p_debt_id, 'principal_amount', v_new_principal, 'debt_status', v_new_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_debt_settlement(
    p_debt_id UUID, p_account_id UUID, p_principal_amount BIGINT,
    p_interest_fee_amount BIGINT DEFAULT 0, p_settlement_date DATE DEFAULT CURRENT_DATE, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_debt RECORD; v_acc_archived BOOLEAN; v_acc_owner UUID;
    v_remaining BIGINT; v_interest BIGINT; v_total_cash BIGINT; v_new_settled BIGINT; v_new_status TEXT;
    v_clean_notes TEXT; v_interest_cat_id UUID; v_interest_tx_id UUID; v_settlement_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    IF p_principal_amount IS NULL OR p_principal_amount <= 0 THEN RAISE EXCEPTION 'INVALID_PRINCIPAL_AMOUNT' USING ERRCODE = '22023'; END IF;
    v_interest := COALESCE(p_interest_fee_amount, 0);
    IF v_interest < 0 THEN RAISE EXCEPTION 'INVALID_INTEREST_AMOUNT' USING ERRCODE = '22023'; END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_debt.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mencatat pelunasan pada catatan ini' USING ERRCODE = '42501';
    END IF;
    IF v_debt.status = 'settled' THEN RAISE EXCEPTION 'DEBT_ALREADY_SETTLED' USING ERRCODE = 'P0005'; END IF;

    v_remaining := v_debt.principal_amount - v_debt.settled_amount;
    IF p_principal_amount > v_remaining THEN RAISE EXCEPTION 'OVERPAYMENT_NOT_ALLOWED' USING ERRCODE = 'P0005'; END IF;

    SELECT is_archived, created_by INTO v_acc_archived, v_acc_owner FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_acc_archived THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE = 'P0004'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_acc_owner) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menggunakan rekening ini' USING ERRCODE = '42501';
    END IF;

    v_total_cash := p_principal_amount + v_interest;
    IF v_debt.type = 'payable' THEN
        UPDATE public.accounts SET current_balance = current_balance - v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;
    ELSE
        UPDATE public.accounts SET current_balance = current_balance + v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = p_account_id;
    END IF;

    IF v_interest > 0 THEN
        IF v_debt.type = 'payable' THEN
            SELECT id INTO v_interest_cat_id FROM public.categories WHERE family_id = v_fam_id AND type = 'expense' AND is_archived = false
            ORDER BY CASE WHEN lower(btrim(name)) = 'biaya admin bank' THEN 0 WHEN lower(btrim(name)) = 'pengeluaran lainnya' THEN 1 ELSE 2 END LIMIT 1;

            INSERT INTO public.transactions (family_id, account_id, destination_account_id, category_id, type, amount, transaction_date, description, notes, created_by, created_at, updated_at)
            VALUES (v_fam_id, p_account_id, NULL, v_interest_cat_id, 'expense', v_interest, p_settlement_date, pg_catalog.substr('Bunga/Biaya Hutang: ' || v_debt.counterparty_name, 1, 150), v_clean_notes, COALESCE(v_debt.created_by, auth.uid()), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
            RETURNING id INTO v_interest_tx_id;
        ELSE
            SELECT id INTO v_interest_cat_id FROM public.categories WHERE family_id = v_fam_id AND type = 'income' AND is_archived = false
            ORDER BY CASE WHEN lower(btrim(name)) = 'investasi' THEN 0 WHEN lower(btrim(name)) = 'pemasukan lainnya' THEN 1 ELSE 2 END LIMIT 1;

            INSERT INTO public.transactions (family_id, account_id, destination_account_id, category_id, type, amount, transaction_date, description, notes, created_by, created_at, updated_at)
            VALUES (v_fam_id, p_account_id, NULL, v_interest_cat_id, 'income', v_interest, p_settlement_date, pg_catalog.substr('Bunga/Bagi Hasil Piutang: ' || v_debt.counterparty_name, 1, 150), v_clean_notes, COALESCE(v_debt.created_by, auth.uid()), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
            RETURNING id INTO v_interest_tx_id;
        END IF;
    END IF;

    INSERT INTO public.debt_settlements (family_id, debt_id, account_id, principal_amount, interest_fee_amount, interest_transaction_id, settlement_date, notes, created_by, created_at)
    VALUES (v_fam_id, p_debt_id, p_account_id, p_principal_amount, v_interest, v_interest_tx_id, p_settlement_date, v_clean_notes, COALESCE(v_debt.created_by, auth.uid()), pg_catalog.clock_timestamp())
    RETURNING id INTO v_settlement_id;

    v_new_settled := v_debt.settled_amount + p_principal_amount;
    v_new_status := CASE WHEN v_new_settled >= v_debt.principal_amount THEN 'settled' ELSE 'partially_settled' END;

    UPDATE public.debts
    SET settled_amount = v_new_settled, status = v_new_status,
        settled_at = CASE WHEN v_new_status = 'settled' THEN pg_catalog.clock_timestamp() ELSE NULL END,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_debt_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', CASE WHEN v_new_status = 'settled' THEN 'DEBT_SETTLED' ELSE 'DEBT_PARTIALLY_SETTLED' END,
        'settlement_id', v_settlement_id, 'interest_transaction_id', v_interest_tx_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_debt(p_debt_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_debt RECORD; v_s RECORD;
    v_total_cash BIGINT; v_reverted_settlements INTEGER := 0; v_deleted_interest_txs INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    SELECT family_id INTO v_fam_id FROM public.debts WHERE id = p_debt_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    PERFORM 1 FROM public.accounts WHERE family_id = v_fam_id ORDER BY id ASC FOR UPDATE;
    SELECT * INTO v_debt FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEBT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.can_manage_family_record(v_fam_id, v_debt.created_by) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menghapus catatan hutang/piutang ini' USING ERRCODE = '42501';
    END IF;

    FOR v_s IN SELECT id, account_id, principal_amount, interest_fee_amount, interest_transaction_id FROM public.debt_settlements WHERE family_id = v_fam_id AND debt_id = p_debt_id FOR UPDATE
    LOOP
        v_total_cash := v_s.principal_amount + v_s.interest_fee_amount;
        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts SET current_balance = current_balance + v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = v_s.account_id AND family_id = v_fam_id;
        ELSE
            UPDATE public.accounts SET current_balance = current_balance - v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = v_s.account_id AND family_id = v_fam_id;
        END IF;
        IF v_s.interest_transaction_id IS NOT NULL THEN
            DELETE FROM public.transactions WHERE id = v_s.interest_transaction_id AND family_id = v_fam_id;
            v_deleted_interest_txs := v_deleted_interest_txs + 1;
        END IF;
        DELETE FROM public.debt_settlements WHERE id = v_s.id;
        v_reverted_settlements := v_reverted_settlements + 1;
    END LOOP;

    IF v_debt.record_cash_movement IS TRUE AND v_debt.disbursement_account_id IS NOT NULL THEN
        IF v_debt.type = 'payable' THEN
            UPDATE public.accounts SET current_balance = current_balance - v_debt.principal_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id;
        ELSE
            UPDATE public.accounts SET current_balance = current_balance + v_debt.principal_amount, updated_at = pg_catalog.clock_timestamp() WHERE id = v_debt.disbursement_account_id AND family_id = v_fam_id;
        END IF;
    END IF;

    DELETE FROM public.debts WHERE id = p_debt_id AND family_id = v_fam_id;
    RETURN pg_catalog.jsonb_build_object('status', 'DEBT_DELETED', 'debt_id', p_debt_id, 'reverted_settlements', v_reverted_settlements, 'deleted_interest_transactions', v_deleted_interest_txs);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_debt_settlement(p_settlement_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_fam_id UUID; v_fam_status TEXT; v_s RECORD; v_debt RECORD; v_total_cash BIGINT; v_new_settled BIGINT; v_new_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501'; END IF;
    SELECT family_id INTO v_fam_id FROM public.debt_settlements WHERE id = p_settlement_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint));
    SELECT lifecycle_status INTO v_fam_status FROM public.families WHERE id = v_fam_id FOR UPDATE;
    IF NOT FOUND OR v_fam_status <> 'active' THEN RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004'; END IF;

    SELECT * INTO v_s FROM public.debt_settlements WHERE id = p_settlement_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO v_debt FROM public.debts WHERE id = v_s.debt_id AND family_id = v_fam_id FOR UPDATE;

    IF NOT public.can_manage_family_record(v_fam_id, COALESCE(v_debt.created_by, v_s.created_by)) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin menghapus pelunasan ini' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.accounts WHERE id = v_s.account_id AND family_id = v_fam_id FOR UPDATE;
    v_total_cash := v_s.principal_amount + v_s.interest_fee_amount;

    IF v_debt.type = 'payable' THEN
        UPDATE public.accounts SET current_balance = current_balance + v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = v_s.account_id AND family_id = v_fam_id;
    ELSE
        UPDATE public.accounts SET current_balance = current_balance - v_total_cash, updated_at = pg_catalog.clock_timestamp() WHERE id = v_s.account_id AND family_id = v_fam_id;
    END IF;

    IF v_s.interest_transaction_id IS NOT NULL THEN
        DELETE FROM public.transactions WHERE id = v_s.interest_transaction_id AND family_id = v_fam_id;
    END IF;

    DELETE FROM public.debt_settlements WHERE id = p_settlement_id;

    v_new_settled := GREATEST(0, v_debt.settled_amount - v_s.principal_amount);
    v_new_status := CASE WHEN v_new_settled <= 0 THEN 'open' WHEN v_new_settled < v_debt.principal_amount THEN 'partially_settled' ELSE 'settled' END;

    UPDATE public.debts
    SET settled_amount = v_new_settled, status = v_new_status,
        settled_at = CASE WHEN v_new_status = 'settled' THEN settled_at ELSE NULL END,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = v_debt.id;

    RETURN pg_catalog.jsonb_build_object('status', 'SETTLEMENT_DELETED', 'debt_id', v_debt.id, 'new_settled_amount', v_new_settled, 'new_debt_status', v_new_status);
END;
$$;

-- Paksa PostgREST Supabase memuat ulang schema cache
NOTIFY pgrst, 'reload schema';
