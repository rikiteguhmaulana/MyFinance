import { describe, it, expect } from 'vitest';
import { evaluateGoalProgress, summarizeGoals } from '@/lib/goals/math';

describe('Phase 4 Savings Goals & Planning Allocation Math', () => {
  it('computes progress percentage, remaining amount, and monthly saving estimate', () => {
    const progress = evaluateGoalProgress({
      targetAmount: 12000000,
      allocatedAmount: 3000000,
      targetDate: '2027-06-01',
      todayStr: '2026-12-01',
    });

    expect(progress.progressPct).toBe(25);
    expect(progress.barWidthPct).toBe(25);
    expect(progress.remainingAmount).toBe(9000000);
    expect(progress.isFullyFunded).toBe(false);
    expect(progress.monthsRemaining).toBe(6);
    expect(progress.recommendedMonthlySaving).toBe(1500000);
    expect(progress.isOverdue).toBe(false);
  });

  it('caps visual bar width at 100% and marks goal fully funded when allocated >= target', () => {
    const progress = evaluateGoalProgress({
      targetAmount: 5000000,
      allocatedAmount: 6000000,
      targetDate: '2027-03-01',
      todayStr: '2026-12-01',
    });

    expect(progress.isFullyFunded).toBe(true);
    expect(progress.remainingAmount).toBe(0);
    expect(progress.progressPct).toBe(120);
    expect(progress.barWidthPct).toBe(100);
    expect(progress.recommendedMonthlySaving).toBe(0);
  });

  it('detects overdue goal when target date has passed with remaining balance', () => {
    const progress = evaluateGoalProgress({
      targetAmount: 5000000,
      allocatedAmount: 2000000,
      targetDate: '2026-11-15',
      todayStr: '2026-12-01',
    });

    expect(progress.isOverdue).toBe(true);
    expect(progress.monthsRemaining).toBe(0);
    expect(progress.recommendedMonthlySaving).toBe(3000000);
  });

  it('summarizes active allocations vs liquid cash and flags over-allocation', () => {
    const summaryOk = summarizeGoals(
      [
        { status: 'active', target_amount: 10000000, allocated_amount: 4000000 },
        { status: 'active', target_amount: 5000000, allocated_amount: 2000000 },
        { status: 'completed', target_amount: 3000000, allocated_amount: 3000000 },
      ],
      10000000
    );

    expect(summaryOk.activeCount).toBe(2);
    expect(summaryOk.completedCount).toBe(1);
    expect(summaryOk.totalActiveTarget).toBe(15000000);
    expect(summaryOk.totalActiveAllocated).toBe(6000000);
    expect(summaryOk.unallocatedLiquidBalance).toBe(4000000);
    expect(summaryOk.isOverAllocated).toBe(false);

    const summaryOver = summarizeGoals(
      [{ status: 'active', target_amount: 10000000, allocated_amount: 8000000 }],
      5000000
    );
    expect(summaryOver.unallocatedLiquidBalance).toBe(-3000000);
    expect(summaryOver.isOverAllocated).toBe(true);
  });
});
