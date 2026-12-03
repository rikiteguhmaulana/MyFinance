import { describe, it, expect } from 'vitest';
import {
  resolveReportPeriodWindow,
  shiftAnchorDate,
  computePeriodKpi,
  comparePeriods,
  buildCashflowSeries,
  buildCategoryBreakdown,
  buildAccountTypeDistribution,
  buildMemberBreakdown,
  getTopExpenses,
  type ReportTransactionInput,
} from '@/lib/reports/math';
import { buildReportCsv, escapeCsvCell } from '@/lib/reports/export';

const SAMPLE_TX: ReportTransactionInput[] = [
  {
    id: 'tx-1',
    type: 'income',
    amount: 10_000_000,
    transaction_date: '2026-12-01',
    description: 'Gaji Bulanan',
    account_id: 'acc-1',
    category_id: 'cat-salary',
    created_by: 'u-owner',
    account: { id: 'acc-1', name: 'BRI', color: '#3B82F6', type: 'bank' },
    category: { id: 'cat-salary', name: 'Gaji', color: '#10B981', icon: 'briefcase', type: 'income' },
    creator: { id: 'u-owner', full_name: 'Riki' },
  },
  {
    id: 'tx-2',
    type: 'expense',
    amount: 2_500_000,
    transaction_date: '2026-12-02',
    description: 'Belanja Bulanan',
    account_id: 'acc-1',
    category_id: 'cat-food',
    created_by: 'u-owner',
    account: { id: 'acc-1', name: 'BRI', color: '#3B82F6', type: 'bank' },
    category: { id: 'cat-food', name: 'Makanan & Minuman', color: '#EF4444', icon: 'utensils', type: 'expense' },
    creator: { id: 'u-owner', full_name: 'Riki' },
  },
  {
    id: 'tx-3',
    type: 'expense',
    amount: 500_000,
    transaction_date: '2026-12-03',
    description: 'Bensin Motor',
    account_id: 'acc-2',
    category_id: 'cat-trans',
    created_by: 'u-admin',
    account: { id: 'acc-2', name: 'Cash', color: '#F59E0B', type: 'cash' },
    category: { id: 'cat-trans', name: 'Transportasi', color: '#F59E0B', icon: 'car', type: 'expense' },
    creator: { id: 'u-admin', full_name: 'Ibu' },
  },
  {
    id: 'tx-4',
    type: 'transfer',
    amount: 3_000_000,
    transaction_date: '2026-12-03',
    description: 'Transfer ke Bibit',
    account_id: 'acc-1',
    category_id: null,
    created_by: 'u-owner',
    account: { id: 'acc-1', name: 'BRI', color: '#3B82F6', type: 'bank' },
    destination_account: { id: 'acc-3', name: 'Bibit', color: '#8B5CF6', type: 'investment' },
    category: null,
    creator: { id: 'u-owner', full_name: 'Riki' },
  },
];

describe('Phase 7 Reports & Analytics Math Engine', () => {
  it('resolves daily, weekly (Mon-Sun), monthly, yearly, and custom period windows accurately', () => {
    const daily = resolveReportPeriodWindow('daily', '2026-12-03');
    expect(daily.current.startDate).toBe('2026-12-03');
    expect(daily.current.endDate).toBe('2026-12-03');
    expect(daily.previous.startDate).toBe('2026-12-02');

    // 2026-12-03 is Thursday -> Mon Nov 30 to Sun Dec 6
    const weekly = resolveReportPeriodWindow('weekly', '2026-12-03');
    expect(weekly.current.startDate).toBe('2026-11-30');
    expect(weekly.current.endDate).toBe('2026-12-06');
    expect(weekly.previous.startDate).toBe('2026-11-23');
    expect(weekly.previous.endDate).toBe('2026-11-29');

    // Leap year February 2024
    const leapMonth = resolveReportPeriodWindow('monthly', '2024-02-15');
    expect(leapMonth.current.startDate).toBe('2024-02-01');
    expect(leapMonth.current.endDate).toBe('2024-02-29');
    expect(leapMonth.previous.startDate).toBe('2024-01-01');
    expect(leapMonth.previous.endDate).toBe('2024-01-31');

    const yearly = resolveReportPeriodWindow('yearly', '2026-06-15');
    expect(yearly.current.startDate).toBe('2026-01-01');
    expect(yearly.current.endDate).toBe('2026-12-31');
    expect(yearly.previous.startDate).toBe('2025-01-01');
    expect(yearly.previous.endDate).toBe('2025-12-31');

    // Custom with swapped dates (end before start) auto-normalizes
    const custom = resolveReportPeriodWindow('custom', '2026-12-03', '2026-12-10', '2026-12-01');
    expect(custom.current.startDate).toBe('2026-12-01');
    expect(custom.current.endDate).toBe('2026-12-10');
    expect(custom.previous.startDate).toBe('2026-11-21');
    expect(custom.previous.endDate).toBe('2026-11-30');
  });

  it('shifts anchor dates forward and backward across periods', () => {
    expect(shiftAnchorDate('daily', '2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftAnchorDate('weekly', '2026-12-03', 1)).toBe('2026-12-10');
    expect(shiftAnchorDate('monthly', '2026-01-15', -1)).toBe('2025-12-01');
    expect(shiftAnchorDate('yearly', '2026-05-01', 1)).toBe('2027-01-01');
  });

  it('computes exact KPIs excluding transfers and calculates savings rate and period deltas', () => {
    const kpi = computePeriodKpi(SAMPLE_TX, 31);
    expect(kpi.totalIncome).toBe(10_000_000);
    expect(kpi.totalExpense).toBe(3_000_000);
    expect(kpi.netCashFlow).toBe(7_000_000);
    expect(kpi.totalTransferVolume).toBe(3_000_000);
    expect(kpi.transferCount).toBe(1);
    expect(kpi.savingsRatePct).toBe(70);

    const prevTx = [
      { type: 'income' as const, amount: 8_000_000 },
      { type: 'expense' as const, amount: 4_000_000 },
    ];
    const cmp = comparePeriods(SAMPLE_TX, prevTx, 31, 30);
    expect(cmp.incomeDelta).toBe(2_000_000);
    expect(cmp.incomeDeltaPct).toBe(25);
    expect(cmp.expenseDelta).toBe(-1_000_000);
    expect(cmp.expenseDeltaPct).toBe(-25);
    expect(cmp.netCashFlowDelta).toBe(3_000_000);
    expect(cmp.netCashFlowDeltaPct).toBe(75);
  });

  it('returns null savingsRatePct when totalIncome is 0', () => {
    const kpi = computePeriodKpi([{ type: 'expense', amount: 150_000 }], 1);
    expect(kpi.savingsRatePct).toBeNull();
    expect(kpi.netCashFlow).toBe(-150_000);
  });

  it('builds chronological cashflow series for yearly and weekly periods excluding transfers', () => {
    const yearlyWin = resolveReportPeriodWindow('yearly', '2026-12-03');
    const yearlySeries = buildCashflowSeries('yearly', yearlyWin.current, SAMPLE_TX);
    expect(yearlySeries).toHaveLength(12);
    const decBucket = yearlySeries[11];
    expect(decBucket?.label).toBe('Des');
    expect(decBucket?.income).toBe(10_000_000);
    expect(decBucket?.expense).toBe(3_000_000);
    expect(decBucket?.net).toBe(7_000_000);

    const weeklyWin = resolveReportPeriodWindow('weekly', '2026-12-03');
    const weeklySeries = buildCashflowSeries('weekly', weeklyWin.current, SAMPLE_TX);
    expect(weeklySeries).toHaveLength(7);
  });

  it('computes category breakdown, top expenses, account distribution, and member contributions', () => {
    const expCats = buildCategoryBreakdown(SAMPLE_TX, 'expense');
    expect(expCats).toHaveLength(2);
    expect(expCats[0]?.name).toBe('Makanan & Minuman');
    expect(expCats[0]?.total).toBe(2_500_000);
    expect(expCats[0]?.sharePct).toBe(83.3);
    expect(expCats[1]?.name).toBe('Transportasi');
    expect(expCats[1]?.sharePct).toBe(16.7);

    const top = getTopExpenses(SAMPLE_TX, 5);
    expect(top).toHaveLength(2);
    expect(top[0]?.id).toBe('tx-2');

    const dist = buildAccountTypeDistribution([
      { type: 'bank', current_balance: 7_000_000 },
      { type: 'investment', current_balance: 3_000_000 },
      { type: 'cash', current_balance: 0, is_archived: true },
    ]);
    expect(dist).toHaveLength(2);
    expect(dist[0]?.type).toBe('bank');
    expect(dist[0]?.sharePct).toBe(70);

    const members = buildMemberBreakdown(SAMPLE_TX, [
      { user_id: 'u-owner', role: 'owner', profiles: { full_name: 'Riki' } },
      { user_id: 'u-admin', role: 'admin', profiles: { full_name: 'Ibu' } },
    ]);
    expect(members).toHaveLength(2);
    expect(members[0]?.name).toBe('Riki');
    expect(members[0]?.income).toBe(10_000_000);
    expect(members[0]?.expense).toBe(2_500_000);
    expect(members[1]?.name).toBe('Ibu');
    expect(members[1]?.expense).toBe(500_000);
  });

  it('escapes CSV cells safely and outputs UTF-8 BOM Excel-compatible CSV', () => {
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe('"\'=SUM(A1:A5)"');
    expect(escapeCsvCell('Makan "Siang", Nasi')).toBe('"Makan ""Siang"", Nasi"');

    const win = resolveReportPeriodWindow('monthly', '2026-12-03');
    const cmp = comparePeriods(SAMPLE_TX, [], 31, 30);
    const csv = buildReportCsv({
      workspaceName: 'Keluarga Riki',
      generatedBy: 'Riki',
      generatedAtLabel: '3 Desember 2026 (WIB)',
      window: win,
      comparison: cmp,
      expenseCategories: buildCategoryBreakdown(SAMPLE_TX, 'expense'),
      incomeCategories: buildCategoryBreakdown(SAMPLE_TX, 'income'),
      transactions: SAMPLE_TX,
      accounts: [],
      netWorthSnapshot: {
        totalLiquidBalance: 10_000_000,
        totalOpenReceivable: 0,
        totalOpenPayable: 0,
        estimatedNetWorth: 10_000_000,
      },
    });

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('LAPORAN KEUANGAN MYFINANCE');
    expect(csv).toContain('Belanja Bulanan');
    expect(csv).toContain('Transfer ke Bibit');
  });
});
