-- ==============================================================================
-- Migration 04: RLS Helpers, Row Level Security Policies & Table/Column Privileges
-- ==============================================================================

-- 1. Helper Publik RLS: is_family_member (Parameter Tunggal Anti-Enumerasi)
CREATE OR REPLACE FUNCTION public.is_family_member(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.family_members fm
        WHERE fm.family_id = p_family_id 
          AND fm.user_id = (SELECT auth.uid())
    );
$$;

-- 2. Helper Publik RLS: has_family_role (Parameter Tunggal Anti-Enumerasi)
CREATE OR REPLACE FUNCTION public.has_family_role(p_family_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.family_members fm
        WHERE fm.family_id = p_family_id 
          AND fm.user_id = (SELECT auth.uid())
          AND fm.role = ANY(p_roles)
    );
$$;

-- 3. Helper Publik RLS: can_view_profile
CREATE OR REPLACE FUNCTION public.can_view_profile(p_target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (
        p_target_user_id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.family_members fm1
            JOIN public.family_members fm2 ON fm1.family_id = fm2.family_id
            WHERE fm1.user_id = (SELECT auth.uid())
              AND fm2.user_id = p_target_user_id
        )
    );
$$;

-- 4. Helper Internal RLS: is_family_member_internal
CREATE OR REPLACE FUNCTION public.is_family_member_internal(p_family_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.family_members fm
        WHERE fm.family_id = p_family_id AND fm.user_id = p_user_id
    );
$$;

-- 5. Aktifkan RLS di seluruh tabel
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Policy profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
USING (public.can_view_profile(id));

DROP POLICY IF EXISTS profiles_insert ON public.profiles;
CREATE POLICY profiles_insert ON public.profiles FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS profiles_delete ON public.profiles;
CREATE POLICY profiles_delete ON public.profiles FOR DELETE TO authenticated
USING (false);

-- Policy user_settings
DROP POLICY IF EXISTS user_settings_select ON public.user_settings;
CREATE POLICY user_settings_select ON public.user_settings FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_settings_insert ON public.user_settings;
CREATE POLICY user_settings_insert ON public.user_settings FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS user_settings_update ON public.user_settings;
CREATE POLICY user_settings_update ON public.user_settings FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_settings_delete ON public.user_settings;
CREATE POLICY user_settings_delete ON public.user_settings FOR DELETE TO authenticated
USING (false);

-- Policy families
DROP POLICY IF EXISTS families_select ON public.families;
CREATE POLICY families_select ON public.families FOR SELECT TO authenticated
USING (public.is_family_member(id));

DROP POLICY IF EXISTS families_insert ON public.families;
CREATE POLICY families_insert ON public.families FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS families_update ON public.families;
CREATE POLICY families_update ON public.families FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS families_delete ON public.families;
CREATE POLICY families_delete ON public.families FOR DELETE TO authenticated
USING (false);

-- Policy family_members
DROP POLICY IF EXISTS family_members_select ON public.family_members;
CREATE POLICY family_members_select ON public.family_members FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS family_members_insert ON public.family_members;
CREATE POLICY family_members_insert ON public.family_members FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS family_members_update ON public.family_members;
CREATE POLICY family_members_update ON public.family_members FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS family_members_delete ON public.family_members;
CREATE POLICY family_members_delete ON public.family_members FOR DELETE TO authenticated
USING (false);

-- Policy family_invitations (Tabel Dasar) - Privacy Hardened
DROP POLICY IF EXISTS family_invitations_select ON public.family_invitations;
CREATE POLICY family_invitations_select ON public.family_invitations FOR SELECT TO authenticated
USING (
    public.has_family_role(family_id, ARRAY['owner', 'admin'])
    OR lower(email) = lower(auth.jwt()->>'email')
);

DROP POLICY IF EXISTS family_invitations_insert ON public.family_invitations;
CREATE POLICY family_invitations_insert ON public.family_invitations FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS family_invitations_update ON public.family_invitations;
CREATE POLICY family_invitations_update ON public.family_invitations FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS family_invitations_delete ON public.family_invitations;
CREATE POLICY family_invitations_delete ON public.family_invitations FOR DELETE TO authenticated
USING (false);

-- Policy categories
DROP POLICY IF EXISTS categories_select ON public.categories;
CREATE POLICY categories_select ON public.categories FOR SELECT TO authenticated
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS categories_insert ON public.categories;
CREATE POLICY categories_insert ON public.categories FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS categories_update ON public.categories;
CREATE POLICY categories_update ON public.categories FOR UPDATE TO authenticated
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS categories_delete ON public.categories;
CREATE POLICY categories_delete ON public.categories FOR DELETE TO authenticated
USING (false);

-- 6. Hak Akses Tabel & Kolom (PostgreSQL Privilege Hardening)
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, avatar_url) ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE public.user_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_settings TO authenticated;
GRANT UPDATE (theme) ON TABLE public.user_settings TO authenticated;

REVOKE ALL ON TABLE public.families FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.families TO authenticated;

REVOKE ALL ON TABLE public.family_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.family_members TO authenticated;

-- token_hash dicabut mutlak dari SELECT
REVOKE ALL ON TABLE public.family_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, family_id, email, role, status, expires_at, invited_by, accepted_at, created_at)
ON TABLE public.family_invitations TO authenticated;

GRANT SELECT ON public.v_family_invitations TO authenticated;

REVOKE ALL ON TABLE public.categories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.categories TO authenticated;

-- Hak Eksekusi Helper RLS
GRANT EXECUTE ON FUNCTION public.is_family_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_family_role(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO authenticated;
