-- ==============================================================================
-- Migration 15: Phase 5 — Atomic Bills & Payment RPCs
-- ==============================================================================

-- 1. RPC: create_bill (Semua anggota aktif keluarga)
CREATE OR REPLACE FUNCTION public.create_bill(
    p_family_id UUID,
    p_name TEXT,
    p_category_id UUID,
    p_amount BIGINT,
    p_due_date DATE,
    p_frequency TEXT DEFAULT 'monthly',
    p_auto_generate_next BOOLEAN DEFAULT TRUE,
    p_default_account_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_clean_notes TEXT;
    v_fam_status TEXT;
    v_cat_type TEXT;
    v_cat_archived BOOLEAN;
    v_new_bill_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
        RAISE EXCEPTION 'INVALID_BILL_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    IF p_frequency NOT IN ('once', 'monthly', 'quarterly', 'yearly') THEN
        RAISE EXCEPTION 'INVALID_FREQUENCY' USING ERRCODE = '22023';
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

    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories WHERE id = p_category_id AND family_id = p_family_id;
    IF NOT FOUND OR v_cat_archived OR v_cat_type <> 'expense' THEN
        RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023';
    END IF;

    IF p_default_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE id = p_default_account_id AND family_id = p_family_id AND is_archived = false
        ) THEN
            RAISE EXCEPTION 'DEFAULT_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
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

-- 2. RPC: update_bill (Choice B: Owner/Admin atau pembuat tagihan)
CREATE OR REPLACE FUNCTION public.update_bill(
    p_bill_id UUID,
    p_name TEXT,
    p_category_id UUID,
    p_amount BIGINT,
    p_due_date DATE,
    p_frequency TEXT DEFAULT 'monthly',
    p_auto_generate_next BOOLEAN DEFAULT TRUE,
    p_default_account_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_clean_notes TEXT;
    v_fam_id UUID;
    v_fam_status TEXT;
    v_caller_role TEXT;
    v_bill RECORD;
    v_cat_type TEXT;
    v_next_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
        RAISE EXCEPTION 'INVALID_BILL_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    IF p_frequency NOT IN ('once', 'monthly', 'quarterly', 'yearly') THEN
        RAISE EXCEPTION 'INVALID_FREQUENCY' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_bill.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only edit their own bills' USING ERRCODE = '42501';
    END IF;

    IF p_amount < v_bill.paid_amount THEN
        RAISE EXCEPTION 'AMOUNT_BELOW_PAID: Bill amount cannot be smaller than already paid amount' USING ERRCODE = 'P0005';
    END IF;

    SELECT type INTO v_cat_type
    FROM public.categories WHERE id = p_category_id AND family_id = v_fam_id;
    IF NOT FOUND OR v_cat_type <> 'expense' THEN
        RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023';
    END IF;

    IF p_default_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE id = p_default_account_id AND family_id = v_fam_id AND is_archived = false
        ) THEN
            RAISE EXCEPTION 'DEFAULT_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    IF v_bill.paid_amount = 0 THEN
        v_next_status := 'unpaid';
    ELSIF v_bill.paid_amount >= p_amount THEN
        v_next_status := 'paid';
    ELSE
        v_next_status := 'partially_paid';
    END IF;

    UPDATE public.bills
    SET name = v_clean_name,
        category_id = p_category_id,
        default_account_id = p_default_account_id,
        amount = p_amount,
        due_date = p_due_date,
        frequency = p_frequency,
        auto_generate_next = COALESCE(p_auto_generate_next, true),
        status = v_next_status,
        paid_at = CASE WHEN v_next_status = 'paid' THEN COALESCE(v_bill.paid_at, pg_catalog.clock_timestamp()) ELSE NULL END,
        notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_bill_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BILL_UPDATED', 'bill_id', p_bill_id);
END;
$$;

-- 3. RPC: pay_bill (Atomik: Potong saldo + catat expense + log bill_payments + auto-generate siklus berikut)
CREATE OR REPLACE FUNCTION public.pay_bill(
    p_bill_id UUID,
    p_account_id UUID,
    p_amount BIGINT,
    p_payment_date DATE,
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
    v_bill RECORD;
    v_acc_archived BOOLEAN;
    v_remaining BIGINT;
    v_new_paid BIGINT;
    v_new_status TEXT;
    v_clean_notes TEXT;
    v_tx_desc TEXT;
    v_new_tx_id UUID;
    v_new_payment_id UUID;
    v_next_due_date DATE;
    v_next_bill_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    -- Tier 3 Locks: Bill & Account
    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_bill.status = 'paid' THEN
        RAISE EXCEPTION 'BILL_ALREADY_PAID' USING ERRCODE = 'P0005';
    END IF;

    v_remaining := v_bill.amount - v_bill.paid_amount;
    IF p_amount > v_remaining THEN
        RAISE EXCEPTION 'OVERPAYMENT_NOT_ALLOWED: Payment exceeds remaining bill balance' USING ERRCODE = 'P0005';
    END IF;

    SELECT is_archived INTO v_acc_archived
    FROM public.accounts WHERE id = p_account_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_acc_archived THEN
        RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    -- 1. Potong saldo akun secara atomik
    UPDATE public.accounts
    SET current_balance = current_balance - p_amount,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;

    -- 2. Catat transaksi expense riil pada buku besar
    v_tx_desc := 'Bayar Tagihan: ' || v_bill.name;
    IF char_length(v_tx_desc) > 150 THEN
        v_tx_desc := pg_catalog.substr(v_tx_desc, 1, 150);
    END IF;

    INSERT INTO public.transactions (
        family_id, account_id, destination_account_id, category_id, type,
        amount, transaction_date, description, notes, created_by, created_at, updated_at
    ) VALUES (
        v_fam_id, p_account_id, NULL, v_bill.category_id, 'expense',
        p_amount, p_payment_date, v_tx_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_tx_id;

    -- 3. Catat log pembayaran tagihan
    INSERT INTO public.bill_payments (
        family_id, bill_id, account_id, transaction_id, amount, payment_date,
        notes, created_by, created_at
    ) VALUES (
        v_fam_id, p_bill_id, p_account_id, v_new_tx_id, p_amount, p_payment_date,
        v_clean_notes, auth.uid(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_payment_id;

    -- 4. Perbarui total dibayar & status tagihan
    v_new_paid := v_bill.paid_amount + p_amount;
    IF v_new_paid >= v_bill.amount THEN
        v_new_status := 'paid';
    ELSE
        v_new_status := 'partially_paid';
    END IF;

    -- 5. Jika lunas penuh & tagihan berkala (auto_generate_next), buat tagihan siklus berikutnya
    IF v_new_status = 'paid'
       AND v_bill.frequency <> 'once'
       AND v_bill.auto_generate_next IS TRUE
       AND v_bill.next_generated_bill_id IS NULL THEN
        IF v_bill.frequency = 'monthly' THEN
            v_next_due_date := (v_bill.due_date + INTERVAL '1 month')::DATE;
        ELSIF v_bill.frequency = 'quarterly' THEN
            v_next_due_date := (v_bill.due_date + INTERVAL '3 months')::DATE;
        ELSIF v_bill.frequency = 'yearly' THEN
            v_next_due_date := (v_bill.due_date + INTERVAL '1 year')::DATE;
        END IF;

        INSERT INTO public.bills (
            family_id, category_id, default_account_id, name, amount, paid_amount,
            due_date, frequency, auto_generate_next, status, notes, created_by, created_at, updated_at
        ) VALUES (
            v_fam_id, v_bill.category_id, v_bill.default_account_id, v_bill.name, v_bill.amount, 0,
            v_next_due_date, v_bill.frequency, true, 'unpaid', v_bill.notes, auth.uid(),
            pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
        ) RETURNING id INTO v_next_bill_id;
    END IF;

    UPDATE public.bills
    SET paid_amount = v_new_paid,
        status = v_new_status,
        paid_at = CASE WHEN v_new_status = 'paid' THEN pg_catalog.clock_timestamp() ELSE NULL END,
        next_generated_bill_id = COALESCE(v_next_bill_id, next_generated_bill_id),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_bill_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', CASE WHEN v_new_status = 'paid' THEN 'BILL_PAID' ELSE 'BILL_PARTIALLY_PAID' END,
        'payment_id', v_new_payment_id,
        'transaction_id', v_new_tx_id,
        'next_bill_id', v_next_bill_id
    );
END;
$$;

-- 4. RPC: delete_bill (Choice B — hanya tagihan unpaid tanpa riwayat pembayaran)
CREATE OR REPLACE FUNCTION public.delete_bill(
    p_bill_id UUID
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
    v_bill RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BILL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_bill.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own bills' USING ERRCODE = '42501';
    END IF;

    IF v_bill.paid_amount > 0 THEN
        RAISE EXCEPTION 'CANNOT_DELETE_PAID_BILL: Bills with recorded payments cannot be deleted to preserve ledger audit trail'
            USING ERRCODE = 'P0005';
    END IF;

    DELETE FROM public.bills WHERE id = p_bill_id AND family_id = v_fam_id;
END;
$$;

-- Pemberian Hak Eksekusi 4 RPC Phase 5 ke authenticated
GRANT EXECUTE ON FUNCTION public.create_bill(UUID, TEXT, UUID, BIGINT, DATE, TEXT, BOOLEAN, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_bill(UUID, TEXT, UUID, BIGINT, DATE, TEXT, BOOLEAN, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_bill(UUID, UUID, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_bill(UUID) TO authenticated;
