-- ==============================================================================
-- Migration 06: Invitation Stored Procedures (Create, Accept & Cancel)
-- ==============================================================================

-- 1. RPC 4: create_family_invitation
CREATE OR REPLACE FUNCTION public.create_family_invitation(
    p_family_id UUID,
    p_email TEXT,
    p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_email TEXT;
    v_fam_status TEXT;
    v_raw_token TEXT;
    v_token_hash TEXT;
    v_new_inv_id UUID;
    v_expired_inv_id UUID;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_clean_email := pg_catalog.lower(pg_catalog.btrim(p_email));
    IF v_clean_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
        RAISE EXCEPTION 'INVALID_EMAIL_FORMAT' USING ERRCODE = '22000';
    END IF;

    IF p_role NOT IN ('admin', 'member') THEN
        RAISE EXCEPTION 'INVALID_INVITATION_ROLE: Only admin or member can be invited' USING ERRCODE = '22023';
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

    IF v_fam_status <> 'active' THEN
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Invitations can only be issued for active families' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Only Owner or Admin can issue invitations' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.family_members fm
        JOIN auth.users u ON u.id = fm.user_id
        WHERE fm.family_id = p_family_id AND pg_catalog.lower(u.email) = v_clean_email
    ) THEN
        RAISE EXCEPTION 'USER_ALREADY_MEMBER' USING ERRCODE = 'P0005';
    END IF;

    FOR v_expired_inv_id IN (
        SELECT id FROM public.family_invitations
        WHERE family_id = p_family_id 
          AND lower(btrim(email)) = v_clean_email 
          AND status = 'pending' 
          AND expires_at <= pg_catalog.clock_timestamp()
        ORDER BY id ASC
        FOR UPDATE
    ) LOOP
        UPDATE public.family_invitations
        SET status = 'expired'
        WHERE id = v_expired_inv_id;
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM public.family_invitations
        WHERE family_id = p_family_id 
          AND lower(btrim(email)) = v_clean_email 
          AND status = 'pending' 
          AND expires_at > pg_catalog.clock_timestamp()
    ) THEN
        RAISE EXCEPTION 'PENDING_INVITATION_EXISTS: Active pending invitation already exists for this email' 
            USING ERRCODE = '23505';
    END IF;

    v_raw_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
    v_token_hash := pg_catalog.encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

    INSERT INTO public.family_invitations (
        family_id, email, role, token_hash, status, expires_at, invited_by, created_at
    ) VALUES (
        p_family_id,
        v_clean_email,
        p_role,
        v_token_hash,
        'pending',
        pg_catalog.clock_timestamp() + INTERVAL '7 days',
        auth.uid(),
        pg_catalog.clock_timestamp()
    ) RETURNING id INTO v_new_inv_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'INVITATION_CREATED',
        'invitation_id', v_new_inv_id,
        'raw_token', v_raw_token
    );
END;
$$;

-- 2. RPC 5: accept_family_invitation_by_token
CREATE OR REPLACE FUNCTION public.accept_family_invitation_by_token(
    p_raw_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token_hash TEXT;
    v_inv_id UUID;
    v_fam_id UUID;
    v_role TEXT;
    v_email TEXT;
    v_status TEXT;
    v_expires_at TIMESTAMPTZ;
    v_caller_email TEXT;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_caller_email := pg_catalog.lower(pg_catalog.btrim(auth.jwt()->>'email'));
    IF v_caller_email IS NULL OR char_length(v_caller_email) < 1 THEN
        RAISE EXCEPTION 'UNAUTHENTICATED_OR_NO_EMAIL' USING ERRCODE = '42501';
    END IF;

    v_token_hash := pg_catalog.encode(extensions.digest(p_raw_token, 'sha256'), 'hex');

    SELECT id, family_id INTO v_inv_id, v_fam_id
    FROM public.family_invitations
    WHERE token_hash = v_token_hash;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVITATION_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Invitations can only be accepted for active families' USING ERRCODE = 'P0004';
    END IF;

    SELECT id, email, role, status, expires_at
    INTO v_inv_id, v_email, v_role, v_status, v_expires_at
    FROM public.family_invitations
    WHERE id = v_inv_id
    FOR UPDATE;

    IF v_status = 'accepted' THEN
        RAISE EXCEPTION 'INVITATION_ALREADY_ACCEPTED' USING ERRCODE = 'P0005';
    ELSIF v_status = 'revoked' THEN
        RAISE EXCEPTION 'INVITATION_REVOKED' USING ERRCODE = 'P0005';
    ELSIF v_status = 'expired' OR v_expires_at <= pg_catalog.clock_timestamp() THEN
        UPDATE public.family_invitations SET status = 'expired' WHERE id = v_inv_id;
        RETURN pg_catalog.jsonb_build_object('status', 'INVITATION_EXPIRED');
    END IF;

    IF v_caller_email IS DISTINCT FROM lower(btrim(v_email)) THEN
        RAISE EXCEPTION 'EMAIL_MISMATCH: Invitation is bound to another email address' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = v_fam_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'ALREADY_MEMBER: User is already a member of this family' USING ERRCODE = 'P0005';
    END IF;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    INSERT INTO public.family_members (family_id, user_id, role, joined_at)
    VALUES (v_fam_id, auth.uid(), v_role, pg_catalog.clock_timestamp());

    UPDATE public.family_invitations 
    SET status = 'accepted', accepted_at = pg_catalog.clock_timestamp()
    WHERE id = v_inv_id;

    UPDATE public.user_settings 
    SET active_family_id = v_fam_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();

    RETURN pg_catalog.jsonb_build_object('status', 'INVITATION_ACCEPTED', 'family_id', v_fam_id);
END;
$$;

-- 3. RPC 6: accept_family_invitation_by_id
CREATE OR REPLACE FUNCTION public.accept_family_invitation_by_id(
    p_invitation_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_role TEXT;
    v_email TEXT;
    v_status TEXT;
    v_expires_at TIMESTAMPTZ;
    v_caller_email TEXT;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    v_caller_email := pg_catalog.lower(pg_catalog.btrim(auth.jwt()->>'email'));
    IF v_caller_email IS NULL OR char_length(v_caller_email) < 1 THEN
        RAISE EXCEPTION 'UNAUTHENTICATED_OR_NO_EMAIL' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.family_invitations
    WHERE id = p_invitation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVITATION_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Invitations can only be accepted for active families' USING ERRCODE = 'P0004';
    END IF;

    SELECT email, role, status, expires_at
    INTO v_email, v_role, v_status, v_expires_at
    FROM public.family_invitations
    WHERE id = p_invitation_id
    FOR UPDATE;

    IF v_status = 'accepted' THEN
        RAISE EXCEPTION 'INVITATION_ALREADY_ACCEPTED' USING ERRCODE = 'P0005';
    ELSIF v_status = 'revoked' THEN
        RAISE EXCEPTION 'INVITATION_REVOKED' USING ERRCODE = 'P0005';
    ELSIF v_status = 'expired' OR v_expires_at <= pg_catalog.clock_timestamp() THEN
        UPDATE public.family_invitations SET status = 'expired' WHERE id = p_invitation_id;
        RETURN pg_catalog.jsonb_build_object('status', 'INVITATION_EXPIRED');
    END IF;

    IF v_caller_email IS DISTINCT FROM lower(btrim(v_email)) THEN
        RAISE EXCEPTION 'EMAIL_MISMATCH: Invitation is bound to another email address' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.family_members 
        WHERE family_id = v_fam_id AND user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'ALREADY_MEMBER: User is already a member of this family' USING ERRCODE = 'P0005';
    END IF;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);

    INSERT INTO public.family_members (family_id, user_id, role, joined_at)
    VALUES (v_fam_id, auth.uid(), v_role, pg_catalog.clock_timestamp());

    UPDATE public.family_invitations 
    SET status = 'accepted', accepted_at = pg_catalog.clock_timestamp()
    WHERE id = p_invitation_id;

    UPDATE public.user_settings 
    SET active_family_id = v_fam_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();

    RETURN pg_catalog.jsonb_build_object('status', 'INVITATION_ACCEPTED', 'family_id', v_fam_id);
END;
$$;

-- 4. RPC 7: cancel_family_invitation
CREATE OR REPLACE FUNCTION public.cancel_family_invitation(
    p_invitation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_invited_by UUID;
    v_caller_role TEXT;
    v_inv_status TEXT;
    v_fam_status TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

    SELECT family_id INTO v_fam_id
    FROM public.family_invitations
    WHERE id = p_invitation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVITATION_NOT_FOUND' USING ERRCODE = 'P0002';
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
        RAISE EXCEPTION 'FAMILY_NOT_ACTIVE: Only active families can cancel invitations' USING ERRCODE = 'P0004';
    END IF;

    SELECT invited_by, status INTO v_invited_by, v_inv_status
    FROM public.family_invitations
    WHERE id = p_invitation_id
    FOR UPDATE;

    IF v_inv_status <> 'pending' THEN
        RAISE EXCEPTION 'CANNOT_CANCEL_NON_PENDING_INVITATION' USING ERRCODE = 'P0005';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = v_fam_id AND user_id = auth.uid();

    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'NOT_A_FAMILY_MEMBER' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'owner' THEN
        NULL;
    ELSIF v_caller_role = 'admin' THEN
        IF v_invited_by IS DISTINCT FROM auth.uid() THEN
            RAISE EXCEPTION 'UNAUTHORIZED: Admin can only cancel invitations they created' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'UNAUTHORIZED: Member cannot cancel invitations' USING ERRCODE = '42501';
    END IF;

    UPDATE public.family_invitations
    SET status = 'revoked'
    WHERE id = p_invitation_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_family_invitation(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_family_invitation_by_token(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_family_invitation_by_id(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_family_invitation(UUID) TO authenticated;
