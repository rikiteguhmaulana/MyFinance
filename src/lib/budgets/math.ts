import Decimal from 'decimal.js-light';

export type BudgetHealthStatus = 'safe' | 'warning' | 'reached' | 'exceeded';

export interface BudgetProgress {
  limitAmount: number;
  spentAmount: number;
  remainingAmount: number;
  usagePct: number;
  barWidthPct: number;
  status: BudgetHealthStatus;
}

export interface BudgetSummary {
  totalLimit: number;
  totalSpent: number;
  totalRemaining: number;
  overallUsagePct: number;
  safeCount: number;
  warningCount: number;
  reachedCount: number;
  exceededCount: number;
}

/**
 * Evaluates category budget usage using exact Decimal arithmetic.
 * Threshold rules:
 * - spent > limit -> 'exceeded' (>100%)
 * - spent === limit -> 'reached' (100%)
 * - usagePct >= alertThresholdPct -> 'warning' (e.g. 80%–99.9%)
 * - otherwise -> 'safe' (<80%)
 */
export function evaluateBudgetProgress(
  limitAmount: number | string,
  spentAmount: number | string,
  alertThresholdPct = 80
): BudgetProgress {
  const limit = new Decimal(limitAmount || 0);
  const spent = new Decimal(spentAmount || 0);
  const remaining = limit.minus(spent);

  if (limit.lte(0)) {
    return {
      limitAmount: 0,
      spentAmount: spent.toNumber(),
      remainingAmount: remaining.toNumber(),
      usagePct: spent.gt(0) ? 100 : 0,
      barWidthPct: spent.gt(0) ? 100 : 0,
      status: spent.gt(0) ? 'exceeded' : 'safe',
    };
  }

  const rawPct = spent.div(limit).times(100);
  const usagePct = Number(rawPct.toFixed(1));
  const barWidthPct = Math.min(100, Math.max(0, usagePct));

  let status: BudgetHealthStatus = 'safe';
  if (spent.gt(limit)) {
    status = 'exceeded';
  } else if (spent.eq(limit)) {
    status = 'reached';
  } else if (rawPct.gte(alertThresholdPct)) {
    status = 'warning';
  }

  return {
    limitAmount: limit.toNumber(),
    spentAmount: spent.toNumber(),
    remainingAmount: remaining.toNumber(),
    usagePct,
    barWidthPct,
    status,
  };
}

/**
 * Aggregates overall budget health across all budgeted categories in a period.
 */
export function summarizeBudgets(items: BudgetProgress[]): BudgetSummary {
  let totalLimit = new Decimal(0);
  let totalSpent = new Decimal(0);
  let safeCount = 0;
  let warningCount = 0;
  let reachedCount = 0;
  let exceededCount = 0;

  for (const item of items) {
    totalLimit = totalLimit.plus(new Decimal(item.limitAmount || 0));
    totalSpent = totalSpent.plus(new Decimal(item.spentAmount || 0));
    if (item.status === 'safe') safeCount++;
    else if (item.status === 'warning') warningCount++;
    else if (item.status === 'reached') reachedCount++;
    else if (item.status === 'exceeded') exceededCount++;
  }

  const totalRemaining = totalLimit.minus(totalSpent);
  const overallUsagePct = totalLimit.gt(0)
    ? Number(totalSpent.div(totalLimit).times(100).toFixed(1))
    : 0;

  return {
    totalLimit: totalLimit.toNumber(),
    totalSpent: totalSpent.toNumber(),
    totalRemaining: totalRemaining.toNumber(),
    overallUsagePct,
    safeCount,
    warningCount,
    reachedCount,
    exceededCount,
  };
}

/**
 * Returns previous YYYY-MM string for a given YYYY-MM period.
 */
export function getPreviousMonthString(periodMonth: string): string {
  const [y, m] = periodMonth.split('-').map(Number);
  if (!y || !m) return periodMonth;
  if (m === 1) {
    return `${y - 1}-12`;
  }
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}
