import { supabase } from '@/lib/supabase/client';
import type { FamilyRole } from '@/types/database.types';

export interface ManagedFamilyUser {
  member_id: string;
  user_id: string;
  role: FamilyRole;
  joined_at: string;
  full_name: string;
  avatar_url: string | null;
  email: string;
  last_sign_in_at: string | null;
  account_created_at: string | null;
  auth_provider: string;
}

export const usersService = {
  async getFamilyUsers(familyId: string): Promise<ManagedFamilyUser[]> {
    const { data, error } = await supabase.rpc('get_family_users_for_owner', {
      p_family_id: familyId,
    });
    if (error) throw error;
    return (Array.isArray(data) ? data : []) as ManagedFamilyUser[];
  },

  async updateFamilyUser(params: {
    familyId: string;
    targetUserId: string;
    fullName: string;
    newRole?: 'admin' | 'member' | null;
  }) {
    const { data, error } = await supabase.rpc('owner_update_family_user', {
      p_family_id: params.familyId,
      p_target_user_id: params.targetUserId,
      p_full_name: params.fullName.trim(),
      p_new_role: params.newRole ?? null,
    });
    if (error) throw error;
    return data as {
      status: string;
      user_id: string;
      full_name: string;
      role: FamilyRole;
    };
  },

  async removeFamilyUser(familyId: string, targetUserId: string) {
    const { data, error } = await supabase.rpc('owner_remove_family_user', {
      p_family_id: familyId,
      p_target_user_id: targetUserId,
    });
    if (error) throw error;
    return data as {
      status: string;
      user_id: string;
    };
  },
};
