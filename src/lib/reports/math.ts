import Decimal from 'decimal.js-light';
import type { AccountType, FamilyRole, TransactionType } from '@/types/database.types';

export type ReportPeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  label: string;
}

export interface ReportPeriodWindow {
  period: ReportPeriodType;
  current: DateRange;
  previous: DateRange;
}

export interface ReportTransactionInput {
  id: string;
  type: TransactionType;
  amount: number;
  transaction_date: string;
  description: string;
  notes?: string | null;
  account_id: string;
  category_id: string | null;
  created_by: string | null;
  account?: { id: string; name: string; color: string; type: AccountType } | null;
  destination_account?: { id: string; name: string; color: string; type: AccountType } | null;
  category?: { id: string; name: string; color: string; icon: string; type: 'income' | 'expense' } | null;
  creator?: { id: string; full_name: string } | null;
}

export interface PeriodKpiSummary {
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  totalTransferVolume: number;
  incomeCount: number;
  expenseCount: number;
  transferCount: number;
  totalTransactionCount: number;
  savingsRatePct: number | null; // null if totalIncome <= 0
  averageDailyExpense: number;
}

export interface PeriodComparisonMetrics {
  current: PeriodKpiSummary;
  previous: PeriodKpiSummary;
  incomeDelta: number;
  incomeDeltaPct: number | null;
  expenseDelta: number;
  expenseDeltaPct: number | null;
  netCashFlowDelta: number;
  netCashFlowDeltaPct: number | null;
}

export interface CashflowBucket {
  key: string;
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  color: string;
  total: number;
  count: number;
  sharePct: number;
}

export interface AccountTypeSlice {
  type: AccountType;
  label: string;
  color: string;
  totalBalance: number;
  accountCount: number;
  sharePct: number;
}

export interface MemberContributionRow {
  userId: string;
  name: string;
  role: FamilyRole | 'unknown';
  income: number;
  expense: number;
  netCashFlow: number;
  txCount: number;
}

const MONTH_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const MONTH_LONG_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const DAY_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const ACCOUNT_TYPE_DISPLAY: Record<AccountType, { label: string; color: string }> = {
  bank: { label: 'Rekening Bank', color: '#3B82F6' },
  ewallet: { label: 'E-Wallet', color: '#10B981' },
  cash: { label: 'Uang Tunai', color: '#F59E0B' },
  investment: { label: 'Investasi', color: '#8B5CF6' },
  other: { label: 'Lainnya', color: '#64748B' },
};

/** Parse YYYY-MM-DD into UTC Date (midnight) to avoid local timezone drift */
export function parseIsoDateUTC(iso: string): Date {
  const parts = iso.split('-').map(Number);
  const y = parts[0] || 2026;
  const m = parts[1] || 1;
  const d = parts[2] || 1;
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIsoDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysUTC(iso: string, days: number): string {
  const dt = parseIsoDateUTC(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDateUTC(dt);
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const s = parseIsoDateUTC(startDate).getTime();
  const e = parseIsoDateUTC(endDate).getTime();
  if (e < s) return 1;
  return Math.floor((e - s) / 86_400_000) + 1;
}

function formatShortDateID(iso: string): string {
  const dt = parseIsoDateUTC(iso);
  return `${dt.getUTCDate()} ${MONTH_SHORT_ID[dt.getUTCMonth()]}`;
}

function formatFullDateID(iso: string): string {
  const dt = parseIsoDateUTC(iso);
  return `${dt.getUTCDate()} ${MONTH_LONG_ID[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

function getLastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/**
 * Computes current and previous period DateRanges cleanly for Harian / Mingguan / Bulanan / Tahunan / Kustom.
 */
export function resolveReportPeriodWindow(
  period: ReportPeriodType,
  anchorDate: string,
  customStart?: string,
  customEnd?: string
): ReportPeriodWindow {
  const anchor = parseIsoDateUTC(anchorDate);
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth() + 1; // 1..12

  if (period === 'daily') {
    const prevDate = addDaysUTC(anchorDate, -1);
    return {
      period,
      current: {
        startDate: anchorDate,
        endDate: anchorDate,
        label: formatFullDateID(anchorDate),
      },
      previous: {
        startDate: prevDate,
        endDate: prevDate,
        label: formatFullDateID(prevDate),
      },
    };
  }

  if (period === 'weekly') {
    // ISO week: Monday (1) to Sunday (7)
    const dow = anchor.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
    const offsetToMonday = dow === 0 ? -6 : 1 - dow;
    const weekStart = addDaysUTC(anchorDate, offsetToMonday);
    const weekEnd = addDaysUTC(weekStart, 6);
    const prevStart = addDaysUTC(weekStart, -7);
    const prevEnd = addDaysUTC(weekStart, -1);

    return {
      period,
      current: {
        startDate: weekStart,
        endDate: weekEnd,
        label: `${formatShortDateID(weekStart)} – ${formatFullDateID(weekEnd)}`,
      },
      previous: {
        startDate: prevStart,
        endDate: prevEnd,
        label: `${formatShortDateID(prevStart)} – ${formatFullDateID(prevEnd)}`,
      },
    };
  }

  if (period === 'monthly') {
    const mm = String(m).padStart(2, '0');
    const lastDay = getLastDayOfMonth(y, m);
    const curStart = `${y}-${mm}-01`;
    const curEnd = `${y}-${mm}-${String(lastDay).padStart(2, '0')}`;

    const prevYear = m === 1 ? y - 1 : y;
    const prevMonth = m === 1 ? 12 : m - 1;
    const prevMM = String(prevMonth).padStart(2, '0');
    const prevLastDay = getLastDayOfMonth(prevYear, prevMonth);

    return {
      period,
      current: {
        startDate: curStart,
        endDate: curEnd,
        label: `${MONTH_LONG_ID[m - 1]} ${y}`,
      },
      previous: {
        startDate: `${prevYear}-${prevMM}-01`,
        endDate: `${prevYear}-${prevMM}-${String(prevLastDay).padStart(2, '0')}`,
        label: `${MONTH_LONG_ID[prevMonth - 1]} ${prevYear}`,
      },
    };
  }

  if (period === 'yearly') {
    const prevYear = y - 1;
    return {
      period,
      current: {
        startDate: `${y}-01-01`,
        endDate: `${y}-12-31`,
        label: `Tahun ${y}`,
      },
      previous: {
        startDate: `${prevYear}-01-01`,
        endDate: `${prevYear}-12-31`,
        label: `Tahun ${prevYear}`,
      },
    };
  }

  // Custom range
  let s = customStart || anchorDate;
  let e = customEnd || anchorDate;
  if (s > e) {
    const tmp = s;
    s = e;
    e = tmp;
  }
  const spanDays = diffDaysInclusive(s, e);
  const prevEnd = addDaysUTC(s, -1);
  const prevStart = addDaysUTC(s, -spanDays);

  return {
    period: 'custom',
    current: {
      startDate: s,
      endDate: e,
      label: s === e ? formatFullDateID(s) : `${formatShortDateID(s)} – ${formatFullDateID(e)}`,
    },
    previous: {
      startDate: prevStart,
      endDate: prevEnd,
      label:
        prevStart === prevEnd
          ? formatFullDateID(prevStart)
          : `${formatShortDateID(prevStart)} – ${formatFullDateID(prevEnd)}`,
    },
  };
}

/**
 * Shifts the anchor date forward or backward by 1 unit of the chosen period.
 */
export function shiftAnchorDate(
  period: ReportPeriodType,
  anchorDate: string,
  direction: -1 | 1
): string {
  const dt = parseIsoDateUTC(anchorDate);
  if (period === 'daily') {
    return addDaysUTC(anchorDate, direction);
  }
  if (period === 'weekly') {
    return addDaysUTC(anchorDate, direction * 7);
  }
  if (period === 'monthly') {
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + direction;
    const shifted = new Date(Date.UTC(y, m, 1));
    return formatIsoDateUTC(shifted);
  }
  if (period === 'yearly') {
    const shifted = new Date(Date.UTC(dt.getUTCFullYear() + direction, 0, 1));
    return formatIsoDateUTC(shifted);
  }
  return anchorDate;
}

export function computeDeltaPercent(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  const pct = new Decimal(current)
    .minus(previous)
    .div(Math.abs(previous))
    .times(100)
    .toNumber();
  return Math.round(pct * 10) / 10;
}

/**
 * Computes exact whole-Rupiah KPI summary for a period (transfers strictly excluded from flow).
 */
export function computePeriodKpi(
  transactions: Array<{ type: TransactionType; amount: number }>,
  spanDays = 1
): PeriodKpiSummary {
  let income = new Decimal(0);
  let expense = new Decimal(0);
  let transferVolume = new Decimal(0);
  let incomeCount = 0;
  let expenseCount = 0;
  let transferCount = 0;

  for (const tx of transactions) {
    const amt = new Decimal(tx.amount || 0);
    if (tx.type === 'income') {
      income = income.plus(amt);
      incomeCount += 1;
    } else if (tx.type === 'expense') {
      expense = expense.plus(amt);
      expenseCount += 1;
    } else if (tx.type === 'transfer') {
      transferVolume = transferVolume.plus(amt);
      transferCount += 1;
    }
  }

  const totalIncome = income.toNumber();
  const totalExpense = expense.toNumber();
  const netCashFlow = income.minus(expense).toNumber();

  let savingsRatePct: number | null = null;
  if (totalIncome > 0) {
    const rawRate = new Decimal(netCashFlow).div(totalIncome).times(100).toNumber();
    savingsRatePct = Math.round(rawRate * 10) / 10;
  }

  const safeDays = Math.max(1, spanDays);
  const averageDailyExpense = Math.round(expense.div(safeDays).toNumber());

  return {
    totalIncome,
    totalExpense,
    netCashFlow,
    totalTransferVolume: transferVolume.toNumber(),
    incomeCount,
    expenseCount,
    transferCount,
    totalTransactionCount: transactions.length,
    savingsRatePct,
    averageDailyExpense,
  };
}

export function comparePeriods(
  currentTransactions: Array<{ type: TransactionType; amount: number }>,
  previousTransactions: Array<{ type: TransactionType; amount: number }>,
  currentSpanDays: number,
  previousSpanDays: number
): PeriodComparisonMetrics {
  const current = computePeriodKpi(currentTransactions, currentSpanDays);
  const previous = computePeriodKpi(previousTransactions, previousSpanDays);

  const incomeDelta = new Decimal(current.totalIncome).minus(previous.totalIncome).toNumber();
  const expenseDelta = new Decimal(current.totalExpense).minus(previous.totalExpense).toNumber();
  const netCashFlowDelta = new Decimal(current.netCashFlow).minus(previous.netCashFlow).toNumber();

  return {
    current,
    previous,
    incomeDelta,
    incomeDeltaPct: computeDeltaPercent(current.totalIncome, previous.totalIncome),
    expenseDelta,
    expenseDeltaPct: computeDeltaPercent(current.totalExpense, previous.totalExpense),
    netCashFlowDelta,
    netCashFlowDeltaPct: computeDeltaPercent(current.netCashFlow, previous.netCashFlow),
  };
}

/**
 * Builds chronological cashflow buckets for charts (excluding transfers from income/expense bars).
 */
export function buildCashflowSeries(
  period: ReportPeriodType,
  range: DateRange,
  transactions: Array<{ type: TransactionType; amount: number; transaction_date: string }>,
  previousRange?: DateRange,
  previousTransactions?: Array<{ type: TransactionType; amount: number; transaction_date: string }>
): CashflowBucket[] {
  // For daily view, compare previous day vs selected day for meaningful visual trend
  if (period === 'daily') {
    const curKpi = computePeriodKpi(transactions, 1);
    const prevKpi = computePeriodKpi(previousTransactions || [], 1);
    return [
      {
        key: previousRange?.startDate || 'prev',
        label: previousRange ? formatShortDateID(previousRange.startDate) : 'Kemarin',
        income: prevKpi.totalIncome,
        expense: prevKpi.totalExpense,
        net: prevKpi.netCashFlow,
      },
      {
        key: range.startDate,
        label: formatShortDateID(range.startDate),
        income: curKpi.totalIncome,
        expense: curKpi.totalExpense,
        net: curKpi.netCashFlow,
      },
    ];
  }

  const spanDays = diffDaysInclusive(range.startDate, range.endDate);
  const useMonthlyBuckets = period === 'yearly' || (period === 'custom' && spanDays > 62);

  const bucketMap = new Map<string, { label: string; income: Decimal; expense: Decimal }>();

  if (useMonthlyBuckets) {
    const startDt = parseIsoDateUTC(range.startDate);
    const endDt = parseIsoDateUTC(range.endDate);
    let cy = startDt.getUTCFullYear();
    let cm = startDt.getUTCMonth();
    const endKey = `${endDt.getUTCFullYear()}-${String(endDt.getUTCMonth() + 1).padStart(2, '0')}`;

    while (true) {
      const key = `${cy}-${String(cm + 1).padStart(2, '0')}`;
      const monthLabel = MONTH_SHORT_ID[cm] ?? '';
      const label =
        period === 'yearly' ? monthLabel : `${monthLabel} ${String(cy).slice(2)}`;
      bucketMap.set(key, { label, income: new Decimal(0), expense: new Decimal(0) });
      if (key >= endKey || bucketMap.size > 60) break;
      cm += 1;
      if (cm > 11) {
        cm = 0;
        cy += 1;
      }
    }

    for (const tx of transactions) {
      if (tx.type === 'transfer') continue;
      const key = tx.transaction_date.slice(0, 7);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (tx.type === 'income') bucket.income = bucket.income.plus(tx.amount);
      if (tx.type === 'expense') bucket.expense = bucket.expense.plus(tx.amount);
    }
  } else {
    // Daily buckets
    let cursor = range.startDate;
    let guard = 0;
    while (cursor <= range.endDate && guard < 90) {
      const dt = parseIsoDateUTC(cursor);
      let label: string;
      if (period === 'weekly') {
        label = `${DAY_SHORT_ID[dt.getUTCDay()]} ${dt.getUTCDate()}`;
      } else if (period === 'monthly') {
        label = String(dt.getUTCDate());
      } else {
        label = formatShortDateID(cursor);
      }
      bucketMap.set(cursor, { label, income: new Decimal(0), expense: new Decimal(0) });
      cursor = addDaysUTC(cursor, 1);
      guard += 1;
    }

    for (const tx of transactions) {
      if (tx.type === 'transfer') continue;
      const bucket = bucketMap.get(tx.transaction_date);
      if (!bucket) continue;
      if (tx.type === 'income') bucket.income = bucket.income.plus(tx.amount);
      if (tx.type === 'expense') bucket.expense = bucket.expense.plus(tx.amount);
    }
  }

  return Array.from(bucketMap.entries()).map(([key, b]) => ({
    key,
    label: b.label,
    income: b.income.toNumber(),
    expense: b.expense.toNumber(),
    net: b.income.minus(b.expense).toNumber(),
  }));
}

/**
 * Aggregates transactions by category for either 'expense' or 'income', sorted descending by total.
 */
export function buildCategoryBreakdown(
  transactions: ReportTransactionInput[],
  targetType: 'expense' | 'income'
): CategoryBreakdownItem[] {
  const map = new Map<
    string,
    { categoryId: string; name: string; color: string; total: Decimal; count: number }
  >();
  let grandTotal = new Decimal(0);

  for (const tx of transactions) {
    if (tx.type !== targetType) continue;
    const catId = tx.category_id || 'uncategorized';
    const name = tx.category?.name || 'Tanpa Kategori';
    const color = tx.category?.color || '#64748B';
    const amt = new Decimal(tx.amount || 0);
    grandTotal = grandTotal.plus(amt);

    const existing = map.get(catId);
    if (existing) {
      existing.total = existing.total.plus(amt);
      existing.count += 1;
    } else {
      map.set(catId, { categoryId: catId, name, color, total: amt, count: 1 });
    }
  }

  const totalNum = grandTotal.toNumber();
  return Array.from(map.values())
    .map((item) => {
      const total = item.total.toNumber();
      const sharePct =
        totalNum > 0 ? Math.round(item.total.div(grandTotal).times(100).toNumber() * 10) / 10 : 0;
      return {
        categoryId: item.categoryId,
        name: item.name,
        color: item.color,
        total,
        count: item.count,
        sharePct,
      };
    })
    .sort((a, b) => b.total - a.total);
}

/**
 * Groups active accounts by AccountType for portfolio distribution visualization.
 */
export function buildAccountTypeDistribution(
  accounts: Array<{ type: AccountType; current_balance: number; is_archived?: boolean }>
): AccountTypeSlice[] {
  const active = accounts.filter((a) => !a.is_archived);
  const map = new Map<AccountType, { total: Decimal; count: number }>();
  let positiveTotal = new Decimal(0);

  for (const acc of active) {
    const bal = new Decimal(acc.current_balance || 0);
    if (bal.gt(0)) positiveTotal = positiveTotal.plus(bal);
    const existing = map.get(acc.type);
    if (existing) {
      existing.total = existing.total.plus(bal);
      existing.count += 1;
    } else {
      map.set(acc.type, { total: bal, count: 1 });
    }
  }

  const posTotalNum = positiveTotal.toNumber();

  return Array.from(map.entries())
    .map(([type, data]) => {
      const meta = ACCOUNT_TYPE_DISPLAY[type] || ACCOUNT_TYPE_DISPLAY.other;
      const totalBalance = data.total.toNumber();
      const sharePct =
        posTotalNum > 0 && totalBalance > 0
          ? Math.round(data.total.div(positiveTotal).times(100).toNumber() * 10) / 10
          : 0;
      return {
        type,
        label: meta.label,
        color: meta.color,
        totalBalance,
        accountCount: data.count,
        sharePct,
      };
    })
    .sort((a, b) => b.totalBalance - a.totalBalance);
}

/**
 * Aggregates income/expense/net per family member (for Owner & Admin analytical overview).
 */
export function buildMemberBreakdown(
  transactions: ReportTransactionInput[],
  members: Array<{ user_id: string; role: FamilyRole; profiles?: { full_name?: string } | null }>
): MemberContributionRow[] {
  const memberMeta = new Map(
    members.map((m) => [
      m.user_id,
      { name: m.profiles?.full_name || 'Anggota', role: m.role as FamilyRole | 'unknown' },
    ])
  );

  const map = new Map<
    string,
    { name: string; role: FamilyRole | 'unknown'; income: Decimal; expense: Decimal; txCount: number }
  >();

  for (const tx of transactions) {
    if (tx.type === 'transfer') continue;
    const uid = tx.created_by || 'unknown';
    const meta = memberMeta.get(uid) || {
      name: tx.creator?.full_name || 'Anggota Lain',
      role: 'unknown' as const,
    };

    const existing = map.get(uid) || {
      name: meta.name,
      role: meta.role,
      income: new Decimal(0),
      expense: new Decimal(0),
      txCount: 0,
    };

    if (tx.type === 'income') existing.income = existing.income.plus(tx.amount || 0);
    if (tx.type === 'expense') existing.expense = existing.expense.plus(tx.amount || 0);
    existing.txCount += 1;
    map.set(uid, existing);
  }

  return Array.from(map.entries())
    .map(([userId, row]) => ({
      userId,
      name: row.name,
      role: row.role,
      income: row.income.toNumber(),
      expense: row.expense.toNumber(),
      netCashFlow: row.income.minus(row.expense).toNumber(),
      txCount: row.txCount,
    }))
    .sort((a, b) => b.expense + b.income - (a.expense + a.income));
}

export function getTopExpenses(
  transactions: ReportTransactionInput[],
  limit = 5
): ReportTransactionInput[] {
  return transactions
    .filter((tx) => tx.type === 'expense')
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
}
