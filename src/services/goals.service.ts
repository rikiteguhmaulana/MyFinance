import { supabase } from '@/lib/supabase/client';
import type {
  Database,
  GoalType,
  GoalPriority,
  AllocationDirection,
} from '@/types/database.types';
import { evaluateGoalProgress, type GoalProgress } from '@/lib/goals/math';
import { getTodayJakartaString } from '@/lib/formatters/date';

export type SavingsGoalRow = Database['public']['Tables']['savings_goals']['Row'];
export type GoalAllocationRow = Database['public']['Tables']['goal_allocations']['Row'];

export interface SavingsGoalWithProgress extends SavingsGoalRow {
  linked_account?: { id: string; name: string; color: string } | null;
  progress: GoalProgress;
}

export const goalsService = {
  async getGoals(familyId: string): Promise<SavingsGoalWithProgress[]> {
    const todayStr = getTodayJakartaString();
    const [goalsRes, accRes] = await Promise.all([
      supabase
        .from('savings_goals')
        .select('*')
        .eq('family_id', familyId)
        .order('status', { ascending: true })
        .order('created_at', { ascending: false }),
      supabase.from('accounts').select('id, name, color').eq('family_id', familyId),
    ]);

    if (goalsRes.error) throw goalsRes.error;

    const accMap = new Map((accRes.data || []).map((a) => [a.id, a]));
    const priorityRank = { high: 0, medium: 1, low: 2 };

    const items: SavingsGoalWithProgress[] = ((goalsRes.data || []) as SavingsGoalRow[]).map(
      (g) => ({
        ...g,
        linked_account: g.linked_account_id ? accMap.get(g.linked_account_id) || null : null,
        progress: evaluateGoalProgress({
          targetAmount: g.target_amount,
          allocatedAmount: g.allocated_amount,
          targetDate: g.target_date,
          todayStr,
        }),
      })
    );

    items.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'active' ? -1 : 1;
      }
      const pDiff = priorityRank[a.priority] - priorityRank[b.priority];
      if (pDiff !== 0) return pDiff;
      return b.progress.progressPct - a.progress.progressPct;
    });

    return items;
  },

  async getGoalAllocations(familyId: string, goalId: string): Promise<GoalAllocationRow[]> {
    const { data, error } = await supabase
      .from('goal_allocations')
      .select('*')
      .eq('family_id', familyId)
      .eq('goal_id', goalId)
      .order('allocation_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return (data || []) as GoalAllocationRow[];
  },

  async createGoal(params: {
    familyId: string;
    name: string;
    goalType: GoalType;
    targetAmount: number;
    targetDate?: string | null;
    priority?: GoalPriority;
    linkedAccountId?: string | null;
    color?: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('create_savings_goal', {
      p_family_id: params.familyId,
      p_name: params.name,
      p_goal_type: params.goalType,
      p_target_amount: Math.round(params.targetAmount),
      p_target_date: params.targetDate || null,
      p_priority: params.priority || 'medium',
      p_linked_account_id: params.linkedAccountId || null,
      p_color: params.color || '#8B5CF6',
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; goal_id: string };
  },

  async updateGoal(params: {
    goalId: string;
    name: string;
    goalType: GoalType;
    targetAmount: number;
    targetDate?: string | null;
    priority?: GoalPriority;
    linkedAccountId?: string | null;
    color?: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('update_savings_goal', {
      p_goal_id: params.goalId,
      p_name: params.name,
      p_goal_type: params.goalType,
      p_target_amount: Math.round(params.targetAmount),
      p_target_date: params.targetDate || null,
      p_priority: params.priority || 'medium',
      p_linked_account_id: params.linkedAccountId || null,
      p_color: params.color || '#8B5CF6',
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; goal_id: string };
  },

  async adjustAllocation(params: {
    goalId: string;
    direction: AllocationDirection;
    amount: number;
    allocationDate: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('adjust_goal_allocation', {
      p_goal_id: params.goalId,
      p_direction: params.direction,
      p_amount: Math.round(params.amount),
      p_allocation_date: params.allocationDate,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; allocation_id: string; allocated_amount: number };
  },

  async completeGoal(goalId: string) {
    const { data, error } = await supabase.rpc('complete_savings_goal', {
      p_goal_id: goalId,
    });
    if (error) throw error;
    return data as { status: string; goal_id: string };
  },

  async realizeGoalPurchase(params: {
    goalId: string;
    accountId: string;
    categoryId: string;
    amount: number;
    transactionDate: string;
    description?: string;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('realize_goal_purchase', {
      p_goal_id: params.goalId,
      p_account_id: params.accountId,
      p_category_id: params.categoryId,
      p_amount: Math.round(params.amount),
      p_transaction_date: params.transactionDate,
      p_description: params.description?.trim() || null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; goal_id: string; transaction_id: string };
  },

  async deleteGoal(goalId: string) {
    const { error } = await supabase.rpc('delete_savings_goal', {
      p_goal_id: goalId,
    });
    if (error) throw error;
  },
};
