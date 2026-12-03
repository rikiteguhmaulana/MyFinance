import { describe, it, expect } from 'vitest';
import {
  evaluateBudgetProgress,
  summarizeBudgets,
  getPreviousMonthString,
} from '@/lib/budgets/math';

describe('Phase 3 Budget Math & Thresholds', () => {
  it('classifies <80% usage as safe', () => {
    const p = evaluateBudgetProgress(2000000, 1000000, 80);
    expect(p.status).toBe('safe');
    expect(p.usagePct).toBe(50);
    expect(p.remainingAmount).toBe(1000000);
    expect(p.barWidthPct).toBe(50);
  });

  it('classifies >=80% and <100% usage as warning', () => {
    const p = evaluateBudgetProgress(2000000, 1600000, 80);
    expect(p.status).toBe('warning');
    expect(p.usagePct).toBe(80);
    expect(p.remainingAmount).toBe(400000);
  });

  it('classifies exact 100% usage as reached', () => {
    const p = evaluateBudgetProgress(1500000, 1500000, 80);
    expect(p.status).toBe('reached');
    expect(p.usagePct).toBe(100);
    expect(p.remainingAmount).toBe(0);
    expect(p.barWidthPct).toBe(100);
  });

  it('classifies >100% usage as exceeded with capped bar width and negative remaining', () => {
    const p = evaluateBudgetProgress(1000000, 1250000, 80);
    expect(p.status).toBe('exceeded');
    expect(p.usagePct).toBe(125);
    expect(p.remainingAmount).toBe(-250000);
    expect(p.barWidthPct).toBe(100);
  });

  it('respects custom alert threshold percentage', () => {
    const p = evaluateBudgetProgress(1000000, 750000, 70);
    expect(p.status).toBe('warning');
  });

  it('summarizes totals and status counts accurately using Decimal', () => {
    const items = [
      evaluateBudgetProgress(2000000, 500000, 80),  // safe
      evaluateBudgetProgress(1000000, 850000, 80),  // warning
      evaluateBudgetProgress(1000000, 1000000, 80), // reached
      evaluateBudgetProgress(1000000, 1200000, 80), // exceeded
    ];

    const summary = summarizeBudgets(items);
    expect(summary.totalLimit).toBe(5000000);
    expect(summary.totalSpent).toBe(3550000);
    expect(summary.totalRemaining).toBe(1450000);
    expect(summary.overallUsagePct).toBe(71);
    expect(summary.safeCount).toBe(1);
    expect(summary.warningCount).toBe(1);
    expect(summary.reachedCount).toBe(1);
    expect(summary.exceededCount).toBe(1);
  });

  it('computes previous month including January year rollover', () => {
    expect(getPreviousMonthString('2026-12')).toBe('2026-11');
    expect(getPreviousMonthString('2026-01')).toBe('2025-12');
  });
});
