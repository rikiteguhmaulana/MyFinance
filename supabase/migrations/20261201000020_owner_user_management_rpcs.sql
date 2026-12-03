-- ==============================================================================
-- Migration 20: Owner-Only User Management RPCs (View Login/Join Timestamps, Edit, Remove)
-- ==============================================================================

-- 1. RPC: get_family_users_for_owner (KHUSUS OWNER — menampilkan email, tgl & waktu bergabung, serta terakhir login)
CREATE OR REPLACE FUNCTION public.get_family_users_for_owner(
    p_family_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    -- Verifikasi ketat: HANYA Owner keluarga aktif yang boleh mengakses
    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id
          AND user_id = auth.uid()
          AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Family Owner can view managed users and login timestamps'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
                'member_id', fm.id,
                'user_id', fm.user_id,
                'role', fm.role,
                'joined_at', fm.joined_at,
                'full_name', COALESCE(p.full_name, u.raw_user_meta_data->>'full_name', u.email, 'Pengguna'),
                'avatar_url', p.avatar_url,
                'email', COALESCE(u.email, ''),
                'last_sign_in_at', u.last_sign_in_at,
                'account_created_at', u.created_at,
                'auth_provider', COALESCE(u.raw_app_meta_data->>'provider', 'email')
            )
            ORDER BY
                CASE fm.role
                    WHEN 'owner' THEN 0
                    WHEN 'admin' THEN 1
                    ELSE 2
                END,
                fm.joined_at ASC
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM public.family_members fm
    LEFT JOIN public.profiles p ON p.id = fm.user_id
    LEFT JOIN auth.users u ON u.id = fm.user_id
    WHERE fm.family_id = p_family_id;

    RETURN v_result;
END;
$$;

-- 2. RPC: owner_update_family_user (KHUSUS OWNER — edit nama lengkap & peran pengguna)
CREATE OR REPLACE FUNCTION public.owner_update_family_user(
    p_family_id UUID,
    p_target_user_id UUID,
    p_full_name TEXT,
    p_new_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT;
    v_fam_status TEXT;
    v_target_role TEXT;
    v_final_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_name := pg_catalog.btrim(COALESCE(p_full_name, ''));
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 100 THEN
        RAISE EXCEPTION 'INVALID_FULL_NAME: Nama lengkap harus antara 1 hingga 100 karakter'
            USING ERRCODE = '22000';
    END IF;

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

    -- Verifikasi ketat: HANYA Owner
    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id
          AND user_id = auth.uid()
          AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Family Owner can edit users' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Lock target membership
    SELECT role INTO v_target_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = p_target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TARGET_NOT_MEMBER' USING ERRCODE = 'P0002';
    END IF;

    -- Update nama profil pengguna
    UPDATE public.profiles
    SET full_name = v_clean_name,
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_target_user_id;

    v_final_role := v_target_role;

    -- Update peran jika dikirim dan target bukan owner
    IF p_new_role IS NOT NULL AND p_new_role <> v_target_role THEN
        IF v_target_role = 'owner' THEN
            RAISE EXCEPTION 'CANNOT_DEMOTE_OWNER: Gunakan Transfer Kepemilikan di Pengaturan Keluarga untuk mengubah Owner'
                USING ERRCODE = 'P0005';
        END IF;

        IF p_new_role NOT IN ('admin', 'member') THEN
            RAISE EXCEPTION 'INVALID_ROLE: Peran harus admin atau member' USING ERRCODE = '22023';
        END IF;

        PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

        UPDATE public.family_members
        SET role = p_new_role
        WHERE family_id = p_family_id AND user_id = p_target_user_id;

        v_final_role := p_new_role;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'USER_UPDATED',
        'user_id', p_target_user_id,
        'full_name', v_clean_name,
        'role', v_final_role
    );
END;
$$;

-- 3. RPC: owner_remove_family_user (KHUSUS OWNER — hapus/keluarkan pengguna dari keluarga & cabut sesi keluarga aktif)
CREATE OR REPLACE FUNCTION public.owner_remove_family_user(
    p_family_id UUID,
    p_target_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_status TEXT;
    v_target_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    IF auth.uid() = p_target_user_id THEN
        RAISE EXCEPTION 'CANNOT_REMOVE_SELF: Owner tidak dapat menghapus dirinya sendiri dari halaman ini'
            USING ERRCODE = 'P0005';
    END IF;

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

    -- Verifikasi ketat: HANYA Owner
    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id
          AND user_id = auth.uid()
          AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Family Owner can remove users' USING ERRCODE = '42501';
    END IF;

    -- Tier 3 Lock target membership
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

    -- Kosongkan active_family_id target agar akses ke keluarga ini langsung terputus
    UPDATE public.user_settings
    SET active_family_id = NULL,
        updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = p_target_user_id AND active_family_id = p_family_id;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    DELETE FROM public.family_members
    WHERE family_id = p_family_id AND user_id = p_target_user_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'USER_REMOVED',
        'user_id', p_target_user_id
    );
END;
$$;

-- Pemberian hak eksekusi ke authenticated (otorisasi Owner tetap ditegakkan ketat di dalam setiap RPC)
GRANT EXECUTE ON FUNCTION public.get_family_users_for_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_update_family_user(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_remove_family_user(UUID, UUID) TO authenticated;
