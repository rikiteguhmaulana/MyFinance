-- ==============================================================================
-- Migration 02: Core Tables, Foreign Keys & Sanitized View
-- ==============================================================================

-- 1. Tabel families
CREATE TABLE public.families (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(name)) BETWEEN 2 AND 50),
    currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR')),
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'archived', 'permanently_archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

CREATE TRIGGER trg_families_set_updated_at
BEFORE UPDATE ON public.families
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Tabel profiles
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(full_name)) BETWEEN 1 AND 100),
    avatar_url TEXT CHECK (avatar_url IS NULL OR avatar_url ~* '^https?://.+'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

CREATE TRIGGER trg_profiles_set_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Tabel user_settings
CREATE TABLE public.user_settings (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    active_family_id UUID NULL REFERENCES public.families(id) ON DELETE SET NULL,
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

CREATE TRIGGER trg_user_settings_set_updated_at
BEFORE UPDATE ON public.user_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Tabel family_members
CREATE TABLE public.family_members (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    CONSTRAINT uq_family_members_family_user UNIQUE (family_id, user_id)
);

CREATE TRIGGER trg_protect_family_members
BEFORE INSERT OR UPDATE OR DELETE ON public.family_members
FOR EACH ROW EXECUTE FUNCTION public.protect_family_members_dml();

-- 5. Tabel family_invitations
CREATE TABLE public.family_invitations (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    email TEXT NOT NULL CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    token_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
    expires_at TIMESTAMPTZ NOT NULL,
    invited_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL, -- Audit trail retention
    accepted_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

-- Sanitized View dengan security_invoker = true
CREATE OR REPLACE VIEW public.v_family_invitations 
WITH (security_invoker = true) AS
SELECT 
    id, family_id, email, role, status, expires_at, invited_by, accepted_at, created_at
FROM public.family_invitations;

-- 6. Tabel categories
CREATE TABLE public.categories (
    id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 50),
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    icon TEXT NOT NULL CHECK (char_length(icon) BETWEEN 1 AND 50),
    color TEXT NOT NULL CHECK (color ~* '^#[0-9A-Fa-f]{6}$'),
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

CREATE TRIGGER trg_categories_set_updated_at
BEFORE UPDATE ON public.categories
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
