-- ==============================================================================
-- Migration 09: Phase 2 — Atomic Ledger RPCs (Accounts, Transactions, Transfers)
-- ==============================================================================

-- 1. RPC: create_account (Owner & Admin)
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

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Cannot create account in archived family' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can create accounts' USING ERRCODE = '42501';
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

-- 2. RPC: update_account (Owner & Admin)
CREATE OR REPLACE FUNCTION public.update_account(
    p_account_id UUID,
    p_name TEXT,
    p_type TEXT,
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
    v_fam_id UUID;
    v_fam_status TEXT;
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

    v_clean_inst := NULLIF(pg_catalog.btrim(COALESCE(p_institution, '')), '');

    -- Pre-lock lookup
    SELECT family_id INTO v_fam_id
    FROM public.accounts
    WHERE id = p_account_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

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

    PERFORM 1 FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.accounts
    SET name = v_clean_name,
        type = p_type,
        institution = v_clean_inst,
        color = p_color,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;

    RETURN pg_catalog.jsonb_build_object('status', 'ACCOUNT_UPDATED', 'account_id', p_account_id);
END;
$$;

-- 3. RPC: archive_account (Owner & Admin)
CREATE OR REPLACE FUNCTION public.archive_account(
    p_account_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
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

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can archive accounts' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;

    UPDATE public.accounts
    SET is_archived = true, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;
END;
$$;

-- 4. RPC: unarchive_account (Owner & Admin)
CREATE OR REPLACE FUNCTION public.unarchive_account(
    p_account_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_fam_status TEXT;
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

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can unarchive accounts' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;

    UPDATE public.accounts
    SET is_archived = false, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;
END;
$$;

-- 5. RPC: create_transaction (Income & Expense — Semua Anggota Aktif)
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
    v_cat_type TEXT;
    v_cat_archived BOOLEAN;
    v_delta BIGINT;
    v_new_tx_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION 'INVALID_TRANSACTION_TYPE: Use create_transfer for transfers' USING ERRCODE = '22023';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Amount must be greater than 0' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := pg_catalog.btrim(p_description);
    IF char_length(v_clean_desc) < 1 OR char_length(v_clean_desc) > 150 THEN
        RAISE EXCEPTION 'INVALID_DESCRIPTION: Must be between 1 and 150 characters' USING ERRCODE = '22000';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Cannot record transaction in archived family' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Account Row Lock
    SELECT is_archived INTO v_acc_archived
    FROM public.accounts
    WHERE id = p_account_id AND family_id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_acc_archived THEN
        RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED: Cannot use archived account' USING ERRCODE = 'P0004';
    END IF;

    -- Validasi Kategori
    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories
    WHERE id = p_category_id AND family_id = p_family_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_cat_archived THEN
        RAISE EXCEPTION 'CATEGORY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF v_cat_type <> p_type THEN
        RAISE EXCEPTION 'CATEGORY_TYPE_MISMATCH: Category type must match transaction type' USING ERRCODE = '22023';
    END IF;

    -- Hitung delta saldo
    v_delta := CASE WHEN p_type = 'income' THEN p_amount ELSE -p_amount END;

    UPDATE public.accounts
    SET current_balance = current_balance + v_delta,
        updated_at = pg_catalog.clock_timestamp()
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

-- 6. RPC: create_transfer (Atomic 2-Account Transfer + Optional Linked Admin Fee Expense)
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
    v_to_archived BOOLEAN;
    v_group_id UUID;
    v_transfer_id UUID;
    v_fee_tx_id UUID;
    v_fee_cat_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_from_account_id = p_to_account_id THEN
        RAISE EXCEPTION 'SAME_ACCOUNT_TRANSFER: Source and destination accounts must differ' USING ERRCODE = '22023';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: Transfer amount must be greater than 0' USING ERRCODE = '22023';
    END IF;

    IF p_admin_fee IS NULL OR p_admin_fee < 0 THEN
        RAISE EXCEPTION 'INVALID_ADMIN_FEE: Admin fee must be >= 0' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := COALESCE(NULLIF(pg_catalog.btrim(p_description), ''), 'Transfer Antar Akun');
    IF char_length(v_clean_desc) > 150 THEN
        v_clean_desc := pg_catalog.substr(v_clean_desc, 1, 150);
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    -- Tier 1 Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    -- Tier 2 Family Row Lock
    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Deterministic Lock pada KEDUA akun (ORDER BY id ASC anti-deadlock)
    PERFORM 1 FROM public.accounts
    WHERE family_id = p_family_id AND id IN (p_from_account_id, p_to_account_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT is_archived INTO v_from_archived
    FROM public.accounts WHERE id = p_from_account_id AND family_id = p_family_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SOURCE_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_from_archived THEN
        RAISE EXCEPTION 'SOURCE_ACCOUNT_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT is_archived INTO v_to_archived
    FROM public.accounts WHERE id = p_to_account_id AND family_id = p_family_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'DESTINATION_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_to_archived THEN
        RAISE EXCEPTION 'DESTINATION_ACCOUNT_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    v_group_id := pg_catalog.gen_random_uuid();

    -- Mutasi saldo atomik kedua akun
    UPDATE public.accounts
    SET current_balance = current_balance - (p_amount + p_admin_fee),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_from_account_id;

    UPDATE public.accounts
    SET current_balance = current_balance + p_amount,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_to_account_id;

    -- Catat transaksi transfer (BUKAN income / expense)
    INSERT INTO public.transactions (
        family_id, account_id, destination_account_id, category_id, type,
        amount, transaction_date, description, notes, transfer_group_id,
        created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_from_account_id, p_to_account_id, NULL, 'transfer',
        p_amount, p_transaction_date, v_clean_desc, v_clean_notes, v_group_id,
        auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_transfer_id;

    -- Jika ada biaya admin, catat sebagai expense terpisah pada kategori Biaya Admin Bank
    IF p_admin_fee > 0 THEN
        SELECT id INTO v_fee_cat_id
        FROM public.categories
        WHERE family_id = p_family_id
          AND type = 'expense'
          AND is_archived = false
          AND lower(btrim(name)) = 'biaya admin bank'
        LIMIT 1;

        IF v_fee_cat_id IS NULL THEN
            SELECT id INTO v_fee_cat_id
            FROM public.categories
            WHERE family_id = p_family_id AND type = 'expense' AND is_archived = false
            ORDER BY is_system DESC, created_at ASC
            LIMIT 1;
        END IF;

        IF v_fee_cat_id IS NULL THEN
            RAISE EXCEPTION 'ADMIN_FEE_CATEGORY_MISSING' USING ERRCODE = 'P0002';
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

-- 7. RPC: update_transaction (Choice B: Owner/Admin semua transaksi; Member hanya miliknya sendiri)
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
    v_caller_role TEXT;
    v_tx RECORD;
    v_new_acc_archived BOOLEAN;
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

    -- Pre-lock lookup
    SELECT family_id INTO v_fam_id
    FROM public.transactions
    WHERE id = p_transaction_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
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

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = v_fam_id AND user_id = auth.uid();

    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Transaction Row Lock
    SELECT * INTO v_tx
    FROM public.transactions
    WHERE id = p_transaction_id AND family_id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Choice B Enforcement: Member hanya boleh mengedit transaksinya sendiri
    IF v_caller_role = 'member' AND v_tx.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only edit their own transactions' USING ERRCODE = '42501';
    END IF;

    -- Lock seluruh akun terdampak secara deterministik ORDER BY id ASC
    PERFORM 1 FROM public.accounts
    WHERE family_id = v_fam_id
      AND id IN (v_tx.account_id, COALESCE(v_tx.destination_account_id, v_tx.account_id), COALESCE(p_account_id, v_tx.account_id))
    ORDER BY id ASC
    FOR UPDATE;

    IF v_tx.type = 'transfer' THEN
        -- Untuk transfer, sesuaikan selisih nominal pada sumber & tujuan secara atomik
        UPDATE public.accounts
        SET current_balance = current_balance + v_tx.amount - p_amount,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.account_id;

        UPDATE public.accounts
        SET current_balance = current_balance - v_tx.amount + p_amount,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.destination_account_id;

        UPDATE public.transactions
        SET amount = p_amount,
            transaction_date = p_transaction_date,
            description = v_clean_desc,
            notes = v_clean_notes,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_transaction_id;
    ELSE
        -- Validasi akun baru jika berubah
        SELECT is_archived INTO v_new_acc_archived
        FROM public.accounts
        WHERE id = p_account_id AND family_id = v_fam_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_new_acc_archived AND p_account_id <> v_tx.account_id THEN
            RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
        END IF;

        -- Validasi kategori
        SELECT type INTO v_cat_type
        FROM public.categories
        WHERE id = p_category_id AND family_id = v_fam_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_cat_type <> v_tx.type THEN
            RAISE EXCEPTION 'CATEGORY_TYPE_MISMATCH' USING ERRCODE = '22023';
        END IF;

        v_old_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
        v_new_delta := CASE WHEN v_tx.type = 'income' THEN p_amount ELSE -p_amount END;

        -- Balikkan saldo akun lama, terapkan saldo ke akun baru
        UPDATE public.accounts
        SET current_balance = current_balance - v_old_delta,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.account_id;

        UPDATE public.accounts
        SET current_balance = current_balance + v_new_delta,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_account_id;

        UPDATE public.transactions
        SET account_id = p_account_id,
            category_id = p_category_id,
            amount = p_amount,
            transaction_date = p_transaction_date,
            description = v_clean_desc,
            notes = v_clean_notes,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_transaction_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object('status', 'TRANSACTION_UPDATED', 'transaction_id', p_transaction_id);
END;
$$;

-- 8. RPC: delete_transaction (Choice B + Atomic Balance Reversal & Linked Transfer Cleanup)
CREATE OR REPLACE FUNCTION public.delete_transaction(
    p_transaction_id UUID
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
    v_tx RECORD;
    v_leg RECORD;
    v_delta BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.transactions
    WHERE id = p_transaction_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = v_fam_id AND user_id = auth.uid();

    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_tx
    FROM public.transactions
    WHERE id = p_transaction_id AND family_id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Choice B Enforcement: Member hanya boleh menghapus transaksinya sendiri
    IF v_caller_role = 'member' AND v_tx.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own transactions' USING ERRCODE = '42501';
    END IF;

    IF v_tx.transfer_group_id IS NOT NULL THEN
        -- Kunci seluruh baris dalam transfer_group yang sama dan seluruh akun terdampak
        PERFORM 1 FROM public.transactions
        WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id
        ORDER BY id ASC
        FOR UPDATE;

        PERFORM 1 FROM public.accounts
        WHERE family_id = v_fam_id
          AND id IN (
              SELECT account_id FROM public.transactions
              WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id
              UNION
              SELECT destination_account_id FROM public.transactions
              WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id
                AND destination_account_id IS NOT NULL
          )
        ORDER BY id ASC
        FOR UPDATE;

        FOR v_leg IN (
            SELECT * FROM public.transactions
            WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id
            ORDER BY id ASC
        ) LOOP
            IF v_leg.type = 'transfer' THEN
                UPDATE public.accounts
                SET current_balance = current_balance + v_leg.amount,
                    updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_leg.account_id;

                UPDATE public.accounts
                SET current_balance = current_balance - v_leg.amount,
                    updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_leg.destination_account_id;
            ELSE
                v_delta := CASE WHEN v_leg.type = 'income' THEN v_leg.amount ELSE -v_leg.amount END;
                UPDATE public.accounts
                SET current_balance = current_balance - v_delta,
                    updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_leg.account_id;
            END IF;
        END LOOP;

        DELETE FROM public.transactions
        WHERE family_id = v_fam_id AND transfer_group_id = v_tx.transfer_group_id;
    ELSE
        PERFORM 1 FROM public.accounts
        WHERE id = v_tx.account_id AND family_id = v_fam_id
        FOR UPDATE;

        v_delta := CASE WHEN v_tx.type = 'income' THEN v_tx.amount ELSE -v_tx.amount END;
        UPDATE public.accounts
        SET current_balance = current_balance - v_delta,
            updated_at = pg_catalog.clock_timestamp()
        WHERE id = v_tx.account_id;

        DELETE FROM public.transactions WHERE id = p_transaction_id;
    END IF;
END;
$$;

-- Pemberian Hak Eksekusi 8 RPC Phase 2 ke role authenticated
GRANT EXECUTE ON FUNCTION public.create_account(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_account(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_account(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unarchive_account(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transaction(UUID, UUID, UUID, TEXT, BIGINT, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transfer(UUID, UUID, UUID, BIGINT, DATE, TEXT, TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_transaction(UUID, UUID, UUID, BIGINT, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_transaction(UUID) TO authenticated;
