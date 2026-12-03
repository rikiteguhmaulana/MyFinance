import { describe, it, expect } from 'vitest';
import { diffCalendarDays, evaluateBill, summarizeBills } from '@/lib/bills/math';

describe('Phase 5 Bills Reminder Windows & Payment Math', () => {
  it('computes exact calendar day differences across month and year boundaries', () => {
    expect(diffCalendarDays('2026-12-01', '2026-12-01')).toBe(0);
    expect(diffCalendarDays('2026-12-01', '2026-12-08')).toBe(7);
    expect(diffCalendarDays('2026-12-01', '2026-11-28')).toBe(-3);
    expect(diffCalendarDays('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('classifies all reminder windows accurately (overdue, Hari H, H-1, H-3, H-7, upcoming, paid)', () => {
    const today = '2026-12-01';

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-11-30', todayStr: today })
        .reminderWindow
    ).toBe('overdue');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-12-01', todayStr: today })
        .reminderWindow
    ).toBe('due_today');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-12-02', todayStr: today })
        .reminderWindow
    ).toBe('h_minus_1');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-12-04', todayStr: today })
        .reminderWindow
    ).toBe('h_minus_3');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-12-08', todayStr: today })
        .reminderWindow
    ).toBe('h_minus_7');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 0, status: 'unpaid', dueDate: '2026-12-15', todayStr: today })
        .reminderWindow
    ).toBe('upcoming');

    expect(
      evaluateBill({ amount: 500000, paidAmount: 500000, status: 'paid', dueDate: '2026-11-30', todayStr: today })
        .reminderWindow
    ).toBe('paid');
  });

  it('calculates partial payment progress and aggregates KPI summary with Decimal', () => {
    const today = '2026-12-01';
    const b1 = evaluateBill({
      amount: 1000000,
      paidAmount: 400000,
      status: 'partially_paid',
      dueDate: '2026-12-02',
      todayStr: today,
    });
    expect(b1.remainingAmount).toBe(600000);
    expect(b1.paidPct).toBe(40);
    expect(b1.isUrgent).toBe(true);

    const b2 = evaluateBill({
      amount: 300000,
      paidAmount: 0,
      status: 'unpaid',
      dueDate: '2026-11-29',
      todayStr: today,
    });

    const b3 = evaluateBill({
      amount: 500000,
      paidAmount: 500000,
      status: 'paid',
      dueDate: '2026-12-01',
      todayStr: today,
    });

    const summary = summarizeBills([
      { status: 'partially_paid', evaluation: b1 },
      { status: 'unpaid', evaluation: b2 },
      { status: 'paid', evaluation: b3 },
    ]);

    expect(summary.unpaidCount).toBe(1);
    expect(summary.partiallyPaidCount).toBe(1);
    expect(summary.paidCount).toBe(1);
    expect(summary.urgentCount).toBe(2);
    expect(summary.overdueCount).toBe(1);
    expect(summary.totalRemainingPayable).toBe(900000);
    expect(summary.totalPaid).toBe(900000);
  });
});
