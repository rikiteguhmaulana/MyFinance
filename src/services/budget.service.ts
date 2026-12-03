import Decimal from 'decimal.js-light';
import { supabase } from '@/lib/supabase/client';
import type { Database } from '@/types/database.types';
import { evaluateBudgetProgress, type BudgetProgress } from '@/lib/budgets/math';

export type BudgetRow = Database['public']['Tables']['budgets']['Row'];

export interface BudgetWithProgress extends BudgetRow {
  category: {
    id: string;
    name: string;
    color: string;
    icon: string;
    is_archived: boolean;
  } | null;
  progress: BudgetProgress;
}

export interface UnbudgetedCategorySpend {
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  spentAmount: number;
  transactionCount: number;
}

export interface MonthlyBudgetSnapshot {
  budgets: BudgetWithProgress[];
  unbudgetedSpending: UnbudgetedCategorySpend[];
}

function getMonthBounds(periodMonth: string): { startDate: string; endDate: string } {
  const [y, m] = periodMonth.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  return {
    startDate: `${y}-${mm}-01`,
    endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const budgetService = {
  async getMonthlySnapshot(familyId: string, periodMonth: string): Promise<MonthlyBudgetSnapshot> {
    const { startDate, endDate } = getMonthBounds(periodMonth);

    const [budgetsRes, txRes, catsRes] = await Promise.all([
      supabase
        .from('budgets')
        .select('*')
        .eq('family_id', familyId)
        .eq('period_month', periodMonth)
        .order('created_at', { ascending: true }),
      supabase
        .from('transactions')
        .select('category_id, amount, created_by')
        .eq('family_id', familyId)
        .eq('type', 'expense')
        .gte('transaction_date', startDate)
        .lte('transaction_date', endDate),
      supabase
        .from('categories')
        .select('id, name, color, icon, is_archived')
        .eq('family_id', familyId)
        .eq('type', 'expense'),
    ]);

    if (budgetsRes.error) throw budgetsRes.error;
    if (txRes.error) throw txRes.error;
    if (catsRes.error) throw catsRes.error;

    const categoryMap = new Map(
      (catsRes.data || []).map((c) => [c.id, c])
    );

    // Hitung total expense per category_id & per (created_by, category_id) dengan Decimal
    const spentByCategory = new Map<string, { total: Decimal; count: number }>();
    const spentByCreatorCategory = new Map<string, Decimal>();
    for (const tx of txRes.data || []) {
      if (!tx.category_id) continue;
      const val = new Decimal(tx.amount || 0);
      const existing = spentByCategory.get(tx.category_id) || { total: new Decimal(0), count: 0 };
      spentByCategory.set(tx.category_id, {
        total: existing.total.plus(val),
        count: existing.count + 1,
      });
      if (tx.created_by) {
        const key = `${tx.created_by}:${tx.category_id}`;
        spentByCreatorCategory.set(key, (spentByCreatorCategory.get(key) || new Decimal(0)).plus(val));
      }
    }

    const budgetedCategoryIds = new Set<string>();
    const budgets: BudgetWithProgress[] = ((budgetsRes.data || []) as BudgetRow[]).map((b) => {
      budgetedCategoryIds.add(b.category_id);
      const spent = b.created_by
        ? spentByCreatorCategory.get(`${b.created_by}:${b.category_id}`)?.toNumber() || 0
        : spentByCategory.get(b.category_id)?.total.toNumber() || 0;
      return {
        ...b,
        category: categoryMap.get(b.category_id) || null,
        progress: evaluateBudgetProgress(b.limit_amount, spent, b.alert_threshold_pct),
      };
    });

    // Sort budgets: exceeded & reached first, then warning, then safe, then by usage % desc
    const rankOrder = { exceeded: 0, reached: 1, warning: 2, safe: 3 };
    budgets.sort((a, b) => {
      const rankDiff = rankOrder[a.progress.status] - rankOrder[b.progress.status];
      if (rankDiff !== 0) return rankDiff;
      return b.progress.usagePct - a.progress.usagePct;
    });

    const unbudgetedSpending: UnbudgetedCategorySpend[] = [];
    for (const [catId, stats] of spentByCategory.entries()) {
      if (budgetedCategoryIds.has(catId)) continue;
      const cat = categoryMap.get(catId);
      unbudgetedSpending.push({
        categoryId: catId,
        categoryName: cat?.name || 'Kategori',
        categoryColor: cat?.color || '#64748B',
        spentAmount: stats.total.toNumber(),
        transactionCount: stats.count,
      });
    }
    unbudgetedSpending.sort((a, b) => b.spentAmount - a.spentAmount);

    return { budgets, unbudgetedSpending };
  },

  async upsertBudget(params: {
    familyId: string;
    categoryId: string;
    periodMonth: string;
    limitAmount: number;
    alertThresholdPct?: number;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('upsert_budget', {
      p_family_id: params.familyId,
      p_category_id: params.categoryId,
      p_period_month: params.periodMonth,
      p_limit_amount: Math.round(params.limitAmount),
      p_alert_threshold_pct: params.alertThresholdPct ?? 80,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; budget_id: string };
  },

  async updateBudget(params: {
    budgetId: string;
    limitAmount: number;
    alertThresholdPct?: number;
    notes?: string;
  }) {
    const { data, error } = await supabase.rpc('update_budget', {
      p_budget_id: params.budgetId,
      p_limit_amount: Math.round(params.limitAmount),
      p_alert_threshold_pct: params.alertThresholdPct ?? 80,
      p_notes: params.notes?.trim() || null,
    });
    if (error) throw error;
    return data as { status: string; budget_id: string };
  },

  async deleteBudget(budgetId: string) {
    const { error } = await supabase.rpc('delete_budget', {
      p_budget_id: budgetId,
    });
    if (error) throw error;
  },

  async copyBudgetsFromMonth(familyId: string, sourceMonth: string, targetMonth: string) {
    const { data, error } = await supabase.rpc('copy_budgets_from_month', {
      p_family_id: familyId,
      p_source_month: sourceMonth,
      p_target_month: targetMonth,
    });
    if (error) throw error;
    return data as { status: string; copied_count: number };
  },
};
