import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import { reportsService, type ReportsDataset } from '@/services/reports.service'
import {
  buildAccountTypeDistribution,
  buildCashflowSeries,
  buildCategoryBreakdown,
  buildMemberBreakdown,
  comparePeriods,
  diffDaysInclusive,
  getTopExpenses,
  resolveReportPeriodWindow,
  shiftAnchorDate,
  type ReportPeriodType,
} from '@/lib/reports/math'
import { downloadReportCsv, exportReportPdf } from '@/lib/reports/export'
import { computeTotalBalance } from '@/lib/ledger/math'
import { summarizeDebts } from '@/lib/debts/math'
import { formatCurrencyIDR } from '@/lib/formatters/currency'
import { formatDateID, getTodayJakartaString } from '@/lib/formatters/date'
import {
  BarChart3,
  Download,
  FileText,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Wallet,
  Landmark,
  Users,
  PieChart as PieChartIcon,
  Calendar,
  Loader2,
  AlertCircle,
  CheckCircle2,
  X,
  PiggyBank,
  Flame,
} from 'lucide-react'

const PERIOD_TABS: Array<{ key: ReportPeriodType; label: string }> = [
  { key: 'daily', label: 'Harian' },
  { key: 'weekly', label: 'Mingguan' },
  { key: 'monthly', label: 'Bulanan' },
  { key: 'yearly', label: 'Tahunan' },
  { key: 'custom', label: 'Kustom' },
]

function formatCompactIDR(value: number): string {
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1).replace('.0', '')} M`
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace('.0', '')} jt`
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)} rb`
  return `${sign}${abs}`
}

function getSavingsHealthBadge(rate: number | null): {
  label: string
  variant: 'success' | 'warning' | 'destructive' | 'secondary'
} {
  if (rate === null) return { label: 'Belum ada pemasukan', variant: 'secondary' }
  if (rate >= 20) return { label: 'Sangat Sehat (≥20%)', variant: 'success' }
  if (rate >= 10) return { label: 'Cukup Baik', variant: 'success' }
  if (rate >= 0) return { label: 'Perlu Penghematan', variant: 'warning' }
  return { label: 'Defisit', variant: 'destructive' }
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    name?: string
    value?: number
    color?: string
  }>
  label?: string
}

function CashflowTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="rounded-xl border border-border bg-card/95 backdrop-blur-md p-3 shadow-xl text-xs space-y-1.5 min-w-[170px]">
      <p className="font-semibold text-foreground border-b border-border/60 pb-1">{label}</p>
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || '#10B981' }}
            />
            {entry.name}
          </span>
          <span className="font-mono font-semibold text-foreground">
            {formatCurrencyIDR(Number(entry.value || 0))}
          </span>
        </div>
      ))}
    </div>
  )
}

function DeltaPill({
  pct,
  delta,
  invertGood = false,
}: {
  pct: number | null
  delta: number
  invertGood?: boolean
}) {
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground">
        0% vs periode lalu
      </span>
    )
  }

  const isPositiveDelta = delta > 0
  const isGood = invertGood ? !isPositiveDelta : isPositiveDelta
  const colorClass = isGood
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-rose-600 dark:text-rose-400'

  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${colorClass}`}>
      {isPositiveDelta ? (
        <TrendingUp className="h-3 w-3 shrink-0" />
      ) : (
        <TrendingDown className="h-3 w-3 shrink-0" />
      )}
      {pct !== null
        ? `${isPositiveDelta ? '+' : ''}${pct}% vs lalu`
        : `${isPositiveDelta ? '+' : ''}${formatCurrencyIDR(delta)} vs lalu`}
    </span>
  )
}

export function ReportsPage() {
  const { user, profile } = useAuth()
  const { activeFamily, activeRole, members } = useFamily()

  const todayStr = getTodayJakartaString()
  const [period, setPeriod] = useState<ReportPeriodType>('monthly')
  const [anchorDate, setAnchorDate] = useState(todayStr)
  const [customStart, setCustomStart] = useState(`${todayStr.slice(0, 7)}-01`)
  const [customEnd, setCustomEnd] = useState(todayStr)

  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [chartStyle, setChartStyle] = useState<'bar' | 'area'>('bar')
  const [categoryTab, setCategoryTab] = useState<'expense' | 'income'>('expense')
  const [showAllLedgerRows, setShowAllLedgerRows] = useState(false)

  const [dataset, setDataset] = useState<ReportsDataset>({
    currentTransactions: [],
    previousTransactions: [],
    accounts: [],
    debts: [],
  })
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isMember = isFamilyMode && activeRole === 'member'
  const canInspectMembers = isFamilyMode && !isMember && members.length > 1

  const periodWindow = useMemo(
    () => resolveReportPeriodWindow(period, anchorDate, customStart, customEnd),
    [period, anchorDate, customStart, customEnd]
  )

  const loadReports = useCallback(async () => {
    if (!activeFamily) {
      setDataset({ currentTransactions: [], previousTransactions: [], accounts: [], debts: [] })
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const data = await reportsService.getReportsDataset(
        activeFamily.id,
        periodWindow,
        selectedAccountId || undefined
      )
      setDataset(data)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memuat data laporan keuangan.',
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily, periodWindow, selectedAccountId])

  useEffect(() => {
    loadReports()
  }, [loadReports])

  // Reset member/account filters when switching workspace
  useEffect(() => {
    setSelectedAccountId('')
    setSelectedMemberId('')
  }, [activeFamily?.id])

  // Optional member filter (for Owner/Admin in Family Mode)
  const currentTx = useMemo(() => {
    if (!canInspectMembers || !selectedMemberId) return dataset.currentTransactions
    return dataset.currentTransactions.filter((t) => t.created_by === selectedMemberId)
  }, [dataset.currentTransactions, canInspectMembers, selectedMemberId])

  const previousTx = useMemo(() => {
    if (!canInspectMembers || !selectedMemberId) return dataset.previousTransactions
    return dataset.previousTransactions.filter((t) => t.created_by === selectedMemberId)
  }, [dataset.previousTransactions, canInspectMembers, selectedMemberId])

  const currentSpanDays = useMemo(
    () => diffDaysInclusive(periodWindow.current.startDate, periodWindow.current.endDate),
    [periodWindow.current]
  )
  const previousSpanDays = useMemo(
    () => diffDaysInclusive(periodWindow.previous.startDate, periodWindow.previous.endDate),
    [periodWindow.previous]
  )

  const comparison = useMemo(
    () => comparePeriods(currentTx, previousTx, currentSpanDays, previousSpanDays),
    [currentTx, previousTx, currentSpanDays, previousSpanDays]
  )

  const cashflowSeries = useMemo(
    () =>
      buildCashflowSeries(
        period,
        periodWindow.current,
        currentTx,
        periodWindow.previous,
        previousTx
      ),
    [period, periodWindow, currentTx, previousTx]
  )

  const expenseCategories = useMemo(
    () => buildCategoryBreakdown(currentTx, 'expense'),
    [currentTx]
  )
  const incomeCategories = useMemo(
    () => buildCategoryBreakdown(currentTx, 'income'),
    [currentTx]
  )
  const activeCategories = categoryTab === 'expense' ? expenseCategories : incomeCategories

  const comparisonChartData = useMemo(
    () => [
      {
        metric: 'Pemasukan',
        'Periode Lalu': comparison.previous.totalIncome,
        'Periode Ini': comparison.current.totalIncome,
      },
      {
        metric: 'Pengeluaran',
        'Periode Lalu': comparison.previous.totalExpense,
        'Periode Ini': comparison.current.totalExpense,
      },
      {
        metric: 'Arus Kas Bersih',
        'Periode Lalu': comparison.previous.netCashFlow,
        'Periode Ini': comparison.current.netCashFlow,
      },
    ],
    [comparison]
  )

  const topExpenses = useMemo(() => getTopExpenses(currentTx, 5), [currentTx])

  const totalLiquidBalance = useMemo(
    () => computeTotalBalance(dataset.accounts.map((a) => a.current_balance)),
    [dataset.accounts]
  )
  const debtsSummary = useMemo(
    () => summarizeDebts(dataset.debts, totalLiquidBalance),
    [dataset.debts, totalLiquidBalance]
  )
  const accountDistribution = useMemo(
    () => buildAccountTypeDistribution(dataset.accounts),
    [dataset.accounts]
  )
  const memberBreakdown = useMemo(
    () => (canInspectMembers ? buildMemberBreakdown(dataset.currentTransactions, members) : []),
    [canInspectMembers, dataset.currentTransactions, members]
  )

  const savingsHealth = getSavingsHealthBadge(comparison.current.savingsRatePct)
  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Pengguna'

  const buildExportPayload = () => ({
    workspaceName: isMember
      ? `Keuangan Pribadi (${displayName})`
      : activeFamily?.name || 'MyFinance',
    generatedBy: displayName,
    generatedAtLabel: `${formatDateID(todayStr)} (WIB)`,
    window: periodWindow,
    comparison,
    expenseCategories,
    incomeCategories,
    transactions: currentTx,
    accounts: dataset.accounts,
    netWorthSnapshot: {
      totalLiquidBalance,
      totalOpenReceivable: debtsSummary.totalOpenReceivable,
      totalOpenPayable: debtsSummary.totalOpenPayable,
      estimatedNetWorth: debtsSummary.estimatedNetWorth,
    },
  })

  const handleExportCsv = () => {
    try {
      downloadReportCsv(buildExportPayload())
      setFeedback({
        type: 'success',
        text: `Laporan CSV periode ${periodWindow.current.label} berhasil diunduh.`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal mengekspor CSV.' })
    }
  }

  const handleExportPdf = () => {
    const ok = exportReportPdf(buildExportPayload())
    if (!ok) {
      setFeedback({
        type: 'error',
        text: 'Browser memblokir jendela cetak PDF. Izinkan pop-up untuk situs ini lalu coba lagi.',
      })
    }
  }

  const displayedLedgerRows = showAllLedgerRows ? currentTx : currentTx.slice(0, 15)

  return (
    <div className="space-y-6">
      {/* Header & Export Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-primary" />
              Laporan &amp; Analitik Keuangan
            </h2>
            <Badge variant="secondary">
              {isMember
                ? 'Laporan Pribadi Saya'
                : isFamilyMode
                ? 'Ruang Keluarga'
                : 'Mode Pribadi'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Analisis arus kas harian, mingguan, bulanan, tahunan, komposisi kategori, dan perbandingan periode{' '}
            <strong>{isMember ? displayName : activeFamily?.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loading || !activeFamily}
            onClick={handleExportCsv}
            className="gap-1.5"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={loading || !activeFamily}
            onClick={handleExportPdf}
            className="gap-1.5"
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-destructive/10 border-destructive/30 text-destructive'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Period Switcher & Filter Bar */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Period Mode Segmented Control */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-muted/60 p-1 border border-border">
              {PERIOD_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setPeriod(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    period === tab.key
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Period Navigator */}
            {period === 'custom' ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground font-medium">Dari:</span>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-input bg-background text-foreground text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground font-medium">Sampai:</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-input bg-background text-foreground text-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-border bg-background overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAnchorDate((d) => shiftAnchorDate(period, d, -1))}
                    className="p-2 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                    title="Periode Sebelumnya"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 min-w-[165px] justify-center">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    <span>{periodWindow.current.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAnchorDate((d) => shiftAnchorDate(period, d, 1))}
                    className="p-2 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                    title="Periode Berikutnya"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {anchorDate !== todayStr && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAnchorDate(todayStr)}
                    className="text-xs h-8"
                  >
                    Hari Ini
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Secondary Filters + Comparison Context */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border/60">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                aria-label="Filter Akun"
                className="px-3 py-1.5 text-xs rounded-lg border border-input bg-background text-foreground"
              >
                <option value="">Semua Akun ({dataset.accounts.length})</option>
                {dataset.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>

              {canInspectMembers && (
                <select
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  aria-label="Filter Anggota"
                  className="px-3 py-1.5 text-xs rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="">Semua Anggota Keluarga</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.profiles?.full_name || 'Anggota'} ({m.role})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground">
              Dibandingkan dengan: <strong className="text-foreground">{periodWindow.previous.label}</strong>
            </p>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <span className="text-sm">Menghitung analitik keuangan...</span>
        </div>
      ) : (
        <>
          {/* 4 Executive KPI Cards */}
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <Card className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
                <CardTitle className="text-[11px] sm:text-xs font-medium text-muted-foreground truncate">
                  Total Pemasukan
                </CardTitle>
                <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500 shrink-0" />
              </CardHeader>
              <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0 space-y-1">
                <div className="text-base sm:text-2xl font-bold font-mono tracking-tight truncate tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCurrencyIDR(comparison.current.totalIncome)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                  <DeltaPill pct={comparison.incomeDeltaPct} delta={comparison.incomeDelta} />
                  <span className="text-muted-foreground truncate">
                    {comparison.current.incomeCount} tx
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
                <CardTitle className="text-[11px] sm:text-xs font-medium text-muted-foreground truncate">
                  Total Pengeluaran
                </CardTitle>
                <ArrowDownRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-rose-500 shrink-0" />
              </CardHeader>
              <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0 space-y-1">
                <div className="text-base sm:text-2xl font-bold font-mono tracking-tight truncate tabular-nums text-rose-600 dark:text-rose-400">
                  {formatCurrencyIDR(comparison.current.totalExpense)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                  <DeltaPill
                    pct={comparison.expenseDeltaPct}
                    delta={comparison.expenseDelta}
                    invertGood
                  />
                  <span className="text-muted-foreground truncate">
                    ~{formatCompactIDR(comparison.current.averageDailyExpense)}/hr
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
                <CardTitle className="text-[11px] sm:text-xs font-medium text-muted-foreground truncate">
                  Arus Kas Bersih
                </CardTitle>
                <ArrowLeftRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
              </CardHeader>
              <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0 space-y-1">
                <div
                  className={`text-base sm:text-2xl font-bold font-mono tracking-tight truncate tabular-nums ${
                    comparison.current.netCashFlow >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {comparison.current.netCashFlow >= 0 ? '+' : ''}
                  {formatCurrencyIDR(comparison.current.netCashFlow)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                  <DeltaPill
                    pct={comparison.netCashFlowDeltaPct}
                    delta={comparison.netCashFlowDelta}
                  />
                  {comparison.current.transferCount > 0 && (
                    <span
                      className="text-muted-foreground truncate"
                      title="Transfer antar akun tidak dihitung sebagai pemasukan/pengeluaran"
                    >
                      {comparison.current.transferCount} transfer
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
                <CardTitle className="text-[11px] sm:text-xs font-medium text-muted-foreground truncate">
                  Rasio Tabungan
                </CardTitle>
                <PiggyBank className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
              </CardHeader>
              <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0 space-y-1.5">
                <div className="text-base sm:text-2xl font-bold font-mono tracking-tight truncate tabular-nums">
                  {comparison.current.savingsRatePct !== null
                    ? `${comparison.current.savingsRatePct}%`
                    : '—'}
                </div>
                <Badge variant={savingsHealth.variant} className="text-[10px]">
                  {savingsHealth.label}
                </Badge>
              </CardContent>
            </Card>
          </div>

          {/* Primary Charts Grid: Cashflow Trend + Category Composition */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Cashflow Trend Chart */}
            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="text-base">Tren Arus Kas</CardTitle>
                  <CardDescription>
                    Pemasukan vs Pengeluaran ({periodWindow.current.label}) — transfer dikecualikan
                  </CardDescription>
                </div>
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setChartStyle('bar')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      chartStyle === 'bar'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Batang
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartStyle('area')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      chartStyle === 'area'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Area
                  </button>
                </div>
              </CardHeader>
              <CardContent className="pt-2">
                {comparison.current.incomeCount === 0 &&
                comparison.current.expenseCount === 0 &&
                (period !== 'daily' ||
                  (comparison.previous.incomeCount === 0 &&
                    comparison.previous.expenseCount === 0)) ? (
                  <div className="h-[290px] flex flex-col items-center justify-center text-center text-muted-foreground space-y-2">
                    <BarChart3 className="h-9 w-9 opacity-30" />
                    <p className="text-sm font-medium">Belum ada pemasukan/pengeluaran pada periode ini</p>
                    <p className="text-xs max-w-xs">
                      Catat transaksi atau pilih rentang periode lain untuk melihat grafik arus kas.
                    </p>
                  </div>
                ) : (
                  <div className="h-[290px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {chartStyle === 'bar' ? (
                        <BarChart
                          data={cashflowSeries}
                          margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.12} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: 'currentColor' }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactIDR}
                            tick={{ fontSize: 11, fill: 'currentColor' }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip content={<CashflowTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '12px' }} />
                          <Bar
                            dataKey="income"
                            name="Pemasukan"
                            fill="#10B981"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={28}
                          />
                          <Bar
                            dataKey="expense"
                            name="Pengeluaran"
                            fill="#F43F5E"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={28}
                          />
                        </BarChart>
                      ) : (
                        <AreaChart
                          data={cashflowSeries}
                          margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#F43F5E" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.12} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: 'currentColor' }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactIDR}
                            tick={{ fontSize: 11, fill: 'currentColor' }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip content={<CashflowTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '12px' }} />
                          <Area
                            type="monotone"
                            dataKey="income"
                            name="Pemasukan"
                            stroke="#10B981"
                            strokeWidth={2}
                            fill="url(#incomeGrad)"
                          />
                          <Area
                            type="monotone"
                            dataKey="expense"
                            name="Pengeluaran"
                            stroke="#F43F5E"
                            strokeWidth={2}
                            fill="url(#expenseGrad)"
                          />
                        </AreaChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Category Breakdown Donut + Ranked List */}
            <Card className="lg:col-span-5 flex flex-col">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-1.5">
                    <PieChartIcon className="h-4 w-4 text-primary" />
                    Komposisi Kategori
                  </CardTitle>
                  <CardDescription>Distribusi per kategori pada periode terpilih</CardDescription>
                </div>
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCategoryTab('expense')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      categoryTab === 'expense'
                        ? 'bg-rose-500 text-white'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Keluar
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryTab('income')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      categoryTab === 'income'
                        ? 'bg-emerald-500 text-white'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Masuk
                  </button>
                </div>
              </CardHeader>
              <CardContent className="flex-1 flex flex-col justify-between gap-3">
                {activeCategories.length === 0 ? (
                  <div className="h-[260px] flex flex-col items-center justify-center text-center text-muted-foreground space-y-1.5">
                    <PieChartIcon className="h-9 w-9 opacity-30" />
                    <p className="text-sm font-medium">
                      Belum ada {categoryTab === 'expense' ? 'pengeluaran' : 'pemasukan'}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="h-[175px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={activeCategories}
                            dataKey="total"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={76}
                            paddingAngle={2}
                          >
                            {activeCategories.map((entry) => (
                              <Cell key={entry.categoryId} fill={entry.color} stroke="none" />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: any) => formatCurrencyIDR(Number(val || 0))}
                            contentStyle={{
                              backgroundColor: 'hsl(var(--card))',
                              borderColor: 'hsl(var(--border))',
                              borderRadius: '0.75rem',
                              fontSize: '12px',
                            }}
                          />
                        </RechartsPieChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="space-y-2 max-h-[170px] overflow-y-auto pr-1">
                      {activeCategories.map((cat) => (
                        <div key={cat.categoryId} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: cat.color }}
                              />
                              <span className="font-medium truncate">{cat.name}</span>
                              <span className="text-[10px] text-muted-foreground">({cat.count})</span>
                            </span>
                            <span className="font-mono font-semibold shrink-0">
                              {formatCurrencyIDR(cat.total)}{' '}
                              <span className="text-[10px] text-muted-foreground font-sans">
                                {cat.sharePct}%
                              </span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, cat.sharePct)}%`,
                                backgroundColor: cat.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Secondary Grid: Period Comparison Chart + Top 5 Expenses */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Period-over-Period Comparison */}
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Perbandingan Periode</CardTitle>
                <CardDescription>
                  {periodWindow.current.label} dibanding {periodWindow.previous.label}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="h-[220px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={comparisonChartData}
                      margin={{ top: 10, right: 12, left: -14, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.12} />
                      <XAxis
                        dataKey="metric"
                        interval={0}
                        tick={{ fontSize: 10, fill: 'currentColor' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tickFormatter={formatCompactIDR}
                        tick={{ fontSize: 10, fill: 'currentColor' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip content={<CashflowTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        dataKey="Periode Lalu"
                        fill="#64748B"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                      />
                      <Bar
                        dataKey="Periode Ini"
                        fill="#10B981"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-xs">
                  <div className="min-w-0 p-2 sm:p-2.5 rounded-lg bg-muted/35">
                    <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
                      Selisih Masuk
                    </p>
                    <p
                      className={`font-mono font-bold mt-0.5 text-xs sm:text-sm truncate tabular-nums ${
                        comparison.incomeDelta >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {comparison.incomeDelta >= 0 ? '+' : ''}
                      {formatCompactIDR(comparison.incomeDelta)}
                    </p>
                  </div>
                  <div className="min-w-0 p-2 sm:p-2.5 rounded-lg bg-muted/35">
                    <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
                      Selisih Keluar
                    </p>
                    <p
                      className={`font-mono font-bold mt-0.5 text-xs sm:text-sm truncate tabular-nums ${
                        comparison.expenseDelta <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {comparison.expenseDelta >= 0 ? '+' : ''}
                      {formatCompactIDR(comparison.expenseDelta)}
                    </p>
                  </div>
                  <div className="min-w-0 p-2 sm:p-2.5 rounded-lg bg-muted/35">
                    <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate">
                      Selisih Bersih
                    </p>
                    <p
                      className={`font-mono font-bold mt-0.5 text-xs sm:text-sm truncate tabular-nums ${
                        comparison.netCashFlowDelta >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {comparison.netCashFlowDelta >= 0 ? '+' : ''}
                      {formatCompactIDR(comparison.netCashFlowDelta)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Top 5 Largest Expenses */}
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-rose-500 shrink-0" />
                  <span>5 Pengeluaran Terbesar</span>
                </CardTitle>
                <CardDescription>
                  Transaksi pengeluaran dengan nominal tertinggi pada {periodWindow.current.label}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {topExpenses.length === 0 ? (
                  <div className="h-[250px] flex items-center justify-center text-sm text-muted-foreground">
                    Belum ada pengeluaran pada periode ini.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {topExpenses.map((tx, idx) => (
                      <div key={tx.id} className="py-3 flex items-center justify-between gap-2.5 min-w-0">
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          <span className="h-6 w-6 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs sm:text-sm font-semibold truncate">{tx.description}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {formatDateID(tx.transaction_date)} •{' '}
                              {tx.category?.name || 'Tanpa Kategori'} • {tx.account?.name || 'Akun'}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-xs sm:text-sm text-rose-600 dark:text-rose-400 shrink-0 whitespace-nowrap tabular-nums">
                          -{formatCurrencyIDR(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Net Worth & Account Portfolio Distribution */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Landmark className="h-4 w-4 text-primary" />
                Posisi Kekayaan &amp; Distribusi Saldo Akun
              </CardTitle>
              <CardDescription>
                Snapshot saldo likuid terkini, piutang aktif, hutang aktif, dan alokasi per instrumen akun
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                <div className="min-w-0 p-2.5 sm:p-3.5 rounded-xl border border-border bg-muted/25">
                  <p className="text-[11px] sm:text-xs text-muted-foreground flex items-center gap-1.5 truncate">
                    <Wallet className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Total Saldo Likuid</span>
                  </p>
                  <p className="text-sm sm:text-lg font-bold font-mono mt-1 truncate tabular-nums">
                    {formatCurrencyIDR(totalLiquidBalance)}
                  </p>
                </div>
                <div className="min-w-0 p-2.5 sm:p-3.5 rounded-xl border border-border bg-muted/25">
                  <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Piutang Aktif</p>
                  <p className="text-sm sm:text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1 truncate tabular-nums">
                    +{formatCurrencyIDR(debtsSummary.totalOpenReceivable)}
                  </p>
                </div>
                <div className="min-w-0 p-2.5 sm:p-3.5 rounded-xl border border-border bg-muted/25">
                  <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Hutang Aktif</p>
                  <p className="text-sm sm:text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-1 truncate tabular-nums">
                    -{formatCurrencyIDR(debtsSummary.totalOpenPayable)}
                  </p>
                </div>
                <div className="min-w-0 p-2.5 sm:p-3.5 rounded-xl border border-primary/35 bg-primary/5">
                  <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Estimasi Kekayaan Bersih</p>
                  <p className="text-sm sm:text-lg font-bold font-mono text-foreground mt-1 truncate tabular-nums">
                    {formatCurrencyIDR(debtsSummary.estimatedNetWorth)}
                  </p>
                </div>
              </div>

              {accountDistribution.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-border/60">
                  {accountDistribution.map((slice) => (
                    <div key={slice.type} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: slice.color }}
                          />
                          {slice.label} ({slice.accountCount})
                        </span>
                        <span className="text-muted-foreground">{slice.sharePct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${slice.sharePct}%`, backgroundColor: slice.color }}
                        />
                      </div>
                      <p className="text-xs font-mono font-semibold">
                        {formatCurrencyIDR(slice.totalBalance)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Family Member Contribution Breakdown (Owner & Admin in Family Mode ONLY) */}
          {canInspectMembers && memberBreakdown.length > 0 && (
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" />
                  Ringkasan Arus Kas per Anggota Keluarga
                </CardTitle>
                <CardDescription>
                  Rekap pemasukan dan pengeluaran masing-masing anggota pada {periodWindow.current.label}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="sticky left-0 z-20 bg-card py-2 pr-3 text-left font-medium whitespace-nowrap border-r border-border/60 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.3)]">
                          Anggota
                        </th>
                        <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Peran</th>
                        <th className="py-2 px-3 text-right font-medium whitespace-nowrap">Transaksi</th>
                        <th className="py-2 px-3 text-right font-medium whitespace-nowrap">Pemasukan</th>
                        <th className="py-2 px-3 text-right font-medium whitespace-nowrap">Pengeluaran</th>
                        <th className="py-2 pl-3 text-right font-medium whitespace-nowrap">Arus Kas Bersih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {memberBreakdown.map((m) => (
                        <tr key={m.userId} className="hover:bg-muted/25">
                          <td className="sticky left-0 z-20 bg-card py-2.5 pr-3 font-medium whitespace-nowrap border-r border-border/60 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.3)] max-w-[140px] sm:max-w-none truncate">
                            {m.name}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {m.role}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-right text-muted-foreground whitespace-nowrap tabular-nums">
                            {m.txCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                            +{formatCurrencyIDR(m.income)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                            -{formatCurrencyIDR(m.expense)}
                          </td>
                          <td
                            className={`py-2.5 pl-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                              m.netCashFlow >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {m.netCashFlow >= 0 ? '+' : ''}
                            {formatCurrencyIDR(m.netCashFlow)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Detailed Period Ledger Preview */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">
                  Rincian Transaksi ({currentTx.length})
                </CardTitle>
                <CardDescription>
                  Daftar mutasi yang termasuk dalam periode {periodWindow.current.label}
                </CardDescription>
              </div>
              {currentTx.length > 15 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAllLedgerRows((prev) => !prev)}
                  className="text-xs"
                >
                  {showAllLedgerRows
                    ? 'Ringkas (15 Terbaru)'
                    : `Tampilkan Semua (${currentTx.length})`}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {currentTx.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">
                  Tidak ada transaksi yang cocok dengan periode dan filter ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="sticky left-0 z-20 bg-card py-2 pr-3 text-left font-medium whitespace-nowrap border-r border-border/60 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.3)]">
                          Tanggal
                        </th>
                        <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Deskripsi</th>
                        <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Kategori / Jalur</th>
                        <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Akun</th>
                        {canInspectMembers && (
                          <th className="py-2 px-3 text-left font-medium whitespace-nowrap">Pencatat</th>
                        )}
                        <th className="py-2 pl-3 text-right font-medium whitespace-nowrap">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {displayedLedgerRows.map((tx) => {
                        const isIncome = tx.type === 'income'
                        const isExpense = tx.type === 'expense'
                        return (
                          <tr key={tx.id} className="hover:bg-muted/20">
                            <td className="sticky left-0 z-20 bg-card py-2.5 pr-3 whitespace-nowrap text-muted-foreground border-r border-border/60 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.3)]">
                              {formatDateID(tx.transaction_date)}
                            </td>
                            <td className="py-2.5 px-3 font-medium max-w-[200px] truncate">
                              {tx.description}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {tx.type === 'transfer' ? (
                                <Badge variant="secondary" className="text-[10px]">
                                  Transfer
                                </Badge>
                              ) : tx.category ? (
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium text-white"
                                  style={{ backgroundColor: tx.category.color }}
                                >
                                  {tx.category.name}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                              {tx.type === 'transfer'
                                ? `${tx.account?.name || '-'} → ${tx.destination_account?.name || '-'}`
                                : tx.account?.name || '-'}
                            </td>
                            {canInspectMembers && (
                              <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                                {tx.creator?.full_name || '-'}
                              </td>
                            )}
                            <td
                              className={`py-2.5 pl-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                                isIncome
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : isExpense
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {isIncome ? '+' : isExpense ? '-' : ''}
                              {formatCurrencyIDR(tx.amount)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
