import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  ledgerService,
  type Account,
  type TransactionWithRelations,
} from '@/services/ledger.service'
import { canMutateTransaction, computeLedgerSummary, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { formatDateID, getTodayJakartaString } from '@/lib/formatters/date'
import type { TransactionType } from '@/types/database.types'
import {
  ArrowLeftRight,
  PlusCircle,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  Pencil,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
  Wallet,
  Lock,
} from 'lucide-react'

function getMonthDateRange(monthStr: string): { startDate?: string; endDate?: string } {
  if (!monthStr || monthStr === 'all') return {}
  const [y, m] = monthStr.split('-').map(Number)
  if (!y || !m) return {}
  const lastDay = new Date(y, m, 0).getDate()
  const mm = String(m).padStart(2, '0')
  return {
    startDate: `${y}-${mm}-01`,
    endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function TransactionsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { activeFamily, activeRole, members, categories } = useFamily()

  const todayStr = getTodayJakartaString()
  const currentMonth = todayStr.slice(0, 7)

  const [accounts, setAccounts] = useState<Account[]>([])
  const [transactions, setTransactions] = useState<TransactionWithRelations[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Filters
  const [filterType, setFilterType] = useState<TransactionType | 'all'>('all')
  const [filterAccountId, setFilterAccountId] = useState('')
  const [filterMonth, setFilterMonth] = useState(currentMonth)
  const [searchQuery, setSearchQuery] = useState('')

  // Active Form Panel: 'none' | 'tx' | 'transfer' | 'edit'
  const [activeModal, setActiveModal] = useState<'none' | 'tx' | 'transfer' | 'edit'>('none')

  // Income / Expense Form State
  const [txType, setTxType] = useState<'income' | 'expense'>('expense')
  const [txAccountId, setTxAccountId] = useState('')
  const [txCategoryId, setTxCategoryId] = useState('')
  const [txAmountText, setTxAmountText] = useState('')
  const [txDate, setTxDate] = useState(todayStr)
  const [txDescription, setTxDescription] = useState('')
  const [txNotes, setTxNotes] = useState('')

  // Transfer Form State
  const [fromAccountId, setFromAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [transferAmountText, setTransferAmountText] = useState('')
  const [transferAdminFeeText, setTransferAdminFeeText] = useState('0')
  const [transferDate, setTransferDate] = useState(todayStr)
  const [transferDescription, setTransferDescription] = useState('Transfer Antar Akun')
  const [transferNotes, setTransferNotes] = useState('')

  // Edit & Delete Form State
  const [editingTx, setEditingTx] = useState<TransactionWithRelations | null>(null)
  const [deletingTx, setDeletingTx] = useState<TransactionWithRelations | null>(null)
  const [editError, setEditError] = useState<string | null>(null)

  const closeActiveModal = useCallback(() => {
    if (busy) return
    setActiveModal('none')
    setEditingTx(null)
    setEditError(null)
  }, [busy])

  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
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
  const canCreate = !!activeFamily && !isFamilyArchived && manageableAccounts.length > 0

  const filteredCategoriesForTx = useMemo(
    () => categories.filter((c) => c.type === txType && !c.is_archived),
    [categories, txType]
  )

  const loadData = useCallback(async () => {
    if (!activeFamily) {
      setAccounts([])
      setTransactions([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const { startDate, endDate } = getMonthDateRange(filterMonth)
      const [accData, txData] = await Promise.all([
        ledgerService.getAccounts(activeFamily.id, false),
        ledgerService.getTransactions(activeFamily.id, {
          type: filterType,
          accountId: filterAccountId || undefined,
          startDate,
          endDate,
          search: searchQuery || undefined,
        }),
      ])
      setAccounts(accData)
      setTransactions(txData)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memuat transaksi. Pastikan Migrasi 08 & 09 sudah dijalankan di Supabase.',
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily, filterMonth, filterType, filterAccountId, searchQuery])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Keep category selection synced when switching income/expense
  useEffect(() => {
    if (activeModal === 'tx') {
      const valid = filteredCategoriesForTx.some((c) => c.id === txCategoryId)
      if (!valid && filteredCategoriesForTx.length > 0) {
        setTxCategoryId(filteredCategoriesForTx[0].id)
      }
    }
  }, [activeModal, filteredCategoriesForTx, txCategoryId])

  const summary = useMemo(() => computeLedgerSummary(transactions), [transactions])

  const openNewTxForm = (defaultType: 'income' | 'expense' = 'expense') => {
    setEditingTx(null)
    setTxType(defaultType)
    setTxAccountId(manageableAccounts[0]?.id || '')
    const matchingCats = categories.filter((c) => c.type === defaultType && !c.is_archived)
    setTxCategoryId(matchingCats[0]?.id || '')
    setTxAmountText('')
    setTxDate(todayStr)
    setTxDescription('')
    setTxNotes('')
    setActiveModal('tx')
  }

  const openTransferForm = () => {
    setEditingTx(null)
    setFromAccountId(manageableAccounts[0]?.id || '')
    setToAccountId(manageableAccounts[1]?.id || manageableAccounts[0]?.id || '')
    setTransferAmountText('')
    setTransferAdminFeeText('0')
    setTransferDate(todayStr)
    setTransferDescription('Transfer Antar Akun')
    setTransferNotes('')
    setActiveModal('transfer')
  }

  const openEditForm = (tx: TransactionWithRelations) => {
    setEditError(null)
    setEditingTx(tx)
    if (tx.type !== 'transfer') {
      setTxType(tx.type)
      setTxCategoryId(tx.category_id || '')
    }
    setTxAccountId(tx.account_id)
    setTxAmountText(Number(tx.amount).toLocaleString('id-ID'))
    setTxDate(tx.transaction_date)
    setTxDescription(tx.description)
    setTxNotes(tx.notes || '')
    setActiveModal('edit')
  }

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    const amount = parseCurrencyInput(txAmountText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal transaksi harus lebih dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      await ledgerService.createTransaction({
        familyId: activeFamily.id,
        accountId: txAccountId,
        categoryId: txCategoryId,
        type: txType,
        amount,
        transactionDate: txDate,
        description: txDescription,
        notes: txNotes,
      })
      setActiveModal('none')
      await loadData()
      setFeedback({
        type: 'success',
        text: `${txType === 'income' ? 'Pemasukan' : 'Pengeluaran'} sebesar ${formatCurrencyIDR(amount)} berhasil dicatat.`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal mencatat transaksi.' })
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    if (fromAccountId === toAccountId) {
      setFeedback({ type: 'error', text: 'Akun sumber dan akun tujuan tidak boleh sama.' })
      return
    }
    const amount = parseCurrencyInput(transferAmountText)
    const adminFee = parseCurrencyInput(transferAdminFeeText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal transfer harus lebih dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      await ledgerService.createTransfer({
        familyId: activeFamily.id,
        fromAccountId,
        toAccountId,
        amount,
        transactionDate: transferDate,
        description: transferDescription,
        notes: transferNotes,
        adminFee,
      })
      setActiveModal('none')
      await loadData()
      setFeedback({
        type: 'success',
        text:
          adminFee > 0
            ? `Transfer ${formatCurrencyIDR(amount)} + biaya admin ${formatCurrencyIDR(adminFee)} berhasil dicatat secara atomik.`
            : `Transfer sebesar ${formatCurrencyIDR(amount)} berhasil dicatat secara atomik.`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal memproses transfer.' })
    } finally {
      setBusy(false)
    }
  }

  const handleUpdateTransaction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTx) return
    const amount = parseCurrencyInput(txAmountText)
    if (amount <= 0) {
      setEditError('Nominal transaksi harus lebih dari Rp 0.')
      return
    }
    setBusy(true)
    setEditError(null)
    setFeedback(null)
    try {
      await ledgerService.updateTransaction({
        transactionId: editingTx.id,
        accountId: txAccountId,
        categoryId: editingTx.type === 'transfer' ? null : txCategoryId,
        amount,
        transactionDate: txDate,
        description: txDescription,
        notes: txNotes,
      })
      setActiveModal('none')
      setEditingTx(null)
      await loadData()
      setFeedback({ type: 'success', text: 'Transaksi dan saldo akun berhasil diperbarui secara atomik.' })
    } catch (err: any) {
      setEditError(err?.message || 'Gagal memperbarui transaksi.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTransaction = (tx: TransactionWithRelations) => {
    setDeletingTx(tx)
  }

  const executeDeleteTransaction = async () => {
    if (!deletingTx) return
    setBusy(true)
    setFeedback(null)
    try {
      await ledgerService.deleteTransaction(deletingTx.id)
      setDeletingTx(null)
      await loadData()
      setFeedback({ type: 'success', text: 'Transaksi berhasil dihapus dan saldo akun telah disesuaikan.' })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menghapus transaksi.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Transaksi &amp; Mutasi</h2>
          <p className="text-sm text-muted-foreground">
            Pencatatan pemasukan, pengeluaran, dan transfer atomik antar akun milik <strong>{activeFamily?.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!canCreate || manageableAccounts.length < 2}
            onClick={openTransferForm}
            className="gap-2"
            title={manageableAccounts.length < 2 ? 'Minimal butuh 2 akun aktif untuk transfer' : undefined}
          >
            <ArrowLeftRight className="h-4 w-4" />
            Transfer Antar Akun
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!canCreate}
            onClick={() => openNewTxForm('expense')}
            className="gap-2"
          >
            <PlusCircle className="h-4 w-4" />
            Catat Transaksi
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

      {/* No Accounts Notice */}
      {!loading && accounts.length === 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Wallet className="h-5 w-5 text-amber-600 shrink-0" />
              <p className="text-sm">
                Belum ada akun aktif di keluarga ini. Buat minimal 1 akun (Bank / E-Wallet / Tunai) terlebih dahulu sebelum mencatat transaksi.
              </p>
            </div>
            <Button size="sm" variant="primary" onClick={() => navigate('/accounts')} className="shrink-0">
              Ke Halaman Akun
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Summary KPI Cards (Transfers Strictly Excluded from Flow) */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Pemasukan</CardTitle>
            <ArrowUpRight className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              +{formatCurrencyIDR(summary.totalIncome)}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">{summary.incomeCount} transaksi</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Pengeluaran</CardTitle>
            <ArrowDownRight className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-rose-600 dark:text-rose-400">
              -{formatCurrencyIDR(summary.totalExpense)}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">{summary.expenseCount} transaksi</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">Arus Kas Bersih</CardTitle>
            <ArrowLeftRight className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div
              className={`text-xl font-bold ${
                summary.netCashFlow >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.netCashFlow >= 0 ? '+' : ''}
              {formatCurrencyIDR(summary.netCashFlow)}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {summary.transferCount > 0
                ? `${summary.transferCount} transfer (${formatCurrencyIDR(summary.totalTransferVolume)}) tidak dihitung arus kas`
                : 'Transfer tidak dihitung sebagai arus kas'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Form 1: Create Income / Expense (Floating Modal) */}
      <Modal
        open={activeModal === 'tx' && canCreate}
        onClose={closeActiveModal}
        disableClose={busy}
        ariaLabel="Catat Transaksi Baru"
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Catat Transaksi Baru</CardTitle>
              <CardDescription>Saldo akun akan otomatis diperbarui dalam satu transaksi atomik.</CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={closeActiveModal}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateTransaction} className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setTxType('expense')}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                    txType === 'expense'
                      ? 'bg-rose-500/15 border-rose-500 text-rose-600 dark:text-rose-400'
                      : 'bg-background border-input text-muted-foreground'
                  }`}
                >
                  Pengeluaran (Expense)
                </button>
                <button
                  type="button"
                  onClick={() => setTxType('income')}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                    txType === 'income'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'bg-background border-input text-muted-foreground'
                  }`}
                >
                  Pemasukan (Income)
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nominal (IDR) *</label>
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
                <label className="text-xs font-semibold">Tanggal Transaksi *</label>
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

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
                  {filteredCategoriesForTx.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Deskripsi *</label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={txDescription}
                  onChange={(e) => setTxDescription(e.target.value)}
                  placeholder="Contoh: Belanja bulanan supermarket / Gaji bulan ini"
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
                <Button type="button" variant="outline" disabled={busy} onClick={closeActiveModal}>
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Menyimpan...' : 'Simpan Transaksi'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Form 2: Atomic Transfer (Floating Modal) */}
      <Modal
        open={activeModal === 'transfer' && canCreate && manageableAccounts.length >= 2}
        onClose={closeActiveModal}
        disableClose={busy}
        ariaLabel="Transfer Atomik Antar Akun"
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Transfer Atomik Antar Akun</CardTitle>
              <CardDescription>
                Transfer bukan pemasukan maupun pengeluaran. Jika ada biaya admin, sistem otomatis mencatatnya sebagai pengeluaran terpisah.
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={closeActiveModal}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateTransfer} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Dari Akun (Sumber) *</label>
                <select
                  required
                  value={fromAccountId}
                  onChange={(e) => setFromAccountId(e.target.value)}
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
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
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
                <label className="text-xs font-semibold">Nominal Transfer (IDR) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={transferAmountText}
                  onChange={(e) => {
                    const num = parseCurrencyInput(e.target.value)
                    setTransferAmountText(num ? num.toLocaleString('id-ID') : '')
                  }}
                  placeholder="Contoh: 500.000"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Biaya Admin Bank (Opsional, IDR)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={transferAdminFeeText}
                  onChange={(e) => {
                    const num = parseCurrencyInput(e.target.value)
                    setTransferAdminFeeText(num ? num.toLocaleString('id-ID') : '0')
                  }}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Tanggal Transfer *</label>
                <input
                  type="date"
                  required
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Deskripsi</label>
                <input
                  type="text"
                  maxLength={150}
                  value={transferDescription}
                  onChange={(e) => setTransferDescription(e.target.value)}
                  placeholder="Transfer Antar Akun"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" disabled={busy} onClick={closeActiveModal}>
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Memproses Transfer...' : 'Eksekusi Transfer'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Form 3: Floating Edit Transaction Modal */}
      <Modal
        open={activeModal === 'edit' && !!editingTx}
        onClose={closeActiveModal}
        disableClose={busy}
        ariaLabel="Edit Transaksi"
      >
        {editingTx && (
          <Card className="border-primary/40 bg-card">
            <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">Edit Transaksi</CardTitle>
                  <Badge
                    variant={
                      editingTx.type === 'income'
                        ? 'success'
                        : editingTx.type === 'expense'
                        ? 'destructive'
                        : 'secondary'
                    }
                    className="text-[10px]"
                  >
                    {editingTx.type === 'income'
                      ? 'Pemasukan'
                      : editingTx.type === 'expense'
                      ? 'Pengeluaran'
                      : 'Transfer'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Selisih saldo akun lama &amp; baru akan disesuaikan secara atomik di database.
                </CardDescription>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={closeActiveModal}
                aria-label="Tutup pop-up edit"
                className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {editError && (
                <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              {editingTx.type === 'transfer' && (
                <div className="p-3 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground">
                  Jalur Transfer:{' '}
                  <strong className="text-foreground">
                    {editingTx.account?.name || 'Akun Sumber'} →{' '}
                    {editingTx.destination_account?.name || 'Akun Tujuan'}
                  </strong>
                </div>
              )}

              <form onSubmit={handleUpdateTransaction} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Nominal (IDR) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={txAmountText}
                    onChange={(e) => {
                      const num = parseCurrencyInput(e.target.value)
                      setTxAmountText(num ? num.toLocaleString('id-ID') : '')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Terbaca: <strong>{formatCurrencyIDR(parseCurrencyInput(txAmountText))}</strong>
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

                {editingTx.type !== 'transfer' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold">Akun *</label>
                      <select
                        required
                        value={txAccountId}
                        onChange={(e) => setTxAccountId(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                      >
                        {!manageableAccounts.some((a) => a.id === editingTx.account_id) && editingTx.account && (
                          <option value={editingTx.account_id}>
                            {editingTx.account.name}
                          </option>
                        )}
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
                        {editingTx.category &&
                          !categories.some(
                            (c) => c.id === editingTx.category_id && c.type === editingTx.type && !c.is_archived
                          ) && (
                            <option value={editingTx.category.id}>
                              {editingTx.category.name} (Arsip)
                            </option>
                          )}
                        {categories
                          .filter((c) => c.type === editingTx.type && !c.is_archived)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold">Deskripsi *</label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={txDescription}
                    onChange={(e) => setTxDescription(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold">Catatan</label>
                  <input
                    type="text"
                    maxLength={500}
                    value={txNotes}
                    onChange={(e) => setTxNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                  />
                </div>

                <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                  <Button type="button" variant="outline" disabled={busy} onClick={closeActiveModal}>
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4 grid gap-3 sm:grid-cols-4">
          <div className="relative">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari deskripsi..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
            />
          </div>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as TransactionType | 'all')}
            className="px-3 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
          >
            <option value="all">Semua Tipe</option>
            <option value="income">Pemasukan</option>
            <option value="expense">Pengeluaran</option>
            <option value="transfer">Transfer</option>
          </select>

          <select
            value={filterAccountId}
            onChange={(e) => setFilterAccountId(e.target.value)}
            className="px-3 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
          >
            <option value="">Semua Akun</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <input
              type="month"
              value={filterMonth === 'all' ? '' : filterMonth}
              onChange={(e) => setFilterMonth(e.target.value || 'all')}
              className="flex-1 px-2.5 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
            />
            {filterMonth !== 'all' && (
              <button
                type="button"
                onClick={() => setFilterMonth('all')}
                className="text-xs text-primary hover:underline shrink-0"
              >
                Semua
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Transactions List */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Memuat mutasi transaksi...</span>
        </div>
      ) : transactions.length === 0 ? (
        <Card className="text-center py-12 border-dashed">
          <CardContent className="space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <ArrowLeftRight className="h-6 w-6" />
            </div>
            <h3 className="font-semibold text-lg">Belum Ada Transaksi pada Periode Ini</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Catat pemasukan, pengeluaran, atau transfer antar akun untuk melihat mutasi keuangan keluarga Anda.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0 divide-y divide-border">
            {transactions.map((tx) => {
              const creatorRole = resolveCreatorRole(members, tx.created_by)
              const allowed = canMutateTransaction({
                role: activeRole,
                currentUserId: user?.id,
                createdBy: tx.created_by,
                familyStatus: activeFamily?.lifecycle_status,
                creatorRole,
              })

              const isIncome = tx.type === 'income'
              const isExpense = tx.type === 'expense'
              const isTransfer = tx.type === 'transfer'

              return (
                <div
                  key={tx.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/20 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        isIncome
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : isExpense
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowUpRight className="h-4 w-4" />
                      ) : isExpense ? (
                        <ArrowDownRight className="h-4 w-4" />
                      ) : (
                        <ArrowLeftRight className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-foreground truncate">{tx.description}</p>
                        {isTransfer ? (
                          <Badge variant="secondary" className="text-[10px]">Transfer</Badge>
                        ) : tx.category ? (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full font-medium text-white"
                            style={{ backgroundColor: tx.category.color }}
                          >
                            {tx.category.name}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>{formatDateID(tx.transaction_date)}</span>
                        <span>•</span>
                        <span>
                          {isTransfer
                            ? `${tx.account?.name || 'Akun'} → ${tx.destination_account?.name || 'Akun'}`
                            : tx.account?.name || 'Akun'}
                        </span>
                        {tx.creator?.full_name && (
                          <>
                            <span>•</span>
                            <span>oleh {tx.creator.full_name}</span>
                          </>
                        )}
                      </div>

                      {tx.notes && (
                        <p className="text-xs text-muted-foreground italic">{tx.notes}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span
                      className={`text-sm sm:text-base font-bold font-mono ${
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

                    {allowed ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(tx)}
                          className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                          title="Edit Transaksi"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteTransaction(tx)}
                          className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                          title="Hapus Transaksi"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : !isFamilyArchived && activeRole === 'admin' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60"
                        title="Admin hanya dapat melihat transaksi milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Owner
                      </span>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      <ConfirmModal
        open={!!deletingTx}
        onClose={() => setDeletingTx(null)}
        onConfirm={executeDeleteTransaction}
        title="Hapus Transaksi?"
        description={
          deletingTx ? (
            <>
              Hapus transaksi <strong>{deletingTx.description}</strong> (
              <strong>{formatCurrencyIDR(deletingTx.amount)}</strong>)? Saldo akun akan otomatis
              dikembalikan.
              {deletingTx.transfer_group_id &&
                ' Seluruh pasangan transfer & biaya admin terkait juga akan dibalikkan dan dihapus secara atomik.'}
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        variant="destructive"
        busy={busy}
        busyLabel="Menghapus..."
      />
    </div>
  )
}
