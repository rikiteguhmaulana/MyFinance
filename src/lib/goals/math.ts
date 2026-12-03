import Decimal from 'decimal.js-light';
import type { GoalStatus } from '@/types/database.types';

export interface GoalProgress {
  targetAmount: number;
  allocatedAmount: number;
  remainingAmount: number;
  progressPct: number;
  barWidthPct: number;
  isFullyFunded: boolean;
  monthsRemaining: number | null;
  recommendedMonthlySaving: number | null;
  isOverdue: boolean;
}

export interface GoalsSummary {
  activeCount: number;
  completedCount: number;
  totalActiveTarget: number;
  totalActiveAllocated: number;
  unallocatedLiquidBalance: number;
  isOverAllocated: boolean;
}

/**
 * Computes months remaining between today (YYYY-MM-DD) and targetDate (YYYY-MM-DD).
 * Returns minimum 1 if targetDate is in the same month or future; 0 if targetDate is strictly in the past.
 */
function calculateMonthsRemaining(todayStr: string, targetDateStr: string): number {
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [gy, gm, gd] = targetDateStr.split('-').map(Number);
  if (!ty || !tm || !td || !gy || !gm || !gd) return 0;

  if (targetDateStr < todayStr) return 0;

  const yearDiff = gy - ty;
  const monthDiff = gm - tm;
  const totalMonths = yearDiff * 12 + monthDiff + (gd > td ? 1 : 0);
  return Math.max(1, totalMonths);
}

/**
 * Evaluates savings goal progress and monthly saving estimate using exact Decimal arithmetic.
 */
export function evaluateGoalProgress(params: {
  targetAmount: number | string;
  allocatedAmount: number | string;
  targetDate: string | null;
  todayStr: string;
}): GoalProgress {
  const target = new Decimal(params.targetAmount || 0);
  const allocated = new Decimal(params.allocatedAmount || 0);
  const remaining = target.minus(allocated).gt(0) ? target.minus(allocated) : new Decimal(0);

  const rawPct = target.gt(0) ? allocated.div(target).times(100) : new Decimal(0);
  const progressPct = Number(rawPct.toFixed(1));
  const barWidthPct = Math.min(100, Math.max(0, progressPct));
  const isFullyFunded = target.gt(0) && allocated.gte(target);

  let monthsRemaining: number | null = null;
  let recommendedMonthlySaving: number | null = null;
  let isOverdue = false;

  if (params.targetDate) {
    monthsRemaining = calculateMonthsRemaining(params.todayStr, params.targetDate);
    if (monthsRemaining === 0 && remaining.gt(0)) {
      isOverdue = true;
      recommendedMonthlySaving = remaining.toNumber();
    } else if (remaining.gt(0) && monthsRemaining > 0) {
      recommendedMonthlySaving = Math.ceil(remaining.div(monthsRemaining).toNumber());
    } else {
      recommendedMonthlySaving = 0;
    }
  }

  return {
    targetAmount: target.toNumber(),
    allocatedAmount: allocated.toNumber(),
    remainingAmount: remaining.toNumber(),
    progressPct,
    barWidthPct,
    isFullyFunded,
    monthsRemaining,
    recommendedMonthlySaving,
    isOverdue,
  };
}

/**
 * Summarizes planning allocations vs real liquid balance.
 * Reminder: Goal allocations are planning-only (never expenses), so comparing against
 * totalLiquidBalance helps users verify they don't over-allocate beyond real cash.
 */
export function summarizeGoals(
  goals: Array<{ status: GoalStatus; target_amount: number; allocated_amount: number }>,
  totalLiquidBalance: number
): GoalsSummary {
  let activeCount = 0;
  let completedCount = 0;
  let totalTarget = new Decimal(0);
  let totalAllocated = new Decimal(0);

  for (const g of goals) {
    if (g.status === 'active') {
      activeCount++;
      totalTarget = totalTarget.plus(new Decimal(g.target_amount || 0));
      totalAllocated = totalAllocated.plus(new Decimal(g.allocated_amount || 0));
    } else if (g.status === 'completed') {
      completedCount++;
    }
  }

  const unallocated = new Decimal(totalLiquidBalance || 0).minus(totalAllocated);

  return {
    activeCount,
    completedCount,
    totalActiveTarget: totalTarget.toNumber(),
    totalActiveAllocated: totalAllocated.toNumber(),
    unallocatedLiquidBalance: unallocated.toNumber(),
    isOverAllocated: unallocated.lt(0),
  };
}
