-- ==============================================================================
-- Migration 01: Extensions, Helper Functions & DML Tripwire
-- ==============================================================================

-- 1. Aktifkan ekstensi pgcrypto di skema extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. Amankan skema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- 3. Kunci default privileges fungsi baru di skema public
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- 4. Helper Function: set_updated_at()
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
END;
$$;

-- 5. Trigger Function: protect_family_members_dml()
CREATE OR REPLACE FUNCTION public.protect_family_members_dml()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    -- Evaluasi session tripwire
    IF pg_catalog.current_setting('myfinance.allow_member_mutation', true) IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'DIRECT_DML_PROHIBITED: Table family_members can only be mutated via authorized RPCs'
            USING ERRCODE = '42501';
    END IF;

    -- Evaluasi Immutability family_id pada UPDATE
    IF TG_OP = 'UPDATE' THEN
        IF NEW.family_id IS DISTINCT FROM OLD.family_id THEN
            RAISE EXCEPTION 'IMMUTABLE_COLUMN: family_id cannot be modified in family_members'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Return percabangan eksplisit
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$;
