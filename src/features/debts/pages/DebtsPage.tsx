import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  debtsService,
  type DebtWithEvaluation,
  type DebtSettlementWithAccount,
} from '@/services/debts.service'
import { ledgerService, type Account } from '@/services/ledger.service'
import { summarizeDebts } from '@/lib/debts/math'
import { canMutateTransaction, computeTotalBalance, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { formatDateID, getTodayJakartaString } from '@/lib/formatters/date'
import type { DebtType } from '@/types/database.types'
import {
  HandCoins,
  PlusCircle,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  CreditCard,
  History,
  ArrowDownLeft,
  ArrowUpRight,
  Scale,
  Landmark,
  Loader2,
  X,
  Calendar,
  CalendarDays,
  Info,
  Lock,
  Search,
} from 'lucide-react'

function getStatusBadge(
  status: DebtWithEvaluation['status'],
  isOverdue: boolean,
  daysUntilDue: number | null
): { label: string; variant: 'success' | 'warning' | 'destructive' | 'outline' } {
  if (status === 'settled') {
    return { label: 'Lunas', variant: 'success' }
  }
  if (isOverdue && daysUntilDue !== null) {
    return { label: `Lewat ${Math.abs(daysUntilDue)} hari`, variant: 'destructive' }
  }
  if (status === 'partially_settled') {
    return { label: 'Dicicil Sebagian', variant: 'warning' }
  }
  if (daysUntilDue !== null && daysUntilDue <= 7) {
    return {
      label: daysUntilDue === 0 ? 'Jatuh Tempo Hari Ini' : `H-${daysUntilDue}`,
      variant: 'warning',
    }
  }
  return { label: 'Aktif', variant: 'outline' }
}

export function DebtsPage() {
  const { user } = useAuth()
  const { activeFamily, activeRole, members } = useFamily()
  const todayStr = getTodayJakartaString()

  const [debts, setDebts] = useState<DebtWithEvaluation[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [filterTab, setFilterTab] = useState<'payable' | 'receivable' | 'settled' | 'all'>(
    'payable'
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Active Panel: 'none' | 'debt' | 'settle' | 'delete'
  const [activePanel, setActivePanel] = useState<'none' | 'debt' | 'settle' | 'delete'>('none')
  const [selectedDebt, setSelectedDebt] = useState<DebtWithEvaluation | null>(null)

  // Debt Create / Edit Form State
  const [debtType, setDebtType] = useState<DebtType>('payable')
  const [counterpartyName, setCounterpartyName] = useState('')
  const [description, setDescription] = useState('')
  const [principalText, setPrincipalText] = useState('')
  const [loanDate, setLoanDate] = useState(todayStr)
  const [dueDate, setDueDate] = useState('')
  const [recordCashMovement, setRecordCashMovement] = useState(false)
  const [disbursementAccountId, setDisbursementAccountId] = useState('')
  const [notes, setNotes] = useState('')

  // Settlement Form State
  const [settleAccountId, setSettleAccountId] = useState('')
  const [settlePrincipalText, setSettlePrincipalText] = useState('')
  const [settleInterestText, setSettleInterestText] = useState('0')
  const [settleDate, setSettleDate] = useState(todayStr)
  const [settleNotes, setSettleNotes] = useState('')

  // Settlement History Drawer
  const [expandedDebtId, setExpandedDebtId] = useState<string | null>(null)
  const [settlements, setSettlements] = useState<DebtSettlementWithAccount[]>([])
  const [loadingSettlements, setLoadingSettlements] = useState(false)
  const [deletingSettlementTarget, setDeletingSettlementTarget] = useState<{
    debt: DebtWithEvaluation
    settlement: DebtSettlementWithAccount
  } | null>(null)

  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isMember = isFamilyMode && activeRole === 'member'
  const canCreate = !!activeFamily && !isFamilyArchived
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

  const loadData = useCallback(async () => {
    if (!activeFamily) {
      setDebts([])
      setAccounts([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const [debtsData, accData] = await Promise.all([
        debtsService.getDebts(activeFamily.id),
        ledgerService.getAccounts(activeFamily.id, false),
      ])
      setDebts(debtsData)
      setAccounts(accData)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data hutang & piutang.'
      setFeedback({
        type: 'error',
        text: `${msg} Pastikan migrasi SQL Phase 6 (16, 17, & 19) sudah dijalankan di Supabase.`,
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily])

  useEffect(() => {
    loadData()
  }, [loadData])

  const totalLiquidBalance = useMemo(
    () => computeTotalBalance(accounts.map((a) => a.current_balance)),
    [accounts]
  )

  const summary = useMemo(
    () => summarizeDebts(debts, totalLiquidBalance),
    [debts, totalLiquidBalance]
  )

  const filteredDebts = useMemo(() => {
    const byTab = (() => {
      switch (filterTab) {
        case 'payable':
          return debts.filter((d) => d.type === 'payable' && d.status !== 'settled')
        case 'receivable':
          return debts.filter((d) => d.type === 'receivable' && d.status !== 'settled')
        case 'settled':
          return debts.filter((d) => d.status === 'settled')
        default:
          return debts
      }
    })()

    const q = searchQuery.trim().toLowerCase()
    if (!q) return byTab
    return byTab.filter(
      (d) =>
        d.counterparty_name.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        (d.notes && d.notes.toLowerCase().includes(q)) ||
        (d.disbursement_account?.name &&
          d.disbursement_account.name.toLowerCase().includes(q))
    )
  }, [debts, filterTab, searchQuery])

  const closePanels = () => {
    setActivePanel('none')
    setSelectedDebt(null)
  }

  const openCreateDebt = (defaultType: DebtType = 'payable') => {
    setFeedback(null)
    setSelectedDebt(null)
    setDebtType(defaultType)
    setCounterpartyName('')
    setDescription('')
    setPrincipalText('')
    setLoanDate(todayStr)
    setDueDate('')
    setRecordCashMovement(false)
    setDisbursementAccountId(manageableAccounts[0]?.id || '')
    setNotes('')
    setActivePanel('debt')
  }

  const openEditDebt = (debt: DebtWithEvaluation) => {
    setFeedback(null)
    setSelectedDebt(debt)
    setDebtType(debt.type)
    setCounterpartyName(debt.counterparty_name)
    setDescription(debt.description)
    setPrincipalText(debt.principal_amount.toLocaleString('id-ID'))
    setLoanDate(debt.loan_date || debt.created_at.slice(0, 10))
    setDueDate(debt.due_date || '')
    setRecordCashMovement(debt.record_cash_movement)
    setDisbursementAccountId(debt.disbursement_account_id || '')
    setNotes(debt.notes || '')
    setActivePanel('debt')
  }

  const openSettleDebt = (debt: DebtWithEvaluation) => {
    setFeedback(null)
    setSelectedDebt(debt)
    const preferredAccount =
      debt.disbursement_account_id &&
      manageableAccounts.some((a) => a.id === debt.disbursement_account_id)
        ? debt.disbursement_account_id
        : manageableAccounts[0]?.id || ''
    setSettleAccountId(preferredAccount)
    setSettlePrincipalText(debt.evaluation.remainingAmount.toLocaleString('id-ID'))
    setSettleInterestText('0')
    setSettleDate(todayStr)
    setSettleNotes('')
    setActivePanel('settle')
  }

  const openDeleteDebt = (debt: DebtWithEvaluation) => {
    setFeedback(null)
    setSelectedDebt(debt)
    setActivePanel('delete')
  }

  const toggleHistory = async (debt: DebtWithEvaluation) => {
    if (!activeFamily) return
    if (expandedDebtId === debt.id) {
      setExpandedDebtId(null)
      setSettlements([])
      return
    }
    setExpandedDebtId(debt.id)
    setLoadingSettlements(true)
    try {
      const data = await debtsService.getDebtSettlements(activeFamily.id, debt.id)
      setSettlements(data)
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat riwayat pelunasan.',
      })
    } finally {
      setLoadingSettlements(false)
    }
  }

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily || !canCreate) return
    setFeedback(null)

    if (!counterpartyName.trim()) {
      setFeedback({ type: 'error', text: 'Nama pihak (pemberi/penerima pinjaman) wajib diisi.' })
      return
    }
    if (!description.trim()) {
      setFeedback({ type: 'error', text: 'Deskripsi pinjaman wajib diisi.' })
      return
    }
    if (!loanDate) {
      setFeedback({ type: 'error', text: 'Tanggal peminjaman wajib diisi.' })
      return
    }

    const principal = parseCurrencyInput(principalText)
    if (!Number.isFinite(principal) || principal <= 0) {
      setFeedback({ type: 'error', text: 'Nominal pokok harus lebih dari Rp 0.' })
      return
    }

    try {
      setBusy(true)
      if (selectedDebt) {
        if (principal < selectedDebt.settled_amount) {
          setFeedback({
            type: 'error',
            text: `Nominal pokok tidak boleh lebih kecil dari jumlah yang sudah dilunasi (${formatCurrencyIDR(selectedDebt.settled_amount)}).`,
          })
          setBusy(false)
          return
        }

        await debtsService.updateDebt({
          debtId: selectedDebt.id,
          counterpartyName: counterpartyName.trim(),
          description: description.trim(),
          principalAmount: principal,
          loanDate,
          dueDate: dueDate || null,
          notes,
        })
        setFeedback({
          type: 'success',
          text: 'Data hutang/piutang berhasil diperbarui dan saldo rekening serta Net Worth telah disinkronkan.',
        })
      } else {
        if (recordCashMovement && !disbursementAccountId) {
          setFeedback({
            type: 'error',
            text: 'Pilih rekening terlebih dahulu untuk mencatat mutasi saldo sekarang.',
          })
          setBusy(false)
          return
        }

        await debtsService.createDebt({
          familyId: activeFamily.id,
          type: debtType,
          counterpartyName: counterpartyName.trim(),
          principalAmount: principal,
          description: description.trim(),
          loanDate,
          dueDate: dueDate || null,
          recordCashMovement,
          disbursementAccountId: recordCashMovement ? disbursementAccountId : null,
          notes,
        })
        setFeedback({
          type: 'success',
          text:
            debtType === 'payable'
              ? 'Hutang baru berhasil dicatat (sebagai liabilitas, bukan pemasukan).'
              : 'Piutang baru berhasil dicatat (sebagai aset, bukan pengeluaran).',
        })
        setFilterTab(debtType)
      }
      closePanels()
      await loadData()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan data hutang/piutang.'
      setFeedback({
        type: 'error',
        text:
          msg.includes('p_loan_date') || msg.includes('p_principal_amount')
            ? `${msg} — Pastikan Migrasi 19 sudah dijalankan di Supabase SQL Editor.`
            : msg,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleRecordSettlement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily || !selectedDebt || !canCreate) return
    setFeedback(null)

    const principal = parseCurrencyInput(settlePrincipalText)
    const interest = parseCurrencyInput(settleInterestText || '0')

    if (!settleAccountId) {
      setFeedback({ type: 'error', text: 'Pilih rekening pembayaran/penerimaan terlebih dahulu.' })
      return
    }
    if (!Number.isFinite(principal) || principal <= 0) {
      setFeedback({ type: 'error', text: 'Nominal pelunasan pokok harus lebih dari Rp 0.' })
      return
    }
    if (principal > selectedDebt.evaluation.remainingAmount) {
      setFeedback({
        type: 'error',
        text: `Pelunasan pokok melebihi sisa pokok (${formatCurrencyIDR(selectedDebt.evaluation.remainingAmount)}).`,
      })
      return
    }
    if (!Number.isFinite(interest) || interest < 0) {
      setFeedback({ type: 'error', text: 'Nominal bunga/biaya tidak boleh negatif.' })
      return
    }

    try {
      setBusy(true)
      const res = await debtsService.recordSettlement({
        debtId: selectedDebt.id,
        accountId: settleAccountId,
        principalAmount: principal,
        interestFeeAmount: interest,
        settlementDate: settleDate,
        notes: settleNotes,
      })

      const interestNote =
        interest > 0
          ? ` Komponen bunga/biaya (${formatCurrencyIDR(interest)}) telah dicatat sebagai transaksi operasional ${
              selectedDebt.type === 'payable' ? 'pengeluaran' : 'pemasukan'
            }.`
          : ''

      setFeedback({
        type: 'success',
        text:
          res.status === 'DEBT_SETTLED'
            ? `Pelunasan berhasil dicatat — status kini LUNAS.${interestNote}`
            : `Cicilan pokok berhasil dicatat dan saldo rekening telah diperbarui.${interestNote}`,
      })

      const targetId = selectedDebt.id
      closePanels()
      await loadData()
      if (expandedDebtId === targetId) {
        const refreshed = await debtsService.getDebtSettlements(activeFamily.id, targetId)
        setSettlements(refreshed)
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat pelunasan.',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDeleteDebt = async () => {
    if (!canCreate || !selectedDebt) return

    try {
      setBusy(true)
      setFeedback(null)
      const res = await debtsService.deleteDebt(selectedDebt.id)
      if (expandedDebtId === selectedDebt.id) {
        setExpandedDebtId(null)
        setSettlements([])
      }

      const details: string[] = []
      if (res.reverted_settlements > 0) {
        details.push(`${res.reverted_settlements} riwayat pelunasan dibatalkan & saldo dikembalikan`)
      }
      if (res.deleted_interest_transactions > 0) {
        details.push(`${res.deleted_interest_transactions} transaksi bunga/biaya dihapus`)
      }
      if (selectedDebt.record_cash_movement) {
        details.push('saldo pencairan awal dikembalikan')
      }

      const detailSuffix = details.length > 0 ? ` (${details.join(', ')})` : ''
      setFeedback({
        type: 'success',
        text: `Catatan ${selectedDebt.type === 'payable' ? 'hutang' : 'piutang'} "${selectedDebt.counterparty_name}" berhasil dihapus dan seluruh modul telah disinkronkan${detailSuffix}.`,
      })
      closePanels()
      await loadData()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus catatan hutang/piutang.'
      setFeedback({
        type: 'error',
        text: msg.includes('CANNOT_DELETE_SETTLED_DEBT')
          ? `${msg} — Jalankan Migrasi 19 di Supabase SQL Editor agar catatan yang sudah dicicil juga dapat dihapus secara tersinkronisasi.`
          : msg,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteSettlement = (
    debt: DebtWithEvaluation,
    settlement: DebtSettlementWithAccount
  ) => {
    if (!activeFamily || !canCreate) return
    setDeletingSettlementTarget({ debt, settlement })
  }

  const executeDeleteSettlement = async () => {
    if (!activeFamily || !canCreate || !deletingSettlementTarget) return
    const { debt, settlement } = deletingSettlementTarget

    try {
      setBusy(true)
      setFeedback(null)
      await debtsService.deleteSettlement(settlement.id)
      setDeletingSettlementTarget(null)
      setFeedback({
        type: 'success',
        text: 'Riwayat pelunasan berhasil dihapus; saldo rekening, transaksi bunga, dan sisa pokok telah disinkronkan.',
      })
      await loadData()
      const refreshed = await debtsService.getDebtSettlements(activeFamily.id, debt.id)
      setSettlements(refreshed)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus riwayat pelunasan.'
      setFeedback({
        type: 'error',
        text: msg.includes('delete_debt_settlement')
          ? `${msg} — Pastikan Migrasi 19 sudah dijalankan di Supabase SQL Editor.`
          : msg,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <HandCoins className="h-6 w-6 text-primary" />
              Hutang &amp; Piutang
            </h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Kelola pinjaman yang harus dibayar (hutang) dan pinjaman yang diberikan (piutang) secara
            terpisah dari arus kas operasional.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!canCreate || busy}
            onClick={() => openCreateDebt('receivable')}
            className="gap-1.5"
          >
            <ArrowUpRight className="h-4 w-4 text-emerald-500" />
            Catat Piutang
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!canCreate || busy}
            onClick={() => openCreateDebt('payable')}
            className="gap-1.5"
          >
            <PlusCircle className="h-4 w-4" />
            Catat Hutang
          </Button>
        </div>
      </div>

      {/* Archived Family Read-Only Notice */}
      {isFamilyArchived && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Keluarga ini sedang diarsipkan (mode baca saja). Semua mutasi hutang &amp; piutang
          dinonaktifkan.
        </div>
      )}

      {/* Accounting Rule Info Banner */}
      <div className="rounded-xl border border-border bg-muted/35 p-3.5 text-xs text-muted-foreground flex items-start gap-2.5">
        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <p>
          <strong>Aturan Akuntansi Terkunci:</strong> Hutang diterima (liabilitas) bukan pemasukan,
          piutang diberikan (aset) bukan pengeluaran, dan pelunasan pokok bukan arus kas
          operasional. Hanya <strong>bunga atau biaya admin opsional (&gt; Rp0)</strong> saat
          pelunasan yang dicatat sebagai transaksi operasional.
        </p>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Tutup pesan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Total Hutang Aktif
            </CardTitle>
            <ArrowDownLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-rose-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-rose-600 dark:text-rose-400">
              {formatCurrencyIDR(summary.totalOpenPayable)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              {summary.openPayableCount} kewajiban belum lunas
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Total Piutang Aktif
            </CardTitle>
            <ArrowUpRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrencyIDR(summary.totalOpenReceivable)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              {summary.openReceivableCount} tagihan piutang belum lunas
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Posisi Bersih Pinjaman
            </CardTitle>
            <Scale className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div
              className={`text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums ${
                summary.netDebtPosition >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.netDebtPosition >= 0 ? '+' : ''}
              {formatCurrencyIDR(summary.netDebtPosition)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              Piutang Aktif − Hutang Aktif
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0 border-primary/30 bg-primary/5">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Estimasi Kekayaan Bersih
            </CardTitle>
            <Landmark className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums">
              {formatCurrencyIDR(summary.estimatedNetWorth)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              Likuid ({formatCurrencyIDR(totalLiquidBalance)}) + Piutang − Hutang
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 2 Settled Summary Cards (2-column layout) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Total Hutang Lunas
            </CardTitle>
            <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrencyIDR(summary.totalSettledPayable)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              {summary.settledPayableCount} hutang sudah lunas
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 gap-1.5 p-3 pb-1 sm:p-6 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-sm font-medium truncate">
              Piutang Sudah Dibayar
            </CardTitle>
            <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-sky-500 shrink-0" />
          </CardHeader>
          <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
            <div className="text-base sm:text-2xl font-bold tracking-tight truncate tabular-nums text-sky-600 dark:text-sky-400">
              {formatCurrencyIDR(summary.totalSettledReceivable)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground mt-1 truncate">
              {summary.settledReceivableCount} piutang sudah lunas
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Delete Debt Synchronized Confirmation Modal */}
      <Modal
        open={activePanel === 'delete' && !!selectedDebt}
        onClose={closePanels}
        disableClose={busy}
        ariaLabel="Hapus Permanen Hutang atau Piutang"
      >
        {selectedDebt && (
          <Card className="border-destructive/50 bg-card">
            <CardHeader className="flex flex-row items-start justify-between pb-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-destructive/15 text-destructive shrink-0 mt-0.5">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base text-destructive">
                    Hapus Permanen {selectedDebt.type === 'payable' ? 'Hutang' : 'Piutang'}:{' '}
                    {selectedDebt.counterparty_name}
                  </CardTitle>
                  <CardDescription>
                    Pokok: <strong>{formatCurrencyIDR(selectedDebt.principal_amount)}</strong> •
                    Terlunasi: <strong>{formatCurrencyIDR(selectedDebt.settled_amount)}</strong> •
                    Tgl Pinjam: <strong>{formatDateID(selectedDebt.loan_date)}</strong>
                  </CardDescription>
                </div>
              </div>
              <Button variant="ghost" size="sm" disabled={busy} onClick={closePanels}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border border-destructive/30 bg-muted/30 p-3.5 text-xs space-y-1.5 text-muted-foreground">
                <p className="font-semibold text-foreground">
                  Dampak Sinkronisasi Otomatis saat Dihapus:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  {selectedDebt.record_cash_movement && selectedDebt.disbursement_account ? (
                    <li>
                      Saldo rekening pencairan awal (
                      <strong>{selectedDebt.disbursement_account.name}</strong>) akan dikembalikan
                      sebesar <strong>{formatCurrencyIDR(selectedDebt.principal_amount)}</strong>.
                    </li>
                  ) : (
                    <li>Tidak ada mutasi pencairan awal pada rekening.</li>
                  )}
                  {selectedDebt.settled_amount > 0 ? (
                    <li>
                      Seluruh riwayat cicilan/pelunasan (
                      <strong>{formatCurrencyIDR(selectedDebt.settled_amount)}</strong>) akan
                      dibatalkan, saldo rekening pembayaran dikembalikan, dan transaksi bunga/biaya
                      operasional terkait dihapus.
                    </li>
                  ) : (
                    <li>Belum ada riwayat cicilan/pelunasan pada catatan ini.</li>
                  )}
                  <li>
                    Total Hutang/Piutang, Saldo Likuid, Dashboard, Anggaran, dan Estimasi Kekayaan
                    Bersih (Net Worth) langsung tersinkronisasi.
                  </li>
                </ul>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={closePanels}>
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={handleConfirmDeleteDebt}
                  className="gap-1.5"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Hapus Permanen &amp; Sinkronkan
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Create / Edit Debt Floating Modal */}
      <Modal
        open={activePanel === 'debt'}
        onClose={closePanels}
        disableClose={busy}
        maxWidthClassName="max-w-2xl"
        ariaLabel={selectedDebt ? 'Edit Catatan Hutang atau Piutang' : 'Catat Hutang atau Piutang Baru'}
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {selectedDebt
                  ? `Edit Catatan ${selectedDebt.type === 'payable' ? 'Hutang' : 'Piutang'}: ${selectedDebt.counterparty_name}`
                  : 'Catat Hutang atau Piutang Baru'}
              </CardTitle>
              <CardDescription>
                {selectedDebt
                  ? 'Perbarui detail pihak, nominal pokok, tanggal peminjaman, jatuh tempo, atau catatan. Saldo rekening pencairan (jika ada) & Net Worth akan otomatis tersinkronisasi.'
                  : 'Catat kewajiban hutang (payable) atau aset piutang (receivable) keluarga.'}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={closePanels}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDebt} className="space-y-4">
              {!selectedDebt && (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDebtType('payable')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      debtType === 'payable'
                        ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <ArrowDownLeft className="h-4 w-4" />
                      Hutang (Payable)
                    </div>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Uang yang keluarga pinjam dan harus dibayar kembali.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDebtType('receivable')}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      debtType === 'receivable'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <ArrowUpRight className="h-4 w-4" />
                      Piutang (Receivable)
                    </div>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Uang yang dipinjamkan ke pihak lain untuk ditagih kembali.
                    </p>
                  </button>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">
                    {debtType === 'payable'
                      ? 'Nama Pemberi Pinjaman / Kreditur *'
                      : 'Nama Peminjam / Debitur *'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder={
                      debtType === 'payable'
                        ? 'Contoh: Bank Mandiri / Budi'
                        : 'Contoh: Andi / Rekan Kerja'
                    }
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Nominal Pokok (IDR) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={principalText}
                    onChange={(e) => {
                      const num = parseCurrencyInput(e.target.value)
                      setPrincipalText(num ? num.toLocaleString('id-ID') : '')
                    }}
                    placeholder="Contoh: 250000"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Terbaca: <strong>{formatCurrencyIDR(parseCurrencyInput(principalText))}</strong>
                    {selectedDebt && selectedDebt.settled_amount > 0 && (
                      <span>
                        {' '}
                        • Minimal {formatCurrencyIDR(selectedDebt.settled_amount)} (sudah dilunasi)
                      </span>
                    )}
                    {selectedDebt && selectedDebt.record_cash_movement && selectedDebt.disbursement_account && (
                      <span>
                        {' '}
                        • Selisih pokok otomatis menyinkronkan saldo {selectedDebt.disbursement_account.name}
                      </span>
                    )}
                  </p>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-medium">Deskripsi Pinjaman *</label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Contoh: Cicilan renovasi dapur / Talangan tiket"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Tanggal Peminjaman *</label>
                  <input
                    type="date"
                    required
                    value={loanDate}
                    onChange={(e) => setLoanDate(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Tanggal Jatuh Tempo (Opsional)</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {!selectedDebt && (
                <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recordCashMovement}
                      onChange={(e) => setRecordCashMovement(e.target.checked)}
                      className="mt-0.5 rounded border-input"
                    />
                    <div className="text-xs">
                      <span className="font-semibold block">
                        Catat perubahan saldo rekening sekarang?
                      </span>
                      <span className="text-muted-foreground">
                        {debtType === 'payable'
                          ? 'Jika dicentang, saldo rekening tujuan akan BERTAMBAH sebesar pokok hutang (bukan sebagai pemasukan operasional).'
                          : 'Jika dicentang, saldo rekening sumber akan BERKURANG sebesar pokok piutang (bukan sebagai pengeluaran operasional).'}
                      </span>
                    </div>
                  </label>

                  {recordCashMovement && (
                    <div className="space-y-1.5 pl-6">
                      <label className="text-xs font-medium">
                        {debtType === 'payable'
                          ? 'Rekening Penerima Dana Pinjaman *'
                          : 'Rekening Sumber Dana Pinjaman *'}
                      </label>
                      <select
                        required
                        value={disbursementAccountId}
                        onChange={(e) => setDisbursementAccountId(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">-- Pilih Rekening --</option>
                        {manageableAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrencyIDR(acc.current_balance)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Catatan Tambahan (Opsional)</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Kesepakatan cicilan, nomor rekening pihak terkait, dll."
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={closePanels}>
                  Batal
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  {selectedDebt ? 'Simpan Perubahan' : 'Simpan Catatan'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Settlement Floating Modal */}
      <Modal
        open={activePanel === 'settle' && !!selectedDebt}
        onClose={closePanels}
        disableClose={busy}
        ariaLabel="Catat Pelunasan Hutang atau Piutang"
      >
        {selectedDebt && (
          <Card className="border-emerald-500/40 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">
                  {selectedDebt.type === 'payable'
                    ? `Bayar Cicilan / Lunasi Hutang: ${selectedDebt.counterparty_name}`
                    : `Terima Pelunasan Piutang: ${selectedDebt.counterparty_name}`}
                </CardTitle>
                <CardDescription>
                  Sisa Pokok saat ini:{' '}
                  <strong className="text-foreground">
                    {formatCurrencyIDR(selectedDebt.evaluation.remainingAmount)}
                  </strong>{' '}
                  dari {formatCurrencyIDR(selectedDebt.principal_amount)}
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" disabled={busy} onClick={closePanels}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRecordSettlement} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {selectedDebt.type === 'payable'
                        ? 'Rekening Sumber Pembayaran *'
                        : 'Rekening Penerima Pelunasan *'}
                    </label>
                    <select
                      required
                      value={settleAccountId}
                      onChange={(e) => setSettleAccountId(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="">-- Pilih Rekening --</option>
                      {manageableAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({formatCurrencyIDR(acc.current_balance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Tanggal Pelunasan *</label>
                    <input
                      type="date"
                      required
                      value={settleDate}
                      onChange={(e) => setSettleDate(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium">Nominal Pokok (Non-Arus Kas) *</label>
                      <button
                        type="button"
                        onClick={() =>
                          setSettlePrincipalText(
                            selectedDebt.evaluation.remainingAmount.toLocaleString('id-ID')
                          )
                        }
                        className="text-[11px] text-primary hover:underline font-medium"
                      >
                        Isi Sisa Pokok
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={settlePrincipalText}
                      onChange={(e) => {
                        const num = parseCurrencyInput(e.target.value)
                        setSettlePrincipalText(num ? num.toLocaleString('id-ID') : '')
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Terbaca:{' '}
                      <strong>{formatCurrencyIDR(parseCurrencyInput(settlePrincipalText))}</strong>
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {selectedDebt.type === 'payable'
                        ? 'Bunga / Biaya Admin Opsional (Dicatat Pengeluaran)'
                        : 'Bunga / Bagi Hasil Opsional (Dicatat Pemasukan)'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={settleInterestText}
                      onChange={(e) => {
                        const num = parseCurrencyInput(e.target.value)
                        setSettleInterestText(num ? num.toLocaleString('id-ID') : '0')
                      }}
                      placeholder="0"
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Terbaca:{' '}
                      <strong>{formatCurrencyIDR(parseCurrencyInput(settleInterestText))}</strong>
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Catatan Pelunasan (Opsional)</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={settleNotes}
                    onChange={(e) => setSettleNotes(e.target.value)}
                    placeholder="Contoh: Cicilan ke-2 via transfer bank"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-border">
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={closePanels}>
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                    Konfirmasi Pelunasan
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            {
              id: 'payable' as const,
              label: `Hutang Aktif (${summary.openPayableCount})`,
            },
            {
              id: 'receivable' as const,
              label: `Piutang Aktif (${summary.openReceivableCount})`,
            },
            {
              id: 'settled' as const,
              label: `Lunas (${summary.settledCount})`,
            },
            {
              id: 'all' as const,
              label: `Semua (${debts.length})`,
            },
          ].map((tab) => (
            <Button
              key={tab.id}
              size="sm"
              variant={filterTab === tab.id ? 'primary' : 'outline'}
              onClick={() => setFilterTab(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari pihak, deskripsi, catatan..."
            aria-label="Cari hutang atau piutang"
            className="w-full pl-9 pr-8 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Debts List */}
      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat data hutang &amp; piutang...
        </div>
      ) : filteredDebts.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <HandCoins className="h-10 w-10 mx-auto text-muted-foreground/50" />
            <div>
              <p className="text-sm font-medium">
                {searchQuery.trim()
                  ? `Tidak ada catatan yang cocok dengan "${searchQuery.trim()}"`
                  : 'Tidak ada catatan pada filter ini'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {searchQuery.trim()
                  ? 'Coba kata kunci lain atau hapus pencarian untuk melihat semua catatan.'
                  : 'Catat hutang atau piutang keluarga untuk melacak kewajiban dan estimasi kekayaan bersih secara akurat.'}
              </p>
            </div>
            {searchQuery.trim() ? (
              <Button size="sm" variant="outline" onClick={() => setSearchQuery('')}>
                Reset Pencarian
              </Button>
            ) : canCreate && (
              <div className="flex justify-center gap-2">
                <Button size="sm" variant="primary" onClick={() => openCreateDebt('payable')}>
                  Catat Hutang
                </Button>
                <Button size="sm" variant="outline" onClick={() => openCreateDebt('receivable')}>
                  Catat Piutang
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filteredDebts.map((debt) => {
            const statusBadge = getStatusBadge(
              debt.status,
              debt.evaluation.isOverdue,
              debt.evaluation.daysUntilDue
            )
            const canEditOrDelete = canMutateTransaction({
              role: activeRole,
              currentUserId: user?.id,
              createdBy: debt.created_by,
              familyStatus: activeFamily?.lifecycle_status,
              creatorRole: resolveCreatorRole(members, debt.created_by),
            })
            const creatorMember =
              isFamilyMode && !isMember && debt.created_by
                ? members.find((m) => m.user_id === debt.created_by)
                : null
            const isExpanded = expandedDebtId === debt.id
            const isPayable = debt.type === 'payable'

            return (
              <Card key={debt.id} className="overflow-hidden">
                <CardContent className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isPayable ? 'destructive' : 'success'}>
                          {isPayable ? 'Hutang (Payable)' : 'Piutang (Receivable)'}
                        </Badge>
                        <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                        {debt.record_cash_movement && debt.disbursement_account && (
                          <Badge variant="outline" className="text-[11px]">
                            Pencairan: {debt.disbursement_account.name}
                          </Badge>
                        )}
                        {creatorMember && (
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {(creatorMember.profiles?.full_name || 'Anggota').split(' ')[0]} ({creatorMember.role})
                          </Badge>
                        )}
                      </div>

                      <h3 className="text-base font-bold truncate">{debt.counterparty_name}</h3>
                      <p className="text-sm text-muted-foreground">{debt.description}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5 text-primary" />
                          Tgl Pinjam: <strong>{formatDateID(debt.loan_date)}</strong>
                        </span>
                        {debt.due_date ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" />
                            Jatuh Tempo: <strong>{formatDateID(debt.due_date)}</strong>
                          </span>
                        ) : (
                          <span>Tanpa tanggal jatuh tempo</span>
                        )}
                        {debt.notes && <span>• {debt.notes}</span>}
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <p className="text-xs text-muted-foreground">Sisa Pokok</p>
                      <p
                        className={`text-xl font-bold font-mono ${
                          debt.status === 'settled'
                            ? 'text-muted-foreground'
                            : isPayable
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatCurrencyIDR(debt.evaluation.remainingAmount)}
                      </p>
                      <p className="text-[11px] text-muted-foreground font-mono">
                        Terlunasi {formatCurrencyIDR(debt.settled_amount)} /{' '}
                        {formatCurrencyIDR(debt.principal_amount)}
                      </p>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          debt.status === 'settled'
                            ? 'bg-emerald-500'
                            : isPayable
                            ? 'bg-rose-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${debt.evaluation.settledPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Progres Pelunasan Pokok</span>
                      <span className="font-semibold">{debt.evaluation.settledPct}%</span>
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <div className="flex flex-wrap gap-2">
                      {debt.status !== 'settled' && canEditOrDelete && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          onClick={() => openSettleDebt(debt)}
                          className="gap-1.5"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          {isPayable ? 'Bayar / Lunasi' : 'Terima Pelunasan'}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => toggleHistory(debt)}
                        className="gap-1.5"
                      >
                        <History className="h-3.5 w-3.5" />
                        {isExpanded ? 'Tutup Riwayat' : 'Riwayat Pelunasan'}
                      </Button>
                    </div>

                    {canEditOrDelete ? (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => openEditDebt(debt)}
                          className="gap-1.5"
                          title="Edit nominal pokok, tanggal, & detail catatan"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => openDeleteDebt(debt)}
                          className="gap-1.5 border-rose-500/40 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 dark:text-rose-400"
                          title="Hapus permanen dan sinkronkan seluruh modul"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus
                        </Button>
                      </div>
                    ) : !isFamilyArchived && activeRole === 'admin' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60"
                        title="Admin hanya dapat melihat catatan hutang/piutang milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Owner (Hanya Lihat)
                      </span>
                    ) : null}
                  </div>

                  {/* Expandable Settlement History Drawer */}
                  {isExpanded && (
                    <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-2.5">
                      <p className="text-xs font-semibold flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5 text-primary" />
                        Riwayat Pelunasan Pokok &amp; Bunga
                      </p>
                      {loadingSettlements ? (
                        <div className="py-3 flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Memuat riwayat...
                        </div>
                      ) : settlements.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Belum ada riwayat cicilan atau pelunasan tercatat.
                        </p>
                      ) : (
                        <div className="divide-y divide-border">
                          {settlements.map((s) => {
                            const canDeleteItem = canMutateTransaction({
                              role: activeRole,
                              currentUserId: user?.id,
                              createdBy: s.created_by,
                              familyStatus: activeFamily?.lifecycle_status,
                              creatorRole: resolveCreatorRole(members, s.created_by),
                            })
                            return (
                              <div
                                key={s.id}
                                className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <p className="font-medium">
                                    {formatDateID(s.settlement_date)} •{' '}
                                    {s.account?.name || 'Rekening'}
                                  </p>
                                  {s.notes && (
                                    <p className="text-muted-foreground text-[11px]">{s.notes}</p>
                                  )}
                                </div>
                                <div className="flex items-center justify-between sm:justify-end gap-3">
                                  <div className="text-left sm:text-right font-mono">
                                    <p className="font-semibold">
                                      Pokok: {formatCurrencyIDR(s.principal_amount)}
                                    </p>
                                    {s.interest_fee_amount > 0 && (
                                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                        Bunga/Biaya: {formatCurrencyIDR(s.interest_fee_amount)}{' '}
                                        (Arus Kas)
                                      </p>
                                    )}
                                  </div>
                                  {canDeleteItem && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleDeleteSettlement(debt, s)}
                                      className="p-1.5 rounded hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 shrink-0"
                                      title="Hapus pelunasan ini & kembalikan saldo"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <ConfirmModal
        open={!!deletingSettlementTarget}
        onClose={() => setDeletingSettlementTarget(null)}
        onConfirm={executeDeleteSettlement}
        title="Hapus Riwayat Pelunasan?"
        description={
          deletingSettlementTarget ? (
            <>
              Hapus riwayat pelunasan tanggal{' '}
              <strong>{formatDateID(deletingSettlementTarget.settlement.settlement_date)}</strong>{' '}
              sebesar{' '}
              <strong>
                {formatCurrencyIDR(deletingSettlementTarget.settlement.principal_amount)}
              </strong>
              ? Saldo rekening{' '}
              <strong>{deletingSettlementTarget.settlement.account?.name || 'terkait'}</strong>,
              transaksi bunga (jika ada), dan sisa pokok akan otomatis dikembalikan.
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
