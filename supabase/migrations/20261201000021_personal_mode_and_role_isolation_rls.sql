-- ==============================================================================
-- Migration 21: Personal Mode vs Ruang Keluarga + Strict 3-Tier RLS
-- Model:
--   - New user starts in Personal Mode ('personal') — NOT a Ruang Keluarga until activated.
--   - Owner (Bapak): Full access (view & manage ALL records in workspace).
--   - Admin (Ibu)  : View ALL (Owner + Admin + Member), manage Admin & Member ONLY (read-only on Owner).
--   - Member (Anak): View & manage ONLY their OWN personal accounts/transactions/budgets/bills/debts/goals.
-- ==============================================================================

-- 1. Tambah kolom workspace_mode pada public.families
ALTER TABLE public.families
    ADD COLUMN IF NOT EXISTS workspace_mode TEXT;

-- Backfill keluarga yang sudah ada:
-- Jika sudah punya > 1 anggota, atau punya undangan, atau namanya diawali 'Keluarga', tandai sebagai 'family'
UPDATE public.families f
SET workspace_mode = CASE
    WHEN (SELECT count(*) FROM public.family_members fm WHERE fm.family_id = f.id) > 1
      OR EXISTS (SELECT 1 FROM public.family_invitations fi WHERE fi.family_id = f.id)
      OR lower(pg_catalog.btrim(f.name)) LIKE 'keluarga%'
    THEN 'family'
    ELSE 'personal'
END
WHERE workspace_mode IS NULL;

ALTER TABLE public.families
    ALTER COLUMN workspace_mode SET DEFAULT 'personal',
    ALTER COLUMN workspace_mode SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_families_workspace_mode'
          AND conrelid = 'public.families'::regclass
    ) THEN
        ALTER TABLE public.families
        ADD CONSTRAINT chk_families_workspace_mode CHECK (workspace_mode IN ('personal', 'family'));
    END IF;
END $$;

-- 2. Perbarui indeks unik accounts agar Member bisa membuat dompet bernama sama (mis. "Cash" / "BRI") tanpa bentrok dengan Owner
DROP INDEX IF EXISTS public.idx_unique_active_account_name;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_account_name_per_owner
    ON public.accounts (family_id, COALESCE(created_by, '00000000-0000-0000-0000-000000000000'::uuid), lower(pg_catalog.btrim(name)))
    WHERE (is_archived = FALSE);

-- 3. Perbarui indeks unik budgets agar anggaran pribadi Member tidak bentrok dengan anggaran Owner/Admin
ALTER TABLE public.budgets
    DROP CONSTRAINT IF EXISTS uq_budgets_family_category_period;

CREATE UNIQUE INDEX IF NOT EXISTS uq_budgets_family_creator_category_period
    ON public.budgets (family_id, COALESCE(created_by, '00000000-0000-0000-0000-000000000000'::uuid), category_id, period_month);

-- 4. Helper Keamanan Terpusat (Bapak = Owner, Ibu = Admin, Anak = Member)

-- 4a. Apakah caller boleh MELIHAT baris data ini?
CREATE OR REPLACE FUNCTION public.can_view_family_record(
    p_family_id UUID,
    p_created_by UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT role INTO v_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = auth.uid();

    IF v_role IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Owner & Admin melihat semua data di ruang keluarga
    IF v_role IN ('owner', 'admin') THEN
        RETURN TRUE;
    END IF;

    -- Member (Anak) HANYA melihat data miliknya sendiri
    RETURN p_created_by IS NOT DISTINCT FROM auth.uid();
END;
$$;

-- 4b. Apakah caller boleh MENGEDIT / MENGHAPUS / MENGGUNAKAN baris data/akun ini?
CREATE OR REPLACE FUNCTION public.can_manage_family_record(
    p_family_id UUID,
    p_created_by UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller_role TEXT;
    v_creator_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT role INTO v_caller_role
    FROM public.family_members
    WHERE family_id = p_family_id AND user_id = auth.uid();

    IF v_caller_role IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Owner (Bapak): Full akses ke semua data (Owner, Admin, Member)
    IF v_caller_role = 'owner' THEN
        RETURN TRUE;
    END IF;

    -- Member (Anak): HANYA boleh mengelola data miliknya sendiri
    IF v_caller_role = 'member' THEN
        RETURN p_created_by IS NOT DISTINCT FROM auth.uid();
    END IF;

    -- Admin (Ibu): Boleh mengelola data miliknya sendiri & Member, TIDAK BOLEH mengedit/hapus data milik Owner
    IF v_caller_role = 'admin' THEN
        IF p_created_by IS NOT DISTINCT FROM auth.uid() THEN
            RETURN TRUE;
        END IF;

        IF p_created_by IS NULL THEN
            RETURN FALSE;
        END IF;

        SELECT role INTO v_creator_role
        FROM public.family_members
        WHERE family_id = p_family_id AND user_id = p_created_by;

        IF v_creator_role = 'owner' THEN
            RETURN FALSE;
        END IF;

        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_view_family_record(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_family_record(UUID, UUID) TO authenticated;

-- 5. Terapkan RLS SELECT ketat pada seluruh tabel finansial (Isolasi total Member dari data Owner/Admin)

-- accounts
DROP POLICY IF EXISTS accounts_select ON public.accounts;
CREATE POLICY accounts_select ON public.accounts FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- transactions
DROP POLICY IF EXISTS transactions_select ON public.transactions;
CREATE POLICY transactions_select ON public.transactions FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- budgets
DROP POLICY IF EXISTS budgets_select ON public.budgets;
CREATE POLICY budgets_select ON public.budgets FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- savings_goals
DROP POLICY IF EXISTS savings_goals_select ON public.savings_goals;
CREATE POLICY savings_goals_select ON public.savings_goals FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- goal_allocations (cek via parent savings_goals)
DROP POLICY IF EXISTS goal_allocations_select ON public.goal_allocations;
CREATE POLICY goal_allocations_select ON public.goal_allocations FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.savings_goals g
        WHERE g.id = goal_allocations.goal_id
          AND g.family_id = goal_allocations.family_id
          AND public.can_view_family_record(g.family_id, g.created_by)
    )
);

-- bills
DROP POLICY IF EXISTS bills_select ON public.bills;
CREATE POLICY bills_select ON public.bills FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- bill_payments (cek via parent bills)
DROP POLICY IF EXISTS bill_payments_select ON public.bill_payments;
CREATE POLICY bill_payments_select ON public.bill_payments FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.bills b
        WHERE b.id = bill_payments.bill_id
          AND b.family_id = bill_payments.family_id
          AND public.can_view_family_record(b.family_id, b.created_by)
    )
);

-- debts
DROP POLICY IF EXISTS debts_select ON public.debts;
CREATE POLICY debts_select ON public.debts FOR SELECT TO authenticated
USING (public.can_view_family_record(family_id, created_by));

-- debt_settlements (cek via parent debts)
DROP POLICY IF EXISTS debt_settlements_select ON public.debt_settlements;
CREATE POLICY debt_settlements_select ON public.debt_settlements FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.debts d
        WHERE d.id = debt_settlements.debt_id
          AND d.family_id = debt_settlements.family_id
          AND public.can_view_family_record(d.family_id, d.created_by)
    )
);

-- 6. Update bootstrap_user_family: user baru mulai di Mode Pribadi ('personal'), BUKAN Ruang Keluarga!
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
    v_new_fam_id UUID;
    v_has_pending_inv BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
    END IF;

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

    -- User baru mulai dengan Ruang Keuangan Pribadi (workspace_mode = 'personal')
    INSERT INTO public.families (name, currency, lifecycle_status, workspace_mode, created_at, updated_at)
    VALUES ('Keuangan Pribadi', 'IDR', 'active', 'personal', pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    RETURNING id INTO v_new_fam_id;

    PERFORM pg_catalog.set_config('myfinance.allow_member_mutation', 'true', true);
    INSERT INTO public.family_members (family_id, user_id, role, joined_at)
    VALUES (v_new_fam_id, auth.uid(), 'owner', pg_catalog.clock_timestamp());

    PERFORM public.internal_seed_family_categories(v_new_fam_id);

    UPDATE public.user_settings
    SET active_family_id = v_new_fam_id, updated_at = pg_catalog.clock_timestamp()
    WHERE user_id = auth.uid();

    RETURN pg_catalog.jsonb_build_object('status', 'PERSONAL_WORKSPACE_CREATED', 'family_id', v_new_fam_id);
END;
$$;

-- 7. Update create_family: saat user membuat Ruang Keluarga baru secara eksplisit, tandai workspace_mode = 'family'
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

    INSERT INTO public.families (name, currency, lifecycle_status, workspace_mode, created_at, updated_at)
    VALUES (v_clean_name, 'IDR', 'active', 'family', pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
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

-- 8. RPC Baru: enable_family_workspace (Mengaktifkan fitur Ruang Keluarga dari Mode Pribadi)
CREATE OR REPLACE FUNCTION public.enable_family_workspace(
    p_family_id UUID,
    p_family_name TEXT
)
RETURNS JSONB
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

    v_clean_name := pg_catalog.btrim(COALESCE(p_family_name, ''));
    IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 50 THEN
        RAISE EXCEPTION 'INVALID_FAMILY_NAME: Nama Ruang Keluarga harus antara 2 hingga 50 karakter' USING ERRCODE = '22000';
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
        RAISE EXCEPTION 'FAMILY_IS_ARCHIVED' USING ERRCODE = 'P0004';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.family_members
        WHERE family_id = p_family_id AND user_id = auth.uid() AND role = 'owner'
    ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Hanya Owner yang dapat mengaktifkan Ruang Keluarga' USING ERRCODE = '42501';
    END IF;

    UPDATE public.families
    SET name = v_clean_name,
        workspace_mode = 'family',
        updated_at = pg_catalog.clock_timestamp()
    WHERE id = p_family_id;

    RETURN pg_catalog.jsonb_build_object(
        'status', 'FAMILY_MODE_ENABLED',
        'family_id', p_family_id,
        'name', v_clean_name
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.enable_family_workspace(UUID, TEXT) TO authenticated;

-- Paksa PostgREST Supabase memuat ulang schema cache agar fungsi baru langsung terbaca
NOTIFY pgrst, 'reload schema';
