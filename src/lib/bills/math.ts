import Decimal from 'decimal.js-light';
import type { BillStatus } from '@/types/database.types';

export type BillReminderWindow =
  | 'paid'
  | 'overdue'
  | 'due_today'
  | 'h_minus_1'
  | 'h_minus_3'
  | 'h_minus_7'
  | 'upcoming';

export interface BillEvaluation {
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  paidPct: number;
  daysUntilDue: number;
  reminderWindow: BillReminderWindow;
  isUrgent: boolean;
}

export interface BillsSummary {
  unpaidCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  urgentCount: number;
  overdueCount: number;
  totalRemainingPayable: number;
  totalPaid: number;
}

/**
 * Exact calendar day difference between two YYYY-MM-DD strings (dueDate - today).
 * Uses UTC midnight timestamps to avoid local DST or timezone offset drift.
 */
export function diffCalendarDays(todayStr: string, dueDateStr: string): number {
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [dy, dm, dd] = dueDateStr.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  return Math.round((dueUtc - todayUtc) / 86_400_000);
}

/**
 * Evaluates a bill's payment progress and reminder window (H-7, H-3, H-1, Hari H, Overdue).
 */
export function evaluateBill(params: {
  amount: number | string;
  paidAmount: number | string;
  status: BillStatus;
  dueDate: string;
  todayStr: string;
}): BillEvaluation {
  const amount = new Decimal(params.amount || 0);
  const paid = new Decimal(params.paidAmount || 0);
  const remaining = amount.minus(paid).gt(0) ? amount.minus(paid) : new Decimal(0);
  const paidPct = amount.gt(0) ? Math.min(100, Number(paid.div(amount).times(100).toFixed(1))) : 0;
  const daysUntilDue = diffCalendarDays(params.todayStr, params.dueDate);

  let reminderWindow: BillReminderWindow = 'upcoming';
  if (params.status === 'paid' || remaining.lte(0)) {
    reminderWindow = 'paid';
  } else if (daysUntilDue < 0) {
    reminderWindow = 'overdue';
  } else if (daysUntilDue === 0) {
    reminderWindow = 'due_today';
  } else if (daysUntilDue === 1) {
    reminderWindow = 'h_minus_1';
  } else if (daysUntilDue <= 3) {
    reminderWindow = 'h_minus_3';
  } else if (daysUntilDue <= 7) {
    reminderWindow = 'h_minus_7';
  }

  const isUrgent =
    reminderWindow === 'overdue' ||
    reminderWindow === 'due_today' ||
    reminderWindow === 'h_minus_1' ||
    reminderWindow === 'h_minus_3' ||
    reminderWindow === 'h_minus_7';

  return {
    amount: amount.toNumber(),
    paidAmount: paid.toNumber(),
    remainingAmount: remaining.toNumber(),
    paidPct,
    daysUntilDue,
    reminderWindow,
    isUrgent,
  };
}

/**
 * Aggregates bills KPIs using Decimal precision.
 */
export function summarizeBills(
  items: Array<{ status: BillStatus; evaluation: BillEvaluation }>
): BillsSummary {
  let unpaidCount = 0;
  let partiallyPaidCount = 0;
  let paidCount = 0;
  let urgentCount = 0;
  let overdueCount = 0;
  let totalRemaining = new Decimal(0);
  let totalPaid = new Decimal(0);

  for (const item of items) {
    if (item.status === 'paid') {
      paidCount++;
    } else if (item.status === 'partially_paid') {
      partiallyPaidCount++;
      totalRemaining = totalRemaining.plus(new Decimal(item.evaluation.remainingAmount));
    } else {
      unpaidCount++;
      totalRemaining = totalRemaining.plus(new Decimal(item.evaluation.remainingAmount));
    }

    totalPaid = totalPaid.plus(new Decimal(item.evaluation.paidAmount));
    if (item.evaluation.isUrgent) urgentCount++;
    if (item.evaluation.reminderWindow === 'overdue') overdueCount++;
  }

  return {
    unpaidCount,
    partiallyPaidCount,
    paidCount,
    urgentCount,
    overdueCount,
    totalRemainingPayable: totalRemaining.toNumber(),
    totalPaid: totalPaid.toNumber(),
  };
}
