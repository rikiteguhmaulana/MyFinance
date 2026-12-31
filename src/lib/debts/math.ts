import Decimal from 'decimal.js-light';
import type { DebtStatus, DebtType } from '@/types/database.types';
import { diffCalendarDays } from '@/lib/bills/math';

export interface DebtEvaluation {
  principalAmount: number;
  settledAmount: number;
  remainingAmount: number;
  settledPct: number;
  daysUntilDue: number | null;
  isOverdue: boolean;
}

export interface DebtsSummary {
  openPayableCount: number;
  openReceivableCount: number;
  settledCount: number;
  settledPayableCount: number;
  settledReceivableCount: number;
  totalOpenPayable: number;
  totalOpenReceivable: number;
  totalSettledPayable: number;
  totalSettledReceivable: number;
  netDebtPosition: number;
  estimatedNetWorth: number;
}

/**
 * Evaluates a single debt (payable or receivable) using Decimal precision.
 */
export function evaluateDebt(params: {
  principalAmount: number | string;
  settledAmount: number | string;
  status: DebtStatus;
  dueDate: string | null;
  todayStr: string;
}): DebtEvaluation {
  const principal = new Decimal(params.principalAmount || 0);
  const settled = new Decimal(params.settledAmount || 0);
  const diff = principal.minus(settled);
  const remaining = diff.gt(0) ? diff : new Decimal(0);
  const settledPct = principal.gt(0)
    ? Math.min(100, Number(settled.div(principal).times(100).toFixed(1)))
    : 0;

  const daysUntilDue = params.dueDate ? diffCalendarDays(params.todayStr, params.dueDate) : null;
  const isOverdue =
    params.status !== 'settled' &&
    remaining.gt(0) &&
    daysUntilDue !== null &&
    daysUntilDue < 0;

  return {
    principalAmount: principal.toNumber(),
    settledAmount: settled.toNumber(),
    remainingAmount: remaining.toNumber(),
    settledPct,
    daysUntilDue,
    isOverdue,
  };
}

/**
 * Aggregates debts KPIs & Net Worth using Decimal precision.
 * Locked Formula:
 *   netDebtPosition   = totalOpenReceivable - totalOpenPayable
 *   estimatedNetWorth = totalLiquidBalance + totalOpenReceivable - totalOpenPayable
 */
export function summarizeDebts(
  items: Array<{ type: DebtType; status: DebtStatus; evaluation: DebtEvaluation }>,
  totalLiquidBalance: number | string
): DebtsSummary {
  let openPayableCount = 0;
  let openReceivableCount = 0;
  let settledCount = 0;
  let settledPayableCount = 0;
  let settledReceivableCount = 0;
  let totalOpenPayable = new Decimal(0);
  let totalOpenReceivable = new Decimal(0);
  let totalSettledPayable = new Decimal(0);
  let totalSettledReceivable = new Decimal(0);

  for (const item of items) {
    if (item.status === 'settled' || item.evaluation.remainingAmount <= 0) {
      settledCount++;
      const settledAmt = new Decimal(item.evaluation.settledAmount);
      if (item.type === 'payable') {
        settledPayableCount++;
        totalSettledPayable = totalSettledPayable.plus(settledAmt);
      } else {
        settledReceivableCount++;
        totalSettledReceivable = totalSettledReceivable.plus(settledAmt);
      }
      continue;
    }

    const rem = new Decimal(item.evaluation.remainingAmount);
    if (item.type === 'payable') {
      openPayableCount++;
      totalOpenPayable = totalOpenPayable.plus(rem);
    } else {
      openReceivableCount++;
      totalOpenReceivable = totalOpenReceivable.plus(rem);
    }
  }

  const netDebtPosition = totalOpenReceivable.minus(totalOpenPayable);
  const estimatedNetWorth = new Decimal(totalLiquidBalance || 0)
    .plus(totalOpenReceivable)
    .minus(totalOpenPayable);

  return {
    openPayableCount,
    openReceivableCount,
    settledCount,
    settledPayableCount,
    settledReceivableCount,
    totalOpenPayable: totalOpenPayable.toNumber(),
    totalOpenReceivable: totalOpenReceivable.toNumber(),
    totalSettledPayable: totalSettledPayable.toNumber(),
    totalSettledReceivable: totalSettledReceivable.toNumber(),
    netDebtPosition: netDebtPosition.toNumber(),
    estimatedNetWorth: estimatedNetWorth.toNumber(),
  };
}
