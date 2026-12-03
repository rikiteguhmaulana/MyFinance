-- ==============================================================================
-- Migration 23: Phase 8 — Backup & Atomic Full-Replace Restore RPCs
-- Security Policy (v1.0):
--   1. Only Workspace Owner can export full workspace backup or execute Restore.
--   2. Export works on active or archived workspaces (read-only snapshot).
--   3. Restore works ONLY on active workspaces (archived remains read-only).
--   4. Restore runs atomically in a single PostgreSQL transaction (all-or-nothing)
--      with advisory locking and strict FK ordering.
--   5. Auth, profiles, family_members, and family_invitations are NEVER wiped.
-- ==============================================================================

-- 1. RPC: export_family_backup(p_family_id UUID)
CREATE OR REPLACE FUNCTION public.export_family_backup(
    p_family_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam RECORD;
    v_categories JSONB;
    v_accounts JSONB;
    v_transactions JSONB;
    v_budgets JSONB;
    v_savings_goals JSONB;
    v_goal_allocations JSONB;
    v_bills JSONB;
    v_bill_payments JSONB;
    v_debts JSONB;
    v_debt_settlements JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT id, name, currency, lifecycle_status, workspace_mode
    INTO v_fam
    FROM public.families
    WHERE id = p_family_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Hanya Owner ruang aktif yang berhak mencadangkan seluruh data ruang
    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Hanya Owner yang dapat mengunduh cadangan penuh ruang ini' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_categories
    FROM public.categories t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_accounts
    FROM public.accounts t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.transaction_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_transactions
    FROM public.transactions t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.period_month ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_budgets
    FROM public.budgets t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_savings_goals
    FROM public.savings_goals t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.allocation_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_goal_allocations
    FROM public.goal_allocations t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.due_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_bills
    FROM public.bills t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.payment_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_bill_payments
    FROM public.bill_payments t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.loan_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_debts
    FROM public.debts t
    WHERE t.family_id = p_family_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.settlement_date ASC, t.created_at ASC, t.id ASC), '[]'::jsonb)
    INTO v_debt_settlements
    FROM public.debt_settlements t
    WHERE t.family_id = p_family_id;

    RETURN pg_catalog.jsonb_build_object(
        'workspace', pg_catalog.jsonb_build_object(
            'id', v_fam.id,
            'name', v_fam.name,
            'currency', v_fam.currency,
            'workspace_mode', v_fam.workspace_mode
        ),
        'data', pg_catalog.jsonb_build_object(
            'categories', v_categories,
            'accounts', v_accounts,
            'transactions', v_transactions,
            'budgets', v_budgets,
            'savings_goals', v_savings_goals,
            'goal_allocations', v_goal_allocations,
            'bills', v_bills,
            'bill_payments', v_bill_payments,
            'debts', v_debts,
            'debt_settlements', v_debt_settlements
        )
    );
END;
$$;

-- 2. RPC: restore_family_backup(p_family_id UUID, p_backup_data JSONB)
--    Atomically replaces all 10 financial tables for p_family_id in a single transaction.
CREATE OR REPLACE FUNCTION public.restore_family_backup(
    p_family_id UUID,
    p_backup_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
    v_caller UUID;
    v_rec JSONB;
    v_creator UUID;
    v_old_id TEXT;
    v_new_id UUID;
    v_old_tg TEXT;
    v_id_map JSONB := '{}'::jsonb;
    v_cnt_categories INT := 0;
    v_cnt_accounts INT := 0;
    v_cnt_transactions INT := 0;
    v_cnt_budgets INT := 0;
    v_cnt_goals INT := 0;
    v_cnt_goal_allocs INT := 0;
    v_cnt_bills INT := 0;
    v_cnt_bill_payments INT := 0;
    v_cnt_debts INT := 0;
    v_cnt_debt_settlements INT := 0;
BEGIN
    v_caller := auth.uid();
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_backup_data IS NULL OR pg_catalog.jsonb_typeof(p_backup_data) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_BACKUP_PAYLOAD: Data backup harus berupa objek JSON valid' USING ERRCODE = '22023';
    END IF;

    -- Validasi keberadaan seluruh 10 kunci array
    IF pg_catalog.jsonb_typeof(p_backup_data->'categories') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'accounts') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'transactions') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'budgets') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'savings_goals') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'goal_allocations') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'bills') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'bill_payments') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'debts') <> 'array'
        OR pg_catalog.jsonb_typeof(p_backup_data->'debt_settlements') <> 'array'
    THEN
        RAISE EXCEPTION 'INVALID_BACKUP_SCHEMA: Struktur tabel dalam file backup tidak lengkap' USING ERRCODE = '22023';
    END IF;

    -- Kunci transaksi secara atomik agar tidak bentrok dengan mutasi lain
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('family_restore:' || p_family_id::text, 20261203::bigint)
    );

    SELECT lifecycle_status INTO v_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Aktifkan kembali ruang sebelum memulihkan data' USING ERRCODE = 'P0004';
    END IF;

    -- Hanya Owner yang boleh mengeksekusi Full Replace Restore
    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = v_caller AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Hanya Owner yang dapat memulihkan cadangan data' USING ERRCODE = '42501';
    END IF;

    -- ==========================================================================
    -- TAHAP A: Bersihkan data keuangan lama dalam urutan FK terbalik (atomik)
    -- ==========================================================================
    DELETE FROM public.debt_settlements WHERE family_id = p_family_id;
    DELETE FROM public.debts WHERE family_id = p_family_id;
    DELETE FROM public.bill_payments WHERE family_id = p_family_id;
    UPDATE public.bills SET next_generated_bill_id = NULL WHERE family_id = p_family_id;
    DELETE FROM public.bills WHERE family_id = p_family_id;
    DELETE FROM public.goal_allocations WHERE family_id = p_family_id;
    DELETE FROM public.savings_goals WHERE family_id = p_family_id;
    DELETE FROM public.budgets WHERE family_id = p_family_id;
    DELETE FROM public.transactions WHERE family_id = p_family_id;
    DELETE FROM public.accounts WHERE family_id = p_family_id;
    DELETE FROM public.categories WHERE family_id = p_family_id;

    -- ==========================================================================
    -- TAHAP B: Masukkan ulang seluruh data dari backup dalam urutan FK yang benar
    --          dengan remapping UUID otomatis agar aman untuk restore di ruang
    --          yang sama maupun pemindahan ke ruang baru (zero PK collision).
    -- ==========================================================================

    -- 1. categories
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'categories') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := NULL;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.categories (
            id, family_id, name, type, icon, color, is_system, is_archived,
            created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            v_rec->>'name',
            v_rec->>'type',
            COALESCE(v_rec->>'icon', 'tag'),
            COALESCE(v_rec->>'color', '#3B82F6'),
            COALESCE((v_rec->>'is_system')::boolean, false),
            COALESCE((v_rec->>'is_archived')::boolean, false),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_categories := v_cnt_categories + 1;
    END LOOP;

    -- 2. accounts
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'accounts') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.accounts (
            id, family_id, name, type, institution, initial_balance, current_balance,
            color, is_archived, created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            v_rec->>'name',
            v_rec->>'type',
            NULLIF(v_rec->>'institution', ''),
            COALESCE((v_rec->>'initial_balance')::bigint, 0),
            COALESCE((v_rec->>'current_balance')::bigint, 0),
            COALESCE(v_rec->>'color', '#3B82F6'),
            COALESCE((v_rec->>'is_archived')::boolean, false),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_accounts := v_cnt_accounts + 1;
    END LOOP;

    -- 3. transactions
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'transactions') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_old_tg := NULLIF(v_rec->>'transfer_group_id', '');
        IF v_old_tg IS NOT NULL AND NOT (v_id_map ? v_old_tg) THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_tg], pg_catalog.to_jsonb(pg_catalog.gen_random_uuid()::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.transactions (
            id, family_id, account_id, destination_account_id, category_id, type,
            amount, transaction_date, description, notes, transfer_group_id,
            created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'account_id'), v_rec->>'account_id')::uuid,
            CASE
                WHEN NULLIF(v_rec->>'destination_account_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'destination_account_id'), v_rec->>'destination_account_id')::uuid
            END,
            CASE
                WHEN NULLIF(v_rec->>'category_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'category_id'), v_rec->>'category_id')::uuid
            END,
            v_rec->>'type',
            (v_rec->>'amount')::bigint,
            (v_rec->>'transaction_date')::date,
            v_rec->>'description',
            NULLIF(v_rec->>'notes', ''),
            CASE
                WHEN v_old_tg IS NULL THEN NULL
                ELSE (v_id_map->>v_old_tg)::uuid
            END,
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_transactions := v_cnt_transactions + 1;
    END LOOP;

    -- 4. budgets
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'budgets') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.budgets (
            id, family_id, category_id, period_month, limit_amount, alert_threshold_pct,
            notes, created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'category_id'), v_rec->>'category_id')::uuid,
            v_rec->>'period_month',
            (v_rec->>'limit_amount')::bigint,
            COALESCE((v_rec->>'alert_threshold_pct')::int, 80),
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_budgets := v_cnt_budgets + 1;
    END LOOP;

    -- 5. savings_goals
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'savings_goals') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.savings_goals (
            id, family_id, name, goal_type, priority, status, target_amount,
            allocated_amount, target_date, linked_account_id, realized_transaction_id,
            color, notes, completed_at, created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            v_rec->>'name',
            COALESCE(v_rec->>'goal_type', 'purchase'),
            COALESCE(v_rec->>'priority', 'medium'),
            COALESCE(v_rec->>'status', 'active'),
            (v_rec->>'target_amount')::bigint,
            COALESCE((v_rec->>'allocated_amount')::bigint, 0),
            NULLIF(v_rec->>'target_date', '')::date,
            CASE
                WHEN NULLIF(v_rec->>'linked_account_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'linked_account_id'), v_rec->>'linked_account_id')::uuid
            END,
            CASE
                WHEN NULLIF(v_rec->>'realized_transaction_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'realized_transaction_id'), v_rec->>'realized_transaction_id')::uuid
            END,
            COALESCE(v_rec->>'color', '#8B5CF6'),
            NULLIF(v_rec->>'notes', ''),
            NULLIF(v_rec->>'completed_at', '')::timestamptz,
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_goals := v_cnt_goals + 1;
    END LOOP;

    -- 6. goal_allocations
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'goal_allocations') LOOP
        v_new_id := pg_catalog.gen_random_uuid();
        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.goal_allocations (
            id, family_id, goal_id, direction, amount, allocation_date,
            notes, created_by, created_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'goal_id'), v_rec->>'goal_id')::uuid,
            v_rec->>'direction',
            (v_rec->>'amount')::bigint,
            (v_rec->>'allocation_date')::date,
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_goal_allocs := v_cnt_goal_allocs + 1;
    END LOOP;

    -- 7a. bills (insert dengan next_generated_bill_id = NULL dulu agar self-FK aman)
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'bills') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.bills (
            id, family_id, category_id, default_account_id, name, amount, paid_amount,
            due_date, frequency, auto_generate_next, status, paid_at,
            next_generated_bill_id, notes, created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'category_id'), v_rec->>'category_id')::uuid,
            CASE
                WHEN NULLIF(v_rec->>'default_account_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'default_account_id'), v_rec->>'default_account_id')::uuid
            END,
            v_rec->>'name',
            (v_rec->>'amount')::bigint,
            COALESCE((v_rec->>'paid_amount')::bigint, 0),
            (v_rec->>'due_date')::date,
            COALESCE(v_rec->>'frequency', 'monthly'),
            COALESCE((v_rec->>'auto_generate_next')::boolean, true),
            COALESCE(v_rec->>'status', 'unpaid'),
            NULLIF(v_rec->>'paid_at', '')::timestamptz,
            NULL,
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_bills := v_cnt_bills + 1;
    END LOOP;

    -- 7b. Hubungkan kembali self-FK next_generated_bill_id pada bills dengan ID baru
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'bills') LOOP
        IF NULLIF(v_rec->>'next_generated_bill_id', '') IS NOT NULL THEN
            UPDATE public.bills
            SET next_generated_bill_id = COALESCE(v_id_map->>(v_rec->>'next_generated_bill_id'), v_rec->>'next_generated_bill_id')::uuid
            WHERE id = COALESCE(v_id_map->>(v_rec->>'id'), v_rec->>'id')::uuid
              AND family_id = p_family_id;
        END IF;
    END LOOP;

    -- 8. bill_payments
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'bill_payments') LOOP
        v_new_id := pg_catalog.gen_random_uuid();
        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.bill_payments (
            id, family_id, bill_id, account_id, transaction_id, amount,
            payment_date, notes, created_by, created_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'bill_id'), v_rec->>'bill_id')::uuid,
            COALESCE(v_id_map->>(v_rec->>'account_id'), v_rec->>'account_id')::uuid,
            CASE
                WHEN NULLIF(v_rec->>'transaction_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'transaction_id'), v_rec->>'transaction_id')::uuid
            END,
            (v_rec->>'amount')::bigint,
            (v_rec->>'payment_date')::date,
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_bill_payments := v_cnt_bill_payments + 1;
    END LOOP;

    -- 9. debts
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'debts') LOOP
        v_old_id := v_rec->>'id';
        v_new_id := pg_catalog.gen_random_uuid();
        IF v_old_id IS NOT NULL THEN
            v_id_map := pg_catalog.jsonb_set(v_id_map, ARRAY[v_old_id], pg_catalog.to_jsonb(v_new_id::text));
        END IF;

        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.debts (
            id, family_id, type, counterparty_name, principal_amount, settled_amount,
            loan_date, due_date, status, disbursement_account_id, record_cash_movement,
            settled_at, description, notes, created_by, created_at, updated_at
        ) VALUES (
            v_new_id,
            p_family_id,
            v_rec->>'type',
            v_rec->>'counterparty_name',
            (v_rec->>'principal_amount')::bigint,
            COALESCE((v_rec->>'settled_amount')::bigint, 0),
            COALESCE(NULLIF(v_rec->>'loan_date', '')::date, CURRENT_DATE),
            NULLIF(v_rec->>'due_date', '')::date,
            COALESCE(v_rec->>'status', 'open'),
            CASE
                WHEN NULLIF(v_rec->>'disbursement_account_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'disbursement_account_id'), v_rec->>'disbursement_account_id')::uuid
            END,
            COALESCE((v_rec->>'record_cash_movement')::boolean, false),
            NULLIF(v_rec->>'settled_at', '')::timestamptz,
            v_rec->>'description',
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp()),
            COALESCE((v_rec->>'updated_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_debts := v_cnt_debts + 1;
    END LOOP;

    -- 10. debt_settlements
    FOR v_rec IN SELECT * FROM pg_catalog.jsonb_array_elements(p_backup_data->'debt_settlements') LOOP
        v_new_id := pg_catalog.gen_random_uuid();
        v_creator := v_caller;
        IF NULLIF(v_rec->>'created_by', '') IS NOT NULL THEN
            SELECT id INTO v_creator FROM auth.users WHERE id = (v_rec->>'created_by')::uuid;
            IF v_creator IS NULL THEN v_creator := v_caller; END IF;
        END IF;

        INSERT INTO public.debt_settlements (
            id, family_id, debt_id, account_id, principal_amount, interest_fee_amount,
            interest_transaction_id, settlement_date, notes, created_by, created_at
        ) VALUES (
            v_new_id,
            p_family_id,
            COALESCE(v_id_map->>(v_rec->>'debt_id'), v_rec->>'debt_id')::uuid,
            COALESCE(v_id_map->>(v_rec->>'account_id'), v_rec->>'account_id')::uuid,
            (v_rec->>'principal_amount')::bigint,
            COALESCE((v_rec->>'interest_fee_amount')::bigint, 0),
            CASE
                WHEN NULLIF(v_rec->>'interest_transaction_id', '') IS NULL THEN NULL
                ELSE COALESCE(v_id_map->>(v_rec->>'interest_transaction_id'), v_rec->>'interest_transaction_id')::uuid
            END,
            (v_rec->>'settlement_date')::date,
            NULLIF(v_rec->>'notes', ''),
            v_creator,
            COALESCE((v_rec->>'created_at')::timestamptz, pg_catalog.clock_timestamp())
        );
        v_cnt_debt_settlements := v_cnt_debt_settlements + 1;
    END LOOP;

    -- Pastikan jika backup memiliki 0 kategori, benihkan kategori sistem default agar app tetap berfungsi
    IF v_cnt_categories = 0 THEN
        PERFORM public.internal_seed_family_categories(p_family_id);
    END IF;

    UPDATE public.families
    SET updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_family_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'RESTORE_COMPLETED',
        'family_id', p_family_id,
        'counts', pg_catalog.jsonb_build_object(
            'categories', v_cnt_categories,
            'accounts', v_cnt_accounts,
            'transactions', v_cnt_transactions,
            'budgets', v_cnt_budgets,
            'savings_goals', v_cnt_goals,
            'goal_allocations', v_cnt_goal_allocs,
            'bills', v_cnt_bills,
            'bill_payments', v_cnt_bill_payments,
            'debts', v_cnt_debts,
            'debt_settlements', v_cnt_debt_settlements
        )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.export_family_backup(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_family_backup(UUID, JSONB) TO authenticated;

-- Muat ulang schema cache PostgREST Supabase secara otomatis
NOTIFY pgrst, 'reload schema';
