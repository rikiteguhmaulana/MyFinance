-- ==============================================================================
-- Migration 11: Phase 3 — Atomic Budget RPCs (Upsert, Update, Delete, Copy Month)
-- ==============================================================================

-- 1. RPC: upsert_budget (Owner & Admin pada keluarga aktif)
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
        RAISE EXCEPTION 'INVALID_PERIOD_MONTH: Expected YYYY-MM format' USING ERRCODE = '22000';
    END IF;

    IF p_limit_amount IS NULL OR p_limit_amount <= 0 THEN
        RAISE EXCEPTION 'INVALID_LIMIT_AMOUNT: Limit must be greater than 0' USING ERRCODE = '22023';
    END IF;

    IF p_alert_threshold_pct IS NULL OR p_alert_threshold_pct < 50 OR p_alert_threshold_pct > 100 THEN
        RAISE EXCEPTION 'INVALID_ALERT_THRESHOLD: Must be between 50 and 100' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

    -- Tier 1 User Advisory Lock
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
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Cannot manage budgets in archived family' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can manage budgets' USING ERRCODE = '42501';
    END IF;

    -- Validasi kategori adalah expense aktif milik keluarga ini
    SELECT type, is_archived INTO v_cat_type, v_cat_archived
    FROM public.categories
    WHERE id = p_category_id AND family_id = p_family_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_cat_archived THEN
        RAISE EXCEPTION 'CATEGORY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF v_cat_type <> 'expense' THEN
        RAISE EXCEPTION 'INVALID_BUDGET_CATEGORY: Budgets can only be set for expense categories' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.budgets (
        family_id, category_id, period_month, limit_amount, alert_threshold_pct,
        notes, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, p_category_id, p_period_month, p_limit_amount, p_alert_threshold_pct,
        v_clean_notes, auth.uid(), pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    )
    ON CONFLICT (family_id, category_id, period_month) DO UPDATE
    SET limit_amount = EXCLUDED.limit_amount,
        alert_threshold_pct = EXCLUDED.alert_threshold_pct,
        notes = EXCLUDED.notes,
        updated_at = pg_catalog.clock_timestamp()
    RETURNING id INTO v_budget_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BUDGET_SAVED', 'budget_id', v_budget_id);
END;
$$;

-- 2. RPC: update_budget (Owner & Admin)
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

    SELECT family_id INTO v_fam_id
    FROM public.budgets
    WHERE id = p_budget_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can update budgets' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.budgets WHERE id = p_budget_id AND family_id = v_fam_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.budgets
    SET limit_amount = p_limit_amount,
        alert_threshold_pct = p_alert_threshold_pct,
        notes = v_clean_notes,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_budget_id;

    RETURN pg_catalog.jsonb_build_object('status', 'BUDGET_UPDATED', 'budget_id', p_budget_id);
END;
$$;

-- 3. RPC: delete_budget (Owner & Admin)
CREATE OR REPLACE FUNCTION public.delete_budget(
    p_budget_id UUID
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
    FROM public.budgets
    WHERE id = p_budget_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUDGET_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can delete budgets' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.budgets WHERE id = p_budget_id AND family_id = v_fam_id;
END;
$$;

-- 4. RPC: copy_budgets_from_month (Salin anggaran aktif bulan sebelumnya ke bulan target)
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
    v_copied_count INTEGER;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_source_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR p_target_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'INVALID_PERIOD_MONTH' USING ERRCODE = '22000';
    END IF;

    IF p_source_month = p_target_month THEN
        RAISE EXCEPTION 'SAME_PERIOD_COPY: Source and target months must differ' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND OR v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can copy budgets' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.budgets (
        family_id, category_id, period_month, limit_amount, alert_threshold_pct,
        notes, created_by, created_at, updated_at
    )
    SELECT
        b.family_id,
        b.category_id,
        p_target_month,
        b.limit_amount,
        b.alert_threshold_pct,
        b.notes,
        auth.uid(),
        pg_catalog.clock_timestamp(),
        pg_catalog.clock_timestamp()
    FROM public.budgets b
    JOIN public.categories c ON c.id = b.category_id AND c.family_id = b.family_id
    WHERE b.family_id = p_family_id
      AND b.period_month = p_source_month
      AND c.type = 'expense'
      AND c.is_archived = false
    ON CONFLICT (family_id, category_id, period_month) DO NOTHING;

    GET DIAGNOSTICS v_copied_count = ROW_COUNT;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'BUDGETS_COPIED',
        'copied_count', v_copied_count
    );
END;
$$;

-- Pemberian Hak Eksekusi 4 RPC Phase 3 ke authenticated
GRANT EXECUTE ON FUNCTION public.upsert_budget(UUID, UUID, TEXT, BIGINT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_budget(UUID, BIGINT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_budget(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.copy_budgets_from_month(UUID, TEXT, TEXT) TO authenticated;
