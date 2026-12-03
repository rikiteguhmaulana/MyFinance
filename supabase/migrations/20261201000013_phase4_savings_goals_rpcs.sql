-- ==============================================================================
-- Migration 13: Phase 4 — Atomic Savings Goals & Planning Allocation RPCs
-- ==============================================================================

-- 1. RPC: create_savings_goal (Semua anggota aktif keluarga)
CREATE OR REPLACE FUNCTION public.create_savings_goal(
    p_family_id UUID,
    p_name TEXT,
    p_goal_type TEXT,
    p_target_amount BIGINT,
    p_target_date DATE DEFAULT NULL,
    p_priority TEXT DEFAULT 'medium',
    p_linked_account_id UUID DEFAULT NULL,
    p_color TEXT DEFAULT '#8B5CF6',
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
    v_new_goal_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
        RAISE EXCEPTION 'INVALID_GOAL_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_goal_type NOT IN ('purchase', 'emergency_fund', 'savings') THEN
        RAISE EXCEPTION 'INVALID_GOAL_TYPE' USING ERRCODE = '22023';
    END IF;

    IF p_priority NOT IN ('low', 'medium', 'high') THEN
        RAISE EXCEPTION 'INVALID_PRIORITY' USING ERRCODE = '22023';
    END IF;

    IF p_target_amount IS NULL OR p_target_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_TARGET_AMOUNT' USING ERRCODE = '22023';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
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

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    IF p_linked_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE id = p_linked_account_id AND family_id = p_family_id AND is_archived = false
        ) THEN
            RAISE EXCEPTION 'LINKED_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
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

-- 2. RPC: update_savings_goal (Choice B: Owner/Admin atau pembuat target)
CREATE OR REPLACE FUNCTION public.update_savings_goal(
    p_goal_id UUID,
    p_name TEXT,
    p_goal_type TEXT,
    p_target_amount BIGINT,
    p_target_date DATE DEFAULT NULL,
    p_priority TEXT DEFAULT 'medium',
    p_linked_account_id UUID DEFAULT NULL,
    p_color TEXT DEFAULT '#8B5CF6',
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
    v_goal RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
        RAISE EXCEPTION 'INVALID_GOAL_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_goal_type NOT IN ('purchase', 'emergency_fund', 'savings') THEN
        RAISE EXCEPTION 'INVALID_GOAL_TYPE' USING ERRCODE = '22023';
    END IF;

    IF p_priority NOT IN ('low', 'medium', 'high') THEN
        RAISE EXCEPTION 'INVALID_PRIORITY' USING ERRCODE = '22023';
    END IF;

    IF p_target_amount IS NULL OR p_target_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_TARGET_AMOUNT' USING ERRCODE = '22023';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_goal.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only edit their own goals' USING ERRCODE = '42501';
    END IF;

    IF p_linked_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE id = p_linked_account_id AND family_id = v_fam_id AND is_archived = false
        ) THEN
            RAISE EXCEPTION 'LINKED_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    UPDATE public.savings_goals
    SET name = v_clean_name,
        goal_type = p_goal_type,
        target_amount = p_target_amount,
        target_date = p_target_date,
        priority = p_priority,
        linked_account_id = p_linked_account_id,
        color = p_color,
        notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_goal_id;

    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_UPDATED', 'goal_id', p_goal_id);
END;
$$;

-- 3. RPC: adjust_goal_allocation (Perencanaan murni — TIDAK mengubah saldo rekening / BUKAN pengeluaran)
CREATE OR REPLACE FUNCTION public.adjust_goal_allocation(
    p_goal_id UUID,
    p_direction TEXT,
    p_amount BIGINT,
    p_allocation_date DATE,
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
    v_goal RECORD;
    v_next_allocated BIGINT;
    v_clean_notes TEXT;
    v_alloc_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_direction NOT IN ('allocate', 'release') THEN
        RAISE EXCEPTION 'INVALID_DIRECTION: Must be allocate or release' USING ERRCODE = '22023';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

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

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_goal.status <> 'active' THEN
        RAISE EXCEPTION 'GOAL_NOT_ACTIVE: Cannot allocate to completed or cancelled goal' USING ERRCODE = 'P0004';
    END IF;

    IF p_direction = 'allocate' THEN
        v_next_allocated := v_goal.allocated_amount + p_amount;
    ELSE
        v_next_allocated := v_goal.allocated_amount - p_amount;
        IF v_next_allocated < 0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_ALLOCATION: Cannot release more than allocated amount' USING ERRCODE = 'P0005';
        END IF;
    END IF;

    UPDATE public.savings_goals
    SET allocated_amount = v_next_allocated,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_goal_id;

    INSERT INTO public.goal_allocations (
        family_id, goal_id, direction, amount, allocation_date, notes, created_by, created_at
    ) VALUES (
        v_fam_id, p_goal_id, p_direction, p_amount, p_allocation_date, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_alloc_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'ALLOCATION_RECORDED',
        'allocation_id', v_alloc_id,
        'allocated_amount', v_next_allocated
    );
END;
$$;

-- 4. RPC: complete_savings_goal (Tandai target tercapai tanpa transaksi pengeluaran — mis. Dana Darurat)
CREATE OR REPLACE FUNCTION public.complete_savings_goal(
    p_goal_id UUID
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
    v_goal RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_goal.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;

    IF v_goal.status <> 'active' THEN
        RAISE EXCEPTION 'GOAL_NOT_ACTIVE' USING ERRCODE = 'P0004';
    END IF;

    UPDATE public.savings_goals
    SET status = 'completed',
        completed_at = pg_catalog.clock_timestamp(),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_goal_id;

    RETURN pg_catalog.jsonb_build_object('status', 'GOAL_COMPLETED', 'goal_id', p_goal_id);
END;
$$;

-- 5. RPC: realize_goal_purchase (Atomik: Catat transaksi pengeluaran riil + potong saldo + tandai target selesai)
CREATE OR REPLACE FUNCTION public.realize_goal_purchase(
    p_goal_id UUID,
    p_account_id UUID,
    p_category_id UUID,
    p_amount BIGINT,
    p_transaction_date DATE,
    p_description TEXT DEFAULT NULL,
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
    v_goal RECORD;
    v_acc_archived BOOLEAN;
    v_cat_type TEXT;
    v_cat_archived BOOLEAN;
    v_clean_desc TEXT;
    v_clean_notes TEXT;
    v_new_tx_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = '22023';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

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

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_goal.status <> 'active' THEN
        RAISE EXCEPTION 'GOAL_NOT_ACTIVE' USING ERRCODE = 'P0004';
    END IF;

    -- Lock akun pengeluaran
    SELECT is_archived INTO v_acc_archived
    FROM public.accounts
    WHERE id = p_account_id AND family_id = v_fam_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_acc_archived THEN
        RAISE EXCEPTION 'ACCOUNT_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    -- Validasi kategori expense aktif
    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories
    WHERE id = p_category_id AND family_id = v_fam_id;

    IF NOT FOUND OR v_cat_archived OR v_cat_type <> 'expense' THEN
        RAISE EXCEPTION 'INVALID_EXPENSE_CATEGORY' USING ERRCODE = '22023';
    END IF;

    v_clean_desc := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''), 'Realisasi: ' || v_goal.name);
    IF char_length(v_clean_desc) > 150 THEN
        v_clean_desc := pg_catalog.substr(v_clean_desc, 1, 150);
    END IF;
    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    -- 1. Potong saldo rekening riil
    UPDATE public.accounts
    SET current_balance = current_balance - p_amount,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_account_id;

    -- 2. Catat transaksi expense riil
    INSERT INTO public.transactions (
        family_id, account_id, destination_account_id, category_id, type,
        amount, transaction_date, description, notes, created_by, created_at, updated_at
    ) VALUES (
        v_fam_id, p_account_id, NULL, p_category_id, 'expense',
        p_amount, p_transaction_date, v_clean_desc, v_clean_notes, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_tx_id;

    -- 3. Tandai target selesai & tautkan ke transaksi pembelian
    UPDATE public.savings_goals
    SET status = 'completed',
        realized_transaction_id = v_new_tx_id,
        completed_at = pg_catalog.clock_timestamp(),
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_goal_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'GOAL_REALIZED',
        'goal_id', p_goal_id,
        'transaction_id', v_new_tx_id
    );
END;
$$;

-- 6. RPC: delete_savings_goal (Choice B: Owner/Admin atau pembuat target)
CREATE OR REPLACE FUNCTION public.delete_savings_goal(
    p_goal_id UUID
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
    v_goal RECORD;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id FROM public.savings_goals WHERE id = p_goal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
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

    SELECT * INTO v_goal FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'member' AND v_goal.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Member can only delete their own goals' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.savings_goals WHERE id = p_goal_id AND family_id = v_fam_id;
END;
$$;

-- Pemberian Hak Eksekusi 6 RPC Phase 4 ke authenticated
GRANT EXECUTE ON FUNCTION public.create_savings_goal(UUID, TEXT, TEXT, BIGINT, DATE, TEXT, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_savings_goal(UUID, TEXT, TEXT, BIGINT, DATE, TEXT, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_goal_allocation(UUID, TEXT, BIGINT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_savings_goal(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.realize_goal_purchase(UUID, UUID, UUID, BIGINT, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_savings_goal(UUID) TO authenticated;
