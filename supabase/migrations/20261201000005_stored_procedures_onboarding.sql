-- ==============================================================================
-- Migration 05: Onboarding Stored Procedures & Auth User Trigger
-- ==============================================================================

-- 1. Helper Internal: Seed 14 Kategori Default
CREATE OR REPLACE FUNCTION public.internal_seed_family_categories(p_family_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.categories (family_id, name, type, icon, color, is_system, is_archived, created_by)
    VALUES
        (p_family_id, 'Gaji',                'income',  'wallet',         '#10B981', true, false, null),
        (p_family_id, 'Bisnis & Freelance', 'income',  'briefcase',      '#3B82F6', true, false, null),
        (p_family_id, 'Investasi',          'income',  'trending-up',    '#8B5CF6', true, false, null),
        (p_family_id, 'Hadiah',             'income',  'gift',           '#EC4899', true, false, null),
        (p_family_id, 'Pemasukan Lainnya',  'income',  'plus-circle',    '#6B7280', true, false, null),
        (p_family_id, 'Makanan & Minuman',  'expense', 'utensils',       '#EF4444', true, false, null),
        (p_family_id, 'Transportasi',       'expense', 'car',            '#F97316', true, false, null),
        (p_family_id, 'Belanja',            'expense', 'shopping-bag',   '#F59E0B', true, false, null),
        (p_family_id, 'Tagihan & Utilitas', 'expense', 'zap',            '#6366F1', true, false, null),
        (p_family_id, 'Hiburan',            'expense', 'film',           '#14B8A6', true, false, null),
        (p_family_id, 'Kesehatan',          'expense', 'heart-pulse',    '#06B6D4', true, false, null),
        (p_family_id, 'Pendidikan',         'expense', 'graduation-cap', '#84CC16', true, false, null),
        (p_family_id, 'Biaya Admin Bank',   'expense', 'receipt',        '#9CA3AF', true, false, null),
        (p_family_id, 'Pengeluaran Lainnya','expense', 'minus-circle',   '#64748B', true, false, null)
    ON CONFLICT (family_id, type, lower(btrim(name))) WHERE (is_archived = false) DO NOTHING;
END;
$$;

-- 2. Trigger Function: handle_new_user()
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_raw_name TEXT;
    v_clean_name TEXT;
    v_avatar TEXT;
BEGIN
    v_raw_name := COALESCE(
        NULLIF(pg_catalog.regexp_replace(NEW.raw_user_meta_data->>'full_name', '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
        NULLIF(pg_catalog.regexp_replace(NEW.raw_user_meta_data->>'name', '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
        NULLIF(pg_catalog.regexp_replace(pg_catalog.split_part(NEW.email, '@', 1), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
        'user_' || pg_catalog.substr(NEW.id::text, 1, 8)
    );

    v_clean_name := v_raw_name;
    IF char_length(v_clean_name) > 100 THEN
        v_clean_name := pg_catalog.substr(v_clean_name, 1, 100);
    END IF;

    v_avatar := NEW.raw_user_meta_data->>'avatar_url';
    IF v_avatar IS NOT NULL AND v_avatar !~* '^https?://.+' THEN
        v_avatar := NULL;
    END IF;

    INSERT INTO public.profiles (id, full_name, avatar_url, created_at, updated_at)
    VALUES (NEW.id, v_clean_name, v_avatar, pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp());

    INSERT INTO public.user_settings (user_id, active_family_id, theme, created_at, updated_at)
    VALUES (NEW.id, NULL, 'system', pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp());

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. RPC 1: bootstrap_user_family
CREATE OR REPLACE FUNCTION public.bootstrap_user_family(
    p_force_create BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_active_id UUID;
    v_candidate RECORD;
    v_status TEXT;
    v_is_member BOOLEAN;
    v_profile_name TEXT;
    v_new_fam_id UUID;
    v_has_pending_inv BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    -- Tier 1 User Advisory Lock
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT active_family_id INTO v_active_id
    FROM public.user_settings
    WHERE user_id = auth.uid();

    IF v_active_id IS NOT NULL THEN
        SELECT lifecycle_status INTO v_status
        FROM public.families
        WHERE id = v_active_id
        FOR UPDATE;

        IF FOUND AND v_status <> 'permanently_archived' THEN
            SELECT EXISTS (
                SELECT 1 FROM public.family_members 
                WHERE family_id = v_active_id AND user_id = auth.uid()
            ) INTO v_is_member;

            IF v_is_member THEN
                IF v_status = 'active' THEN
                    RETURN pg_catalog.jsonb_build_object('status', 'READY', 'family_id', v_active_id);
                ELSE
                    RETURN pg_catalog.jsonb_build_object('status', 'ACTIVE_FAMILY_ARCHIVED', 'family_id', v_active_id);
                END IF;
            END IF;
        END IF;
    END IF;

    FOR v_candidate IN (
        SELECT fm.family_id
        FROM public.family_members fm
        JOIN public.families f ON f.id = fm.family_id
        WHERE fm.user_id = auth.uid() 
          AND f.lifecycle_status = 'active'
        ORDER BY fm.joined_at ASC, fm.family_id ASC
    ) LOOP
        SELECT lifecycle_status INTO v_status
        FROM public.families
        WHERE id = v_candidate.family_id
        FOR UPDATE;

        IF FOUND AND v_status = 'active' THEN
            SELECT EXISTS (
                SELECT 1 FROM public.family_members
                WHERE family_id = v_candidate.family_id AND user_id = auth.uid()
            ) INTO v_is_member;

            IF v_is_member THEN
                UPDATE public.user_settings 
                SET active_family_id = v_candidate.family_id, updated_at = pg_catalog.clock_timestamp()
                WHERE user_id = auth.uid();

                RETURN pg_catalog.jsonb_build_object('status', 'READY', 'family_id', v_candidate.family_id);
            END IF;
        END IF;
    END LOOP;

    FOR v_candidate IN (
        SELECT fm.family_id
        FROM public.family_members fm
        JOIN public.families f ON f.id = fm.family_id
        WHERE fm.user_id = auth.uid() 
          AND f.lifecycle_status = 'archived'
        ORDER BY fm.joined_at ASC, fm.family_id ASC
    ) LOOP
        SELECT lifecycle_status INTO v_status
        FROM public.families
        WHERE id = v_candidate.family_id
        FOR UPDATE;

        IF FOUND AND v_status = 'archived' THEN
            SELECT EXISTS (
                SELECT 1 FROM public.family_members
                WHERE family_id = v_candidate.family_id AND user_id = auth.uid()
            ) INTO v_is_member;

            IF v_is_member THEN
                UPDATE public.user_settings 
                SET active_family_id = v_candidate.family_id, updated_at = pg_catalog.clock_timestamp()
                WHERE user_id = auth.uid();

                RETURN pg_catalog.jsonb_build_object('status', 'ACTIVE_FAMILY_ARCHIVED', 'family_id', v_candidate.family_id);
            END IF;
        END IF;
    END LOOP;

    IF NOT p_force_create THEN
        SELECT EXISTS (
            SELECT 1 FROM public.family_invitations fi
            JOIN auth.users u ON lower(fi.email) = lower(u.email)
            WHERE u.id = auth.uid() 
              AND fi.status = 'pending' 
              AND fi.expires_at > pg_catalog.clock_timestamp()
        ) INTO v_has_pending_inv;

        IF v_has_pending_inv THEN
            RETURN pg_catalog.jsonb_build_object('status', 'PENDING_INVITATIONS_EXIST');
        END IF;
    END IF;

    SELECT full_name INTO v_profile_name FROM public.profiles WHERE id = auth.uid();
    IF v_profile_name IS NULL OR char_length(v_profile_name) < 1 THEN
        v_profile_name := 'Keluarga';
    ELSE
        v_profile_name := 'Keluarga ' || v_profile_name;
    END IF;

    IF char_length(v_profile_name) > 50 THEN
        v_profile_name := pg_catalog.substr(v_profile_name, 1, 50);
    END IF;

    INSERT INTO public.families (name, currency, lifecycle_status, created_at, updated_at)
    VALUES (v_profile_name, 'IDR', 'active', pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_fam_id;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);
    INSERT INTO public.family_members (family_id, user_id, role, joined_at)
    VALUES (v_new_fam_id, auth.uid(), 'owner', pg_catalog.clock_timestamp());

    PERFORM public.internal_seed_family_categories(v_new_fam_id);

    UPDATE public.user_settings 
    SET active_family_id = v_new_fam_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();

    RETURN pg_catalog.jsonb_build_object('status', 'FAMILY_CREATED', 'family_id', v_new_fam_id);
END;
$$;

-- 4. RPC 2: create_family
CREATE OR REPLACE FUNCTION public.create_family(
    p_family_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_new_fam_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_family_name);
    IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'INVALID_FAMILY_NAME: Must be between 2 and 50 characters' USING ERRCODE = '22000';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    INSERT INTO public.families (name, currency, lifecycle_status, created_at, updated_at)
    VALUES (v_clean_name, 'IDR', 'active', pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_fam_id;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);
    INSERT INTO public.family_members (family_id, user_id, role, joined_at)
    VALUES (v_new_fam_id, auth.uid(), 'owner', pg_catalog.clock_timestamp());

    PERFORM public.internal_seed_family_categories(v_new_fam_id);

    UPDATE public.user_settings 
    SET active_family_id = v_new_fam_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();

    RETURN pg_catalog.jsonb_build_object('status', 'FAMILY_CREATED', 'family_id', v_new_fam_id);
END;
$$;

-- 5. RPC 3: switch_active_family
CREATE OR REPLACE FUNCTION public.switch_active_family(
    p_family_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_status = 'permanently_archived' THEN
        RAISE EXCEPTION 'CANNOT_SWITCH_TO_TOMBSTONE' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    UPDATE public.user_settings 
    SET active_family_id = p_family_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();
END;
$$;

GRANT EXECUTE ON FUNCTION public.bootstrap_user_family(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_family(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.switch_active_family(UUID) TO authenticated;
