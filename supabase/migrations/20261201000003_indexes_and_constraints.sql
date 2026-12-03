-- ==============================================================================
-- Migration 03: Indexes, Constraints & Dual Invariant Constraint Triggers
-- ==============================================================================

-- 1. Index Lifecycle Status Families
CREATE INDEX idx_families_lifecycle_status ON public.families (lifecycle_status);

-- 2. Partial Unique Index & Lookup Indexes Family Members
CREATE UNIQUE INDEX idx_unique_active_owner ON public.family_members (family_id) WHERE (role = 'owner');
CREATE INDEX idx_family_members_user_role ON public.family_members (user_id, role);
CREATE INDEX idx_family_members_family_role ON public.family_members (family_id, role);

-- 3. Partial Unique Index & Lookup Indexes Family Invitations
CREATE UNIQUE INDEX idx_unique_pending_invitation_email ON public.family_invitations (family_id, lower(pg_catalog.btrim(email))) WHERE (status = 'pending');
CREATE UNIQUE INDEX idx_unique_pending_invitation_token ON public.family_invitations (token_hash) WHERE (status = 'pending');
CREATE INDEX idx_family_invitations_lookup ON public.family_invitations (lower(pg_catalog.btrim(email)), status, expires_at);

-- 4. Partial Unique Index & Lookup Indexes Categories
CREATE UNIQUE INDEX idx_unique_active_category_name ON public.categories (family_id, type, lower(pg_catalog.btrim(name))) WHERE (is_archived = FALSE);
CREATE INDEX idx_categories_family_type ON public.categories (family_id, type) WHERE (is_archived = FALSE);

-- 5. Trigger Function: enforce_family_owner_invariant()
CREATE OR REPLACE FUNCTION public.enforce_family_owner_invariant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fam_id UUID;
    v_status TEXT;
    v_member_count INTEGER;
    v_owner_count INTEGER;
BEGIN
    -- Tentukan target family_id berdasarkan tabel pemicu dan operasi (gunakan IF agar OLD/NEW tidak dievaluasi saat unassigned)
    IF TG_TABLE_NAME = 'family_members' THEN
        IF TG_OP = 'DELETE' THEN
            v_fam_id := OLD.family_id;
        ELSE
            v_fam_id := NEW.family_id;
        END IF;
    ELSIF TG_TABLE_NAME = 'families' THEN
        IF TG_OP = 'DELETE' THEN
            v_fam_id := OLD.id;
        ELSE
            v_fam_id := NEW.id;
        END IF;
    END IF;

    -- Evaluasi eksistensi keluarga (Aman terhadap CASCADE DELETE dari families)
    SELECT f.lifecycle_status INTO v_status
    FROM public.families f
    WHERE f.id = v_fam_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- Validasi Domain Lifecycle Status
    IF v_status NOT IN ('active', 'archived', 'permanently_archived') THEN
        RAISE EXCEPTION 'INVALID_LIFECYCLE_STATUS: Family % has unknown status %', v_fam_id, v_status
            USING ERRCODE = '22023';
    END IF;

    -- Hitung total anggota dan owner
    SELECT 
        pg_catalog.count(*),
        pg_catalog.count(*) FILTER (WHERE fm.role = 'owner')
    INTO v_member_count, v_owner_count
    FROM public.family_members fm
    WHERE fm.family_id = v_fam_id;

    -- Aturan 1: Permanent Archive (Tombstone) WAJIB TEPAT 0 ANGGOTA
    IF v_status = 'permanently_archived' THEN
        IF v_member_count <> 0 THEN
            RAISE EXCEPTION 'INVARIANT_VIOLATION: Permanently archived family % must have exactly 0 members, found %',
                v_fam_id, v_member_count USING ERRCODE = 'P0001';
        END IF;
        RETURN NULL;
    END IF;

    -- Aturan 2: Active & Normal Archived Family WAJIB >= 1 ANGGOTA dan TEPAT 1 OWNER
    IF v_member_count < 1 OR v_owner_count <> 1 THEN
        RAISE EXCEPTION 'INVARIANT_VIOLATION: Family % (status: %) must have at least 1 member and exactly 1 owner. Found % owners among % members.',
            v_fam_id, v_status, v_owner_count, v_member_count
            USING ERRCODE = 'P0001';
    END IF;

    RETURN NULL;
END;
$$;

-- 6. Pemasangan Dual Constraint Triggers (DEFERRABLE INITIALLY DEFERRED)
CREATE CONSTRAINT TRIGGER trg_enforce_owner_invariant
AFTER INSERT OR UPDATE OR DELETE ON public.family_members
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.enforce_family_owner_invariant();

CREATE CONSTRAINT TRIGGER trg_enforce_family_insert_invariant
AFTER INSERT ON public.families
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.enforce_family_owner_invariant();

CREATE CONSTRAINT TRIGGER trg_enforce_family_update_invariant
AFTER UPDATE OF lifecycle_status ON public.families
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.enforce_family_owner_invariant();
