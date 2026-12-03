-- ==============================================================================
-- Migration 07: Family & Category Management RPCs & Account Deletion Trigger
-- ==============================================================================

-- 1. RPC 8: update_family_info
CREATE OR REPLACE FUNCTION public.update_family_info(
    p_family_id UUID,
    p_name TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'INVALID_FAMILY_NAME: Must be between 2 and 50 characters' USING ERRCODE = '22000';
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Family info can only be updated for active families' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can update family info' USING ERRCODE = '42501';
    END IF;

    UPDATE public.families
    SET name = v_clean_name, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_family_id;
END;
$$;

-- 2. RPC 9: transfer_family_ownership
CREATE OR REPLACE FUNCTION public.transfer_family_ownership(
    p_family_id UUID,
    p_new_owner_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
    v_is_target_member BOOLEAN;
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Ownership transfer requires active family' USING ERRCODE = 'P0004';
    END IF;

    PERFORM 1 FROM public.family_members
    WHERE family_id = p_family_id 
      AND user_id IN (auth.uid(), p_new_owner_user_id)
    ORDER BY user_id ASC
    FOR UPDATE;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only the current active owner can transfer ownership' USING ERRCODE = '42501';
    END IF;

    IF auth.uid() = p_new_owner_user_id THEN
        RAISE EXCEPTION 'INVALID_TARGET: Target is already the owner' USING ERRCODE = 'P0005';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = p_new_owner_user_id
    ) INTO v_is_target_member;

    IF NOT v_is_target_member THEN
        RAISE EXCEPTION 'TARGET_NOT_MEMBER: Target user is not a member of this family' USING ERRCODE = 'P0002';
    END IF;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    -- UPDATE 1: Demote Owner lama menjadi Admin
    UPDATE public.family_members
    SET role = 'admin'
    WHERE family_id = p_family_id AND user_id = auth.uid();

    -- UPDATE 2: Promote target anggota menjadi Owner
    UPDATE public.family_members
    SET role = 'owner'
    WHERE family_id = p_family_id AND user_id = p_new_owner_user_id;
END;
$$;

-- 3. RPC 10: update_family_member_role
CREATE OR REPLACE FUNCTION public.update_family_member_role(
    p_family_id UUID,
    p_target_user_id UUID,
    p_new_role TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
    v_target_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF p_new_role NOT IN ('admin', 'member') THEN
        RAISE EXCEPTION 'INVALID_ROLE: Role must be admin or member' USING ERRCODE = '22023';
    END IF;

    IF auth.uid() = p_target_user_id THEN
        RAISE EXCEPTION 'CANNOT_MODIFY_SELF_ROLE' USING ERRCODE = 'P0005';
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Role updates require active family' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only the Owner can update member roles' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_target_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = p_target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TARGET_NOT_MEMBER' USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'owner' THEN
        RAISE EXCEPTION 'CANNOT_DEMOTE_OWNER_VIA_ROLE_UPDATE: Use transfer_family_ownership' USING ERRCODE = 'P0005';
    END IF;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    UPDATE public.family_members
    SET role = p_new_role
    WHERE family_id = p_family_id AND user_id = p_target_user_id;
END;
$$;

-- 4. RPC 11: remove_family_member
CREATE OR REPLACE FUNCTION public.remove_family_member(
    p_family_id UUID,
    p_target_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT;
    v_caller_role TEXT;
    v_target_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF auth.uid() = p_target_user_id THEN
        RAISE EXCEPTION 'CANNOT_REMOVE_SELF: Use leave_family instead' USING ERRCODE = 'P0005';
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Members can only be removed from active families' USING ERRCODE = 'P0004';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = auth.uid();

    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_target_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = p_target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TARGET_NOT_MEMBER' USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'owner' THEN
        RAISE EXCEPTION 'CANNOT_REMOVE_OWNER' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'owner' THEN
        NULL;
    ELSIF v_caller_role = 'admin' THEN
        IF v_target_role <> 'member' THEN
            RAISE EXCEPTION 'UNAUTHORIZED: Admin can only remove regular members' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'UNAUTHORIZED: Regular member cannot remove members' USING ERRCODE = '42501';
    END IF;

    UPDATE public.user_settings 
    SET active_family_id = NULL, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = p_target_user_id AND active_family_id = p_family_id;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    DELETE FROM public.family_members
    WHERE family_id = p_family_id AND user_id = p_target_user_id;
END;
$$;

-- 5. RPC 12: leave_family
CREATE OR REPLACE FUNCTION public.leave_family(
    p_family_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_role TEXT;
    v_total_members INTEGER;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || auth.uid()::text, 19890604::bigint)
    );

    SELECT lifecycle_status INTO v_fam_status
    FROM public.families
    WHERE id = p_family_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAMILY_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_fam_status = 'archived' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Cannot leave an archived family. Unarchive first.' USING ERRCODE = 'P0004';
    ELSIF v_fam_status = 'permanently_archived' THEN
        RAISE EXCEPTION 'FAMILY_ALREADY_TOMBSTONE' USING ERRCODE = 'P0004';
    END IF;

    PERFORM 1 FROM public.family_members
    WHERE family_id = p_family_id
    ORDER BY user_id ASC
    FOR UPDATE;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION 'NOT_A_MEMBER: Caller is not a member of this family' USING ERRCODE = '42501';
    END IF;

    SELECT pg_catalog.count(*) INTO v_total_members
    FROM public.family_members
    WHERE family_id = p_family_id;

    IF v_caller_role = 'owner' THEN
        IF v_total_members > 1 THEN
            RAISE EXCEPTION 'OWNER_CANNOT_LEAVE_WITH_MEMBERS: Ownership must be transferred before leaving' 
                USING ERRCODE = 'P0003';
        END IF;

        UPDATE public.families 
        SET lifecycle_status = 'permanently_archived', updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_family_id;

        UPDATE public.family_invitations
        SET status = 'revoked'
        WHERE family_id = p_family_id AND status = 'pending';

        UPDATE public.user_settings 
        SET active_family_id = NULL, updated_at = pg_catalog.clock_timestamp()
        WHERE user_id = auth.uid() AND active_family_id = p_family_id;

        PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);
        DELETE FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid();

        RETURN pg_catalog.jsonb_build_object('status', 'FAMILY_PERMANENTLY_ARCHIVED', 'family_id', p_family_id);
    ELSE
        UPDATE public.user_settings 
        SET active_family_id = NULL, updated_at = pg_catalog.clock_timestamp()
        WHERE user_id = auth.uid() AND active_family_id = p_family_id;

        PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);
        DELETE FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid();

        RETURN pg_catalog.jsonb_build_object('status', 'LEFT_FAMILY', 'family_id', p_family_id);
    END IF;
END;
$$;

-- 6. RPC 13: archive_family
CREATE OR REPLACE FUNCTION public.archive_family(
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Only active families can be archived' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner can archive family' USING ERRCODE = '42501';
    END IF;

    UPDATE public.families
    SET lifecycle_status = 'archived', updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_family_id;
END;
$$;

-- 7. RPC 14: unarchive_family
CREATE OR REPLACE FUNCTION public.unarchive_family(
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
        RAISE EXCEPTION 'CANNOT_UNARCHIVE_PERMANENT_TOMBSTONE' USING ERRCODE = 'P0004';
    ELSIF v_status <> 'archived' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ARCHIVED: Only archived families can be unarchived' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner can unarchive family' USING ERRCODE = '42501';
    END IF;

    UPDATE public.families
    SET lifecycle_status = 'active', updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_family_id;
END;
$$;

-- 8. RPC 15: create_category
CREATE OR REPLACE FUNCTION public.create_category(
    p_family_id UUID,
    p_name TEXT,
    p_type TEXT,
    p_icon TEXT,
    p_color TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_status TEXT;
    v_new_cat_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'INVALID_CATEGORY_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION 'INVALID_CATEGORY_TYPE' USING ERRCODE = '22023';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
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

    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Categories can only be created for active families' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.categories (
        family_id, name, type, icon, color, is_system, is_archived, created_by, created_at, updated_at
    ) VALUES (
        p_family_id, v_clean_name, p_type, p_icon, p_color, false, false, auth.uid(),
        pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_cat_id;

    RETURN pg_catalog.jsonb_build_object('status', 'CATEGORY_CREATED', 'category_id', v_new_cat_id);
END;
$$;

-- 9. RPC 16: update_category
CREATE OR REPLACE FUNCTION public.update_category(
    p_category_id UUID,
    p_name TEXT,
    p_icon TEXT,
    p_color TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_fam_id UUID;
    v_is_system BOOLEAN;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(p_name);
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'INVALID_CATEGORY_NAME' USING ERRCODE = '22000';
    END IF;

    IF p_color !~* '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'INVALID_COLOR_FORMAT' USING ERRCODE = '22000';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.categories
    WHERE id = p_category_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Categories can only be updated for active families' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can update categories' USING ERRCODE = '42501';
    END IF;

    SELECT is_system INTO v_is_system
    FROM public.categories
    WHERE id = p_category_id
    FOR UPDATE;

    IF v_is_system THEN
        UPDATE public.categories
        SET icon = p_icon, color = p_color, updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_category_id;
    ELSE
        UPDATE public.categories
        SET name = v_clean_name, icon = p_icon, color = p_color, updated_at = pg_catalog.clock_timestamp()
        WHERE id = p_category_id;
    END IF;

    RETURN pg_catalog.jsonb_build_object('status', 'CATEGORY_UPDATED', 'category_id', p_category_id);
END;
$$;

-- 10. RPC 17: archive_category
CREATE OR REPLACE FUNCTION public.archive_category(
    p_category_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_is_system BOOLEAN;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.categories
    WHERE id = p_category_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED: Categories can only be archived in active families' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = v_fam_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can archive categories' USING ERRCODE = '42501';
    END IF;

    SELECT is_system INTO v_is_system
    FROM public.categories
    WHERE id = p_category_id
    FOR UPDATE;

    IF v_is_system THEN
        RAISE EXCEPTION 'CANNOT_ARCHIVE_SYSTEM_CATEGORY' USING ERRCODE = 'P0005';
    END IF;

    UPDATE public.categories
    SET is_archived = true, updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_category_id;
END;
$$;

-- 11. Trigger Function: handle_user_account_deletion()
CREATE OR REPLACE FUNCTION public.handle_user_account_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_init_fam_ids UUID[];
    v_post_fam_ids UUID[];
    v_fam RECORD;
    v_member_count INTEGER;
    v_current_role TEXT;
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('user_trx:' || OLD.id::text, 19890604::bigint)
    );

    SELECT pg_catalog.array_agg(fm.family_id ORDER BY fm.family_id ASC)
    INTO v_init_fam_ids
    FROM public.family_members fm
    WHERE fm.user_id = OLD.id;

    IF v_init_fam_ids IS NOT NULL THEN
        PERFORM 1 FROM public.families f
        WHERE f.id = ANY(v_init_fam_ids)
        ORDER BY f.id ASC FOR UPDATE;

        PERFORM 1 FROM public.family_members fm
        WHERE fm.family_id = ANY(v_init_fam_ids)
        ORDER BY fm.family_id ASC, fm.user_id ASC FOR UPDATE;

        SELECT pg_catalog.array_agg(fm.family_id ORDER BY fm.family_id ASC)
    INTO v_post_fam_ids
        FROM public.family_members fm
        WHERE fm.user_id = OLD.id;

        IF v_init_fam_ids IS DISTINCT FROM v_post_fam_ids THEN
            RAISE EXCEPTION 'CONCURRENT_MEMBERSHIP_MUTATION: Membership changed during account deletion'
                USING ERRCODE = '40001';
        END IF;

        FOR v_fam IN (
            SELECT f.id, f.lifecycle_status
            FROM public.families f
            WHERE f.id = ANY(v_post_fam_ids)
            ORDER BY f.id ASC
        ) LOOP
            SELECT fm.role INTO v_current_role
            FROM public.family_members fm
            WHERE fm.family_id = v_fam.id AND fm.user_id = OLD.id;

            IF v_current_role = 'owner' THEN
                SELECT pg_catalog.count(*) INTO v_member_count
                FROM public.family_members fm
                WHERE fm.family_id = v_fam.id;

                IF v_member_count > 1 THEN
                    RAISE EXCEPTION 'CANNOT_DELETE_ACTIVE_OWNER: User is Owner of family % with other members. Transfer ownership first.',
                        v_fam.id USING ERRCODE = 'P0003';
                END IF;

                UPDATE public.families 
                SET lifecycle_status = 'permanently_archived', updated_at = pg_catalog.clock_timestamp()
                WHERE id = v_fam.id;

                UPDATE public.family_invitations
                SET status = 'revoked'
                WHERE family_id = v_fam.id AND status = 'pending';
            END IF;
        END LOOP;
    END IF;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
BEFORE DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_user_account_deletion();

-- Pemberian Hak Eksekusi 17 RPC
GRANT EXECUTE ON FUNCTION public.update_family_info(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_family_ownership(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_family_member_role(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_family_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_family(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_family(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unarchive_family(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_category(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_category(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_category(UUID) TO authenticated;
