import { describe, it, expect } from 'vitest';
import { evaluateDebt, summarizeDebts } from '@/lib/debts/math';

describe('Phase 6 Debts & Net Worth Math Engine', () => {
  it('evaluates open, partially settled, overdue, and settled debts accurately', () => {
    const openOverdue = evaluateDebt({
      principalAmount: 5_000_000,
      settledAmount: 0,
      status: 'open',
      dueDate: '2026-11-25',
      todayStr: '2026-12-01',
    });
    expect(openOverdue.remainingAmount).toBe(5_000_000);
    expect(openOverdue.settledPct).toBe(0);
    expect(openOverdue.daysUntilDue).toBe(-6);
    expect(openOverdue.isOverdue).toBe(true);

    const partial = evaluateDebt({
      principalAmount: 2_000_000,
      settledAmount: 750_000,
      status: 'partially_settled',
      dueDate: '2026-12-10',
      todayStr: '2026-12-01',
    });
    expect(partial.remainingAmount).toBe(1_250_000);
    expect(partial.settledPct).toBe(37.5);
    expect(partial.daysUntilDue).toBe(9);
    expect(partial.isOverdue).toBe(false);

    const settledPastDue = evaluateDebt({
      principalAmount: 1_500_000,
      settledAmount: 1_500_000,
      status: 'settled',
      dueDate: '2026-11-01',
      todayStr: '2026-12-01',
    });
    expect(settledPastDue.remainingAmount).toBe(0);
    expect(settledPastDue.settledPct).toBe(100);
    expect(settledPastDue.isOverdue).toBe(false);
  });

  it('handles debts without a due date safely', () => {
    const noDue = evaluateDebt({
      principalAmount: 1_000_000,
      settledAmount: 200_000,
      status: 'partially_settled',
      dueDate: null,
      todayStr: '2026-12-01',
    });
    expect(noDue.remainingAmount).toBe(800_000);
    expect(noDue.settledPct).toBe(20);
    expect(noDue.daysUntilDue).toBeNull();
    expect(noDue.isOverdue).toBe(false);
  });

  it('summarizes open payables, open receivables, net debt position, and Net Worth accurately', () => {
    const items = [
      {
        type: 'payable' as const,
        status: 'partially_settled' as const,
        evaluation: evaluateDebt({
          principalAmount: 10_000_000,
          settledAmount: 3_000_000,
          status: 'partially_settled',
          dueDate: '2026-12-20',
          todayStr: '2026-12-01',
        }),
      },
      {
        type: 'receivable' as const,
        status: 'open' as const,
        evaluation: evaluateDebt({
          principalAmount: 4_500_000,
          settledAmount: 0,
          status: 'open',
          dueDate: '2026-12-15',
          todayStr: '2026-12-01',
        }),
      },
      {
        type: 'payable' as const,
        status: 'settled' as const,
        evaluation: evaluateDebt({
          principalAmount: 2_000_000,
          settledAmount: 2_000_000,
          status: 'settled',
          dueDate: '2026-11-10',
          todayStr: '2026-12-01',
        }),
      },
    ];

    // Liquid Balance = 15,000,000 | Open Receivable = 4,500,000 | Open Payable = 7,000,000
    // Net Debt Position = 4,500,000 - 7,000,000 = -2,500,000
    // Estimated Net Worth = 15,000,000 + 4,500,000 - 7,000,000 = 12,500,000
    const summary = summarizeDebts(items, 15_000_000);
    expect(summary.openPayableCount).toBe(1);
    expect(summary.openReceivableCount).toBe(1);
    expect(summary.settledCount).toBe(1);
    expect(summary.settledPayableCount).toBe(1);
    expect(summary.settledReceivableCount).toBe(0);
    expect(summary.totalOpenPayable).toBe(7_000_000);
    expect(summary.totalOpenReceivable).toBe(4_500_000);
    expect(summary.totalSettledPayable).toBe(2_000_000);
    expect(summary.totalSettledReceivable).toBe(0);
    expect(summary.netDebtPosition).toBe(-2_500_000);
    expect(summary.estimatedNetWorth).toBe(12_500_000);
  });

  it('supports negative estimated Net Worth when payables exceed liquid assets + receivables', () => {
    const items = [
      {
        type: 'payable' as const,
        status: 'open' as const,
        evaluation: evaluateDebt({
          principalAmount: 25_000_000,
          settledAmount: 0,
          status: 'open',
          dueDate: null,
          todayStr: '2026-12-01',
        }),
      },
    ];

    const summary = summarizeDebts(items, 5_000_000);
    expect(summary.netDebtPosition).toBe(-25_000_000);
    expect(summary.estimatedNetWorth).toBe(-20_000_000);
  });
});
