import { supabase } from '@/lib/supabase/client';
import type { Database } from '@/types/database.types';

export type Family = Database['public']['Tables']['families']['Row'];
export type FamilyMember = Database['public']['Tables']['family_members']['Row'] & {
  profiles?: Database['public']['Tables']['profiles']['Row'] | null;
};
export type FamilyInvitation = Database['public']['Views']['v_family_invitations']['Row'];
export type Category = Database['public']['Tables']['categories']['Row'];

export const familyService = {
  async bootstrapUserFamily(forceCreate = false) {
    const { data, error } = await supabase.rpc('bootstrap_user_family', {
      p_force_create: forceCreate,
    });
    if (error) throw error;
    return data as { status: string; family_id?: string };
  },

  async createFamily(familyName: string) {
    const { data, error } = await supabase.rpc('create_family', {
      p_family_name: familyName,
    });
    if (error) throw error;
    return data as { status: string; family_id: string };
  },

  async enableFamilyWorkspace(familyId: string, familyName: string) {
    const { data, error } = await supabase.rpc('enable_family_workspace', {
      p_family_id: familyId,
      p_family_name: familyName,
    });
    if (error) throw error;
    return data as { status: string; family_id: string; name: string };
  },

  async switchActiveFamily(familyId: string) {
    const { error } = await supabase.rpc('switch_active_family', {
      p_family_id: familyId,
    });
    if (error) throw error;
  },

  async getMyFamilies() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return [];

    const { data, error } = await supabase
      .from('family_members')
      .select('family_id, role, joined_at, families (*)')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  async getFamilyMembers(familyId: string) {
    const { data, error } = await supabase
      .from('family_members')
      .select('id, family_id, user_id, role, joined_at, profiles(id, full_name, avatar_url)')
      .eq('family_id', familyId)
      .order('joined_at', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  async updateFamilyInfo(familyId: string, name: string) {
    const { error } = await supabase.rpc('update_family_info', {
      p_family_id: familyId,
      p_name: name,
    });
    if (error) throw error;
  },

  async transferOwnership(familyId: string, newOwnerUserId: string) {
    const { error } = await supabase.rpc('transfer_family_ownership', {
      p_family_id: familyId,
      p_new_owner_user_id: newOwnerUserId,
    });
    if (error) throw error;
  },

  async updateMemberRole(familyId: string, targetUserId: string, newRole: 'admin' | 'member') {
    const { error } = await supabase.rpc('update_family_member_role', {
      p_family_id: familyId,
      p_target_user_id: targetUserId,
      p_new_role: newRole,
    });
    if (error) throw error;
  },

  async removeMember(familyId: string, targetUserId: string) {
    const { error } = await supabase.rpc('remove_family_member', {
      p_family_id: familyId,
      p_target_user_id: targetUserId,
    });
    if (error) throw error;
  },

  async leaveFamily(familyId: string) {
    const { data, error } = await supabase.rpc('leave_family', {
      p_family_id: familyId,
    });
    if (error) throw error;
    return data as { status: string; family_id: string };
  },

  async archiveFamily(familyId: string) {
    const { error } = await supabase.rpc('archive_family', {
      p_family_id: familyId,
    });
    if (error) throw error;
  },

  async unarchiveFamily(familyId: string) {
    const { error } = await supabase.rpc('unarchive_family', {
      p_family_id: familyId,
    });
    if (error) throw error;
  },

  // Invitations (via sanitized view public.v_family_invitations)
  async getInvitations(familyId: string) {
    const { data, error } = await supabase
      .from('v_family_invitations')
      .select('*')
      .eq('family_id', familyId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []) as FamilyInvitation[];
  },

  async getMyPendingInvitations(userEmail: string) {
    const cleanEmail = userEmail.trim().toLowerCase();
    const { data, error } = await supabase
      .from('v_family_invitations')
      .select('*')
      .ilike('email', cleanEmail)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []) as FamilyInvitation[];
  },

  async createInvitation(familyId: string, email: string, role: 'admin' | 'member') {
    const { data, error } = await supabase.rpc('create_family_invitation', {
      p_family_id: familyId,
      p_email: email,
      p_role: role,
    });
    if (error) throw error;
    return data as { status: string; invitation_id: string; raw_token: string };
  },

  async cancelInvitation(invitationId: string) {
    const { error } = await supabase.rpc('cancel_family_invitation', {
      p_invitation_id: invitationId,
    });
    if (error) throw error;
  },

  async acceptInvitationByToken(rawToken: string) {
    const { data, error } = await supabase.rpc('accept_family_invitation_by_token', {
      p_raw_token: rawToken,
    });
    if (error) throw error;
    return data as { status: string; family_id?: string };
  },

  async acceptInvitationById(invitationId: string) {
    const { data, error } = await supabase.rpc('accept_family_invitation_by_id', {
      p_invitation_id: invitationId,
    });
    if (error) throw error;
    return data as { status: string; family_id?: string };
  },

  // Categories
  async getCategories(familyId: string) {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('family_id', familyId)
      .eq('is_archived', false)
      .order('type', { ascending: false })
      .order('is_system', { ascending: false })
      .order('name', { ascending: true });

    if (error) throw error;
    return (data || []) as Category[];
  },

  async createCategory(familyId: string, name: string, type: 'income' | 'expense', icon: string, color: string) {
    const { data, error } = await supabase.rpc('create_category', {
      p_family_id: familyId,
      p_name: name,
      p_type: type,
      p_icon: icon,
      p_color: color,
    });
    if (error) throw error;
    return data;
  },

  async updateCategory(categoryId: string, name: string, icon: string, color: string) {
    const { data, error } = await supabase.rpc('update_category', {
      p_category_id: categoryId,
      p_name: name,
      p_icon: icon,
      p_color: color,
    });
    if (error) throw error;
    return data;
  },

  async archiveCategory(categoryId: string) {
    const { error } = await supabase.rpc('archive_category', {
      p_category_id: categoryId,
    });
    if (error) throw error;
  },
};
