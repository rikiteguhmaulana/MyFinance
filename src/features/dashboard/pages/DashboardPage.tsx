import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import {
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  ShieldCheck,
  Calendar,
  Users,
  ArrowRight,
  Mail,
  PlusCircle,
  AlertTriangle,
  PieChart,
  Sparkles,
  CalendarClock,
  HandCoins,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react'
import { getTodayJakartaString, formatDateID } from '@/lib/formatters/date'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  ledgerService,
  type Account,
  type TransactionWithRelations,
} from '@/services/ledger.service'
import { budgetService, type BudgetWithProgress } from '@/services/budget.service'
import { goalsService, type SavingsGoalWithProgress } from '@/services/goals.service'
import { billsService, type BillWithEvaluation } from '@/services/bills.service'
import { debtsService, type DebtWithEvaluation } from '@/services/debts.service'
import { summarizeDebts } from '@/lib/debts/math'
import {
  canMutateTransaction,
  computeLedgerSummary,
  computeTotalBalance,
  resolveCreatorRole,
} from '@/lib/ledger/math'

export function DashboardPage() {
  const navigate = useNavigate()
  const todayJakarta = getTodayJakartaString()
  const monthPrefix = todayJakarta.slice(0, 7)

  const { user, profile } = useAuth()
  const { activeFamily, activeRole, members, categories, pendingInvitations } = useFamily()

  const [accounts, setAccounts] = useState<Account[]>([])
  const [monthTransactions, setMonthTransactions] = useState<TransactionWithRelations[]>([])
  const [recentTransactions, setRecentTransactions] = useState<TransactionWithRelations[]>([])
  const [monthBudgets, setMonthBudgets] = useState<BudgetWithProgress[]>([])
  const [activeGoals, setActiveGoals] = useState<SavingsGoalWithProgress[]>([])
  const [urgentBills, setUrgentBills] = useState<BillWithEvaluation[]>([])
  const [debts, setDebts] = useState<DebtWithEvaluation[]>([])
  const [ledgerReady, setLedgerReady] = useState(true)

  // Quick Transaction Floating Modal State
  const [txModalOpen, setTxModalOpen] = useState(false)
  const [txMode, setTxMode] = useState<'expense' | 'income' | 'transfer'>('expense')
  const [txAccountId, setTxAccountId] = useState('')
  const [txToAccountId, setTxToAccountId] = useState('')
  const [txCategoryId, setTxCategoryId] = useState('')
  const [txAmountText, setTxAmountText] = useState('')
  const [txAdminFeeText, setTxAdminFeeText] = useState('0')
  const [txDate, setTxDate] = useState(todayJakarta)
  const [txDescription, setTxDescription] = useState('')
  const [txNotes, setTxNotes] = useState('')
  const [txBusy, setTxBusy] = useState(false)
  const [txError, setTxError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isMember = isFamilyMode && activeRole === 'member'

  const manageableAccounts = useMemo(
    () =>
      accounts.filter((a) =>
        canMutateTransaction({
          role: activeRole,
          currentUserId: user?.id,
          createdBy: a.created_by,
          familyStatus: activeFamily?.lifecycle_status,
          creatorRole: resolveCreatorRole(members, a.created_by),
        })
      ),
    [accounts, activeRole, user?.id, activeFamily?.lifecycle_status, members]
  )

  const canCreateTx = !!activeFamily && !isFamilyArchived

  const filteredCategoriesForModal = useMemo(
    () => categories.filter((c) => c.type === (txMode === 'income' ? 'income' : 'expense') && !c.is_archived),
    [categories, txMode]
  )

  const loadDashboardData = useCallback(() => {
    if (!activeFamily) {
      setAccounts([])
      setMonthTransactions([])
      setRecentTransactions([])
      setMonthBudgets([])
      setActiveGoals([])
      setUrgentBills([])
      setDebts([])
      return
    }

    const [y, m] = monthPrefix.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    const startDate = `${monthPrefix}-01`
    const endDate = `${monthPrefix}-${String(lastDay).padStart(2, '0')}`

    Promise.all([
      ledgerService.getAccounts(activeFamily.id, false),
      ledgerService.getTransactions(activeFamily.id, { startDate, endDate }, 500),
      ledgerService.getTransactions(activeFamily.id, undefined, 5),
    ])
      .then(([acc, mTx, rTx]) => {
        setAccounts(acc)
        setMonthTransactions(mTx)
        setRecentTransactions(rTx)
        setLedgerReady(true)
      })
      .catch(() => {
        setLedgerReady(false)
      })

    budgetService
      .getMonthlySnapshot(activeFamily.id, monthPrefix)
      .then((snap) => setMonthBudgets(snap.budgets))
      .catch(() => setMonthBudgets([]))

    goalsService
      .getGoals(activeFamily.id)
      .then((all) => setActiveGoals(all.filter((g) => g.status === 'active')))
      .catch(() => setActiveGoals([]))

    billsService
      .getBills(activeFamily.id)
      .then((all) => setUrgentBills(all.filter((b) => b.evaluation.isUrgent)))
      .catch(() => setUrgentBills([]))

    debtsService
      .getDebts(activeFamily.id)
      .then((all) => setDebts(all))
      .catch(() => setDebts([]))
  }, [activeFamily, monthPrefix])

  useEffect(() => {
    loadDashboardData()
  }, [loadDashboardData])

  // Keep category selection synced when switching Expense / Income inside modal
  useEffect(() => {
    if (!txModalOpen || txMode === 'transfer') return
    const valid = filteredCategoriesForModal.some((c) => c.id === txCategoryId)
    if (!valid && filteredCategoriesForModal.length > 0) {
      setTxCategoryId(filteredCategoriesForModal[0].id)
    }
  }, [txModalOpen, txMode, filteredCategoriesForModal, txCategoryId])

  const openQuickTxModal = (initialMode: 'expense' | 'income' | 'transfer' = 'expense') => {
    setTxError(null)
    setTxMode(initialMode)
    setTxAccountId(manageableAccounts[0]?.id || '')
    setTxToAccountId(manageableAccounts[1]?.id || manageableAccounts[0]?.id || '')
    const matchingCats = categories.filter(
      (c) => c.type === (initialMode === 'income' ? 'income' : 'expense') && !c.is_archived
    )
    setTxCategoryId(matchingCats[0]?.id || '')
    setTxAmountText('')
    setTxAdminFeeText('0')
    setTxDate(todayJakarta)
    setTxDescription('')
    setTxNotes('')
    setTxModalOpen(true)
  }

  const handleQuickTxSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily || !canCreateTx) return
    setTxError(null)

    const amount = parseCurrencyInput(txAmountText)
    if (amount <= 0) {
      setTxError('Nominal transaksi harus lebih dari Rp 0.')
      return
    }

    try {
      setTxBusy(true)
      if (txMode === 'transfer') {
        if (!txAccountId || !txToAccountId || txAccountId === txToAccountId) {
          setTxError('Akun sumber dan akun tujuan transfer harus berbeda.')
          setTxBusy(false)
          return
        }
        const adminFee = parseCurrencyInput(txAdminFeeText)
        await ledgerService.createTransfer({
          familyId: activeFamily.id,
          fromAccountId: txAccountId,
          toAccountId: txToAccountId,
          amount,
          transactionDate: txDate,
          description: txDescription.trim() || 'Transfer Antar Akun',
          notes: txNotes,
          adminFee,
        })
        setFeedback({
          type: 'success',
          text:
            adminFee > 0
              ? `Transfer ${formatCurrencyIDR(amount)} + biaya admin ${formatCurrencyIDR(adminFee)} berhasil dicatat.`
              : `Transfer sebesar ${formatCurrencyIDR(amount)} berhasil dicatat.`,
        })
      } else {
        if (!txAccountId) {
          setTxError('Pilih akun terlebih dahulu.')
          setTxBusy(false)
          return
        }
        if (!txCategoryId) {
          setTxError('Pilih kategori terlebih dahulu.')
          setTxBusy(false)
          return
        }
        await ledgerService.createTransaction({
          familyId: activeFamily.id,
          accountId: txAccountId,
          categoryId: txCategoryId,
          type: txMode,
          amount,
          transactionDate: txDate,
          description: txDescription,
          notes: txNotes,
        })
        setFeedback({
          type: 'success',
          text: `${txMode === 'income' ? 'Pemasukan' : 'Pengeluaran'} sebesar ${formatCurrencyIDR(amount)} berhasil dicatat dan ringkasan Dashboard diperbarui.`,
        })
      }
      setTxModalOpen(false)
      loadDashboardData()
    } catch (err: any) {
      setTxError(err?.message || 'Gagal mencatat transaksi.')
    } finally {
      setTxBusy(false)
    }
  }

  const alertBudgets = useMemo(
    () => monthBudgets.filter((b) => b.progress.status !== 'safe'),
    [monthBudgets]
  )

  const totalLiquidBalance = useMemo(
    () => computeTotalBalance(accounts.map((a) => a.current_balance)),
    [accounts]
  )
  const debtsSummary = useMemo(
    () => summarizeDebts(debts, totalLiquidBalance),
    [debts, totalLiquidBalance]
  )
  const monthSummary = useMemo(
    () => computeLedgerSummary(monthTransactions),
    [monthTransactions]
  )

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Pengguna'

  return (
    <div className="space-y-6">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight">Halo, {displayName}</h2>
            {isFamilyMode ? (
              <>
                {activeRole && (
                  <Badge variant="outline" className="capitalize">
                    {activeRole}
                  </Badge>
                )}
                {isMember && <Badge variant="secondary">Keuangan Pribadi</Badge>}
              </>
            ) : (
              <Badge variant="secondary">Mode Pribadi</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-2 mt-1">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-primary" />
              <strong>
                {isMember
                  ? `Dompet Pribadi • ${activeFamily?.name}`
                  : activeFamily?.name || 'Menyiapkan ruang...'}
              </strong>
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4" />
              {formatDateID(todayJakarta)} (WIB)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={!canCreateTx}
            onClick={() => openQuickTxModal('expense')}
            className="gap-1.5"
          >
            <PlusCircle className="h-4 w-4" />
            Catat Transaksi
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/accounts')} className="gap-1.5">
            <Wallet className="h-4 w-4" />
            {isMember ? 'Dompet Saya' : 'Kelola Akun'}
          </Button>
        </div>
      </div>

      {/* Quick Transaction Feedback Banner */}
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

      {/* Quick Transaction Floating Modal */}
      <Modal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        disableClose={txBusy}
        ariaLabel="Catat Transaksi Cepat"
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Catat Transaksi Baru</CardTitle>
              <CardDescription>
                Saldo akun, anggaran, dan ringkasan Dashboard otomatis diperbarui secara atomik.
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={txBusy}
              onClick={() => setTxModalOpen(false)}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent className="space-y-4">
            {manageableAccounts.length === 0 ? (
              <div className="space-y-3 py-2 text-center">
                <p className="text-sm text-muted-foreground">
                  {isMember
                    ? 'Anda belum memiliki dompet pribadi. Buat minimal 1 dompet pribadi terlebih dahulu sebelum mencatat transaksi.'
                    : 'Belum ada akun aktif yang dapat Anda gunakan untuk mencatat transaksi. Buat minimal 1 akun terlebih dahulu.'}
                </p>
                <div className="flex justify-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setTxModalOpen(false)}>
                    Tutup
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setTxModalOpen(false)
                      navigate('/accounts')
                    }}
                  >
                    {isMember ? 'Tambah Dompet Pribadi' : 'Tambah Akun Pertama'}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {txError && (
                  <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{txError}</span>
                  </div>
                )}

                <form onSubmit={handleQuickTxSubmit} className="grid gap-4 sm:grid-cols-2">
                  {/* Type Switcher */}
                  <div className="sm:col-span-2 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setTxMode('expense')}
                      className={`py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors ${
                        txMode === 'expense'
                          ? 'bg-rose-500/15 border-rose-500 text-rose-600 dark:text-rose-400'
                          : 'bg-background border-input text-muted-foreground'
                      }`}
                    >
                      Pengeluaran
                    </button>
                    <button
                      type="button"
                      onClick={() => setTxMode('income')}
                      className={`py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors ${
                        txMode === 'income'
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                          : 'bg-background border-input text-muted-foreground'
                      }`}
                    >
                      Pemasukan
                    </button>
                    <button
                      type="button"
                      disabled={manageableAccounts.length < 2}
                      onClick={() => setTxMode('transfer')}
                      title={manageableAccounts.length < 2 ? 'Minimal butuh 2 akun aktif untuk transfer' : undefined}
                      className={`py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors disabled:opacity-40 ${
                        txMode === 'transfer'
                          ? 'bg-blue-500/15 border-blue-500 text-blue-600 dark:text-blue-400'
                          : 'bg-background border-input text-muted-foreground'
                      }`}
                    >
                      Transfer
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">
                      {txMode === 'transfer' ? 'Nominal Transfer (IDR) *' : 'Nominal (IDR) *'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={txAmountText}
                      onChange={(e) => {
                        const num = parseCurrencyInput(e.target.value)
                        setTxAmountText(num ? num.toLocaleString('id-ID') : '')
                      }}
                      placeholder="Contoh: 50.000"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {formatCurrencyIDR(parseCurrencyInput(txAmountText))}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Tanggal *</label>
                    <input
                      type="date"
                      required
                      value={txDate}
                      onChange={(e) => setTxDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  {txMode === 'transfer' ? (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Dari Akun (Sumber) *</label>
                        <select
                          required
                          value={txAccountId}
                          onChange={(e) => setTxAccountId(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                        >
                          {manageableAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({formatCurrencyIDR(a.current_balance)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Ke Akun (Tujuan) *</label>
                        <select
                          required
                          value={txToAccountId}
                          onChange={(e) => setTxToAccountId(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                        >
                          {manageableAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({formatCurrencyIDR(a.current_balance)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="text-xs font-semibold">Biaya Admin Bank (Opsional, IDR)</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={txAdminFeeText}
                          onChange={(e) => {
                            const num = parseCurrencyInput(e.target.value)
                            setTxAdminFeeText(num ? num.toLocaleString('id-ID') : '0')
                          }}
                          placeholder="0"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Akun *</label>
                        <select
                          required
                          value={txAccountId}
                          onChange={(e) => setTxAccountId(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                        >
                          {manageableAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({formatCurrencyIDR(a.current_balance)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Kategori *</label>
                        <select
                          required
                          value={txCategoryId}
                          onChange={(e) => setTxCategoryId(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                        >
                          {filteredCategoriesForModal.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-semibold">
                      {txMode === 'transfer' ? 'Deskripsi (Opsional)' : 'Deskripsi *'}
                    </label>
                    <input
                      type="text"
                      required={txMode !== 'transfer'}
                      maxLength={150}
                      value={txDescription}
                      onChange={(e) => setTxDescription(e.target.value)}
                      placeholder={
                        txMode === 'transfer'
                          ? 'Transfer Antar Akun'
                          : 'Contoh: Belanja bulanan / Sarapan / Gaji'
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-semibold">Catatan Tambahan (Opsional)</label>
                    <input
                      type="text"
                      maxLength={500}
                      value={txNotes}
                      onChange={(e) => setTxNotes(e.target.value)}
                      placeholder="Catatan struk atau keterangan tambahan..."
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={txBusy}
                      onClick={() => setTxModalOpen(false)}
                    >
                      Batal
                    </Button>
                    <Button type="submit" variant="primary" disabled={txBusy}>
                      {txBusy
                        ? 'Menyimpan...'
                        : txMode === 'transfer'
                        ? 'Eksekusi Transfer'
                        : 'Simpan Transaksi'}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </CardContent>
        </Card>
      </Modal>

      {/* Pending Invitations Banner */}
      {pendingInvitations.length > 0 && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/15 text-primary shrink-0">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold">
                Anda memiliki {pendingInvitations.length} undangan keluarga menunggu persetujuan
              </p>
              <p className="text-xs text-muted-foreground">
                Buka Pengaturan Keluarga untuk melihat dan menerima undangan masuk.
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => navigate('/settings/family')} className="gap-1.5 shrink-0">
            Lihat Undangan <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Urgent Bills Reminder Banner (<= H-7 or Overdue) */}
      {urgentBills.length > 0 && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-rose-500/20 text-rose-700 dark:text-rose-300 shrink-0">
              <CalendarClock className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Pengingat Tagihan: {urgentBills.length} tagihan segera jatuh tempo (≤ H-7) atau terlambat
              </p>
              <div className="flex flex-wrap gap-1.5">
                {urgentBills.slice(0, 4).map((b) => (
                  <Badge
                    key={b.id}
                    variant={b.evaluation.daysUntilDue <= 1 ? 'destructive' : 'warning'}
                    className="text-[11px]"
                  >
                    {b.name} ({formatCurrencyIDR(b.evaluation.remainingAmount)})
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={() => navigate('/bills')} className="gap-1.5 shrink-0">
            <CalendarClock className="h-3.5 w-3.5" />
            Bayar Tagihan
          </Button>
        </div>
      )}

      {/* Budget Alerts Banner */}
      {alertBudgets.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Peringatan Anggaran: {alertBudgets.length} kategori mendekati atau melebihi batas bulan ini
              </p>
              <div className="flex flex-wrap gap-1.5">
                {alertBudgets.slice(0, 4).map((b) => (
                  <Badge
                    key={b.id}
                    variant={b.progress.status === 'exceeded' ? 'destructive' : 'warning'}
                    className="text-[11px]"
                  >
                    {b.category?.name}: {b.progress.usagePct}%
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={() => navigate('/budgets')} className="gap-1.5 shrink-0">
            <PieChart className="h-3.5 w-3.5" />
            Cek Anggaran
          </Button>
        </div>
      )}

      {/* Migration Notice if Phase 2 tables not applied yet */}
      {!ledgerReady && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300">
          <strong>Migrasi Phase 2 belum diterapkan di Supabase:</strong> Jalankan file migrasi <code>08</code> dan <code>09</code> di SQL Editor Supabase untuk mengaktifkan tabel <code>accounts</code> dan <code>transactions</code>.
        </div>
      )}

      {/* Live Summary KPI Cards (2x2 on mobile, 4 cols on desktop) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium leading-tight truncate">
              {isMember ? 'Saldo Dompet Saya' : 'Total Saldo Likuid'}
            </CardTitle>
            <Wallet className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-muted-foreground shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums">
              {formatCurrencyIDR(totalLiquidBalance)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 sm:mt-1 truncate">
              {isMember
                ? `Dari ${accounts.length} dompet pribadi`
                : `Dari ${accounts.length} akun aktif`}
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium leading-tight truncate">
              Pemasukan Bulan Ini
            </CardTitle>
            <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrencyIDR(monthSummary.totalIncome)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 sm:mt-1 truncate">
              {monthSummary.incomeCount} transaksi masuk
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium leading-tight truncate">
              Pengeluaran Bulan Ini
            </CardTitle>
            <ArrowDownRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-rose-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-rose-600 dark:text-rose-400">
              {formatCurrencyIDR(monthSummary.totalExpense)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 sm:mt-1 truncate">
              {monthSummary.expenseCount} transaksi keluar
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium leading-tight truncate">
              Arus Kas Bersih
            </CardTitle>
            <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div
              className={`text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums ${
                monthSummary.netCashFlow >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {monthSummary.netCashFlow >= 0 ? '+' : ''}
              {formatCurrencyIDR(monthSummary.netCashFlow)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 sm:mt-1 truncate">
              {isFamilyMode && !isMember
                ? `${members.length} anggota • ${categories.length} kategori`
                : monthSummary.netCashFlow >= 0
                ? 'Surplus bulan ini'
                : 'Defisit bulan ini'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Live Accounts & Recent Transactions Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Accounts Overview */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {isMember ? 'Dompet Pribadi Saya' : 'Ringkasan Akun'}
              </CardTitle>
              <CardDescription>
                {isMember
                  ? 'Saldo terkini dompet & rekening pribadi Anda'
                  : 'Saldo terkini setiap rekening & dompet aktif'}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/accounts')}>
              Semua
            </Button>
          </CardHeader>
          <CardContent>
            {accounts.length === 0 ? (
              <div className="text-center py-6 space-y-2">
                <p className="text-sm text-muted-foreground">
                  {isMember
                    ? 'Anda belum menambahkan dompet pribadi.'
                    : 'Belum ada akun keuangan tercatat.'}
                </p>
                <Button size="sm" variant="primary" onClick={() => navigate('/accounts')}>
                  {isMember ? 'Tambah Dompet Pribadi' : 'Tambah Akun Pertama'}
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {accounts.slice(0, 5).map((acc) => (
                  <div key={acc.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: acc.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{acc.name}</p>
                        <p className="text-[11px] text-muted-foreground capitalize">
                          {acc.institution ? `${acc.institution} • ${acc.type}` : acc.type}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-bold font-mono shrink-0">
                      {formatCurrencyIDR(acc.current_balance)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Transactions */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {isMember ? 'Transaksi Terakhir Saya' : 'Transaksi Terakhir'}
              </CardTitle>
              <CardDescription>
                {isMember
                  ? '5 mutasi terbaru dari dompet pribadi Anda'
                  : isFamilyMode
                  ? '5 mutasi terbaru pada ruang keluarga'
                  : '5 mutasi terbaru keuangan pribadi Anda'}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/transactions')}>
              Semua
            </Button>
          </CardHeader>
          <CardContent>
            {recentTransactions.length === 0 ? (
              <div className="text-center py-6 space-y-2">
                <p className="text-sm text-muted-foreground">Belum ada transaksi tercatat.</p>
                <Button size="sm" variant="outline" disabled={!canCreateTx} onClick={() => openQuickTxModal('expense')}>
                  Catat Transaksi
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {recentTransactions.map((tx) => {
                  const isIncome = tx.type === 'income'
                  const isExpense = tx.type === 'expense'
                  return (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-7 w-7 rounded-md flex items-center justify-center shrink-0 ${
                            isIncome
                              ? 'bg-emerald-500/15 text-emerald-600'
                              : isExpense
                              ? 'bg-rose-500/15 text-rose-600'
                              : 'bg-blue-500/15 text-blue-600'
                          }`}
                        >
                          {isIncome ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : isExpense ? (
                            <ArrowDownRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{tx.description}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {formatDateID(tx.transaction_date)} •{' '}
                            {tx.type === 'transfer'
                              ? `${tx.account?.name || ''} → ${tx.destination_account?.name || ''}`
                              : tx.category?.name || tx.account?.name}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono shrink-0 ${
                          isIncome
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isExpense
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {isIncome ? '+' : isExpense ? '-' : ''}
                        {formatCurrencyIDR(tx.amount)}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Debts & Estimated Net Worth Preview */}
      {debts.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <HandCoins className="h-4 w-4 text-primary" />
                Hutang, Piutang &amp; Estimasi Kekayaan Bersih
              </CardTitle>
              <CardDescription>
                Saldo Likuid + Piutang Aktif − Hutang Aktif (terpisah dari arus kas operasional)
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/debts')}>
              Kelola Hutang
            </Button>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="p-3 rounded-lg border border-border bg-muted/25">
              <p className="text-xs text-muted-foreground">Hutang Aktif ({debtsSummary.openPayableCount})</p>
              <p className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5">
                {formatCurrencyIDR(debtsSummary.totalOpenPayable)}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-border bg-muted/25">
              <p className="text-xs text-muted-foreground">Piutang Aktif ({debtsSummary.openReceivableCount})</p>
              <p className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatCurrencyIDR(debtsSummary.totalOpenReceivable)}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-primary/30 bg-primary/5">
              <p className="text-xs text-muted-foreground">Estimasi Kekayaan Bersih</p>
              <p className="text-lg font-bold font-mono mt-0.5">
                {formatCurrencyIDR(debtsSummary.estimatedNetWorth)}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Active Savings Goals Preview */}
      {activeGoals.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Progres Target Tabungan &amp; Wishlist
              </CardTitle>
              <CardDescription>Alokasi perencanaan (bukan transaksi pengeluaran)</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/wishlist')}>
              Kelola Target
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeGoals.slice(0, 3).map((g) => (
              <div key={g.id} className="p-3 rounded-lg border border-border bg-muted/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold truncate">{g.name}</p>
                  <span className="text-xs font-semibold text-primary">{g.progress.progressPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${g.progress.barWidthPct}%`, backgroundColor: g.color }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {formatCurrencyIDR(g.allocated_amount)} / {formatCurrencyIDR(g.target_amount)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
