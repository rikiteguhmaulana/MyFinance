import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  goalsService,
  type SavingsGoalWithProgress,
  type GoalAllocationRow,
} from '@/services/goals.service'
import { ledgerService, type Account } from '@/services/ledger.service'
import { summarizeGoals } from '@/lib/goals/math'
import { canMutateTransaction, computeTotalBalance, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { formatDateID, getTodayJakartaString } from '@/lib/formatters/date'
import type { GoalPriority, GoalType, AllocationDirection } from '@/types/database.types'
import {
  Sparkles,
  PlusCircle,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShoppingBag,
  Shield,
  PiggyBank,
  ArrowUpCircle,
  ArrowDownCircle,
  History,
  Loader2,
  X,
  Calendar,
  Lock,
  Search,
} from 'lucide-react'

const GOAL_TYPE_META: Record<
  GoalType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  purchase: { label: 'Pembelian / Wishlist', icon: ShoppingBag },
  emergency_fund: { label: 'Dana Darurat', icon: Shield },
  savings: { label: 'Tabungan Impian', icon: PiggyBank },
}

const PRIORITY_META: Record<GoalPriority, { label: string; variant: 'destructive' | 'warning' | 'outline' }> = {
  high: { label: 'Prioritas Tinggi', variant: 'destructive' },
  medium: { label: 'Sedang', variant: 'warning' },
  low: { label: 'Rendah', variant: 'outline' },
}

const PRESET_COLORS = ['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EC4899', '#14B8A6', '#EF4444']

export function WishlistPage() {
  const { user } = useAuth()
  const { activeFamily, activeRole, members, categories } = useFamily()
  const todayStr = getTodayJakartaString()

  const [goals, setGoals] = useState<SavingsGoalWithProgress[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed' | 'all'>('active')
  const [searchQuery, setSearchQuery] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Active Panel: 'none' | 'goal' | 'allocate' | 'realize'
  const [activePanel, setActivePanel] = useState<'none' | 'goal' | 'allocate' | 'realize'>('none')
  const [selectedGoal, setSelectedGoal] = useState<SavingsGoalWithProgress | null>(null)

  // Goal Create / Edit Form
  const [name, setName] = useState('')
  const [goalType, setGoalType] = useState<GoalType>('purchase')
  const [priority, setPriority] = useState<GoalPriority>('medium')
  const [targetAmountText, setTargetAmountText] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [linkedAccountId, setLinkedAccountId] = useState('')
  const [color, setColor] = useState('#8B5CF6')
  const [notes, setNotes] = useState('')

  // Allocation Form
  const [allocDirection, setAllocDirection] = useState<AllocationDirection>('allocate')
  const [allocAmountText, setAllocAmountText] = useState('')
  const [allocDate, setAllocDate] = useState(todayStr)
  const [allocNotes, setAllocNotes] = useState('')

  // Realize Purchase Form
  const [realizeAccountId, setRealizeAccountId] = useState('')
  const [realizeCategoryId, setRealizeCategoryId] = useState('')
  const [realizeAmountText, setRealizeAmountText] = useState('')
  const [realizeDate, setRealizeDate] = useState(todayStr)
  const [realizeDescription, setRealizeDescription] = useState('')

  // History drawer per goal & confirmation modals
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null)
  const [allocHistory, setAllocHistory] = useState<GoalAllocationRow[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [completingGoal, setCompletingGoal] = useState<SavingsGoalWithProgress | null>(null)
  const [deletingGoal, setDeletingGoal] = useState<SavingsGoalWithProgress | null>(null)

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
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' && !c.is_archived),
    [categories]
  )

  const loadData = useCallback(async () => {
    if (!activeFamily) {
      setGoals([])
      setAccounts([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const [goalsData, accData] = await Promise.all([
        goalsService.getGoals(activeFamily.id),
        ledgerService.getAccounts(activeFamily.id, false),
      ])
      setGoals(goalsData)
      setAccounts(accData)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memuat target tabungan. Pastikan Migrasi 12 & 13 sudah dijalankan di Supabase.',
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
    () => summarizeGoals(goals, totalLiquidBalance),
    [goals, totalLiquidBalance]
  )

  const visibleGoals = useMemo(() => {
    const byStatus =
      statusFilter === 'all' ? goals : goals.filter((g) => g.status === statusFilter)
    const q = searchQuery.trim().toLowerCase()
    if (!q) return byStatus
    return byStatus.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.notes && g.notes.toLowerCase().includes(q)) ||
        (g.linked_account?.name && g.linked_account.name.toLowerCase().includes(q))
    )
  }, [goals, statusFilter, searchQuery])

  const openCreateGoal = () => {
    setSelectedGoal(null)
    setName('')
    setGoalType('purchase')
    setPriority('medium')
    setTargetAmountText('')
    setTargetDate('')
    setLinkedAccountId('')
    setColor('#8B5CF6')
    setNotes('')
    setActivePanel('goal')
  }

  const openEditGoal = (g: SavingsGoalWithProgress) => {
    setSelectedGoal(g)
    setName(g.name)
    setGoalType(g.goal_type)
    setPriority(g.priority)
    setTargetAmountText(Number(g.target_amount).toLocaleString('id-ID'))
    setTargetDate(g.target_date || '')
    setLinkedAccountId(g.linked_account_id || '')
    setColor(g.color)
    setNotes(g.notes || '')
    setActivePanel('goal')
  }

  const openAllocatePanel = (g: SavingsGoalWithProgress, dir: AllocationDirection = 'allocate') => {
    setSelectedGoal(g)
    setAllocDirection(dir)
    setAllocAmountText('')
    setAllocDate(todayStr)
    setAllocNotes('')
    setActivePanel('allocate')
  }

  const openRealizePanel = (g: SavingsGoalWithProgress) => {
    setSelectedGoal(g)
    const preferredAccount =
      g.linked_account_id && manageableAccounts.some((a) => a.id === g.linked_account_id)
        ? g.linked_account_id
        : manageableAccounts[0]?.id || ''
    setRealizeAccountId(preferredAccount)
    const defaultCat =
      expenseCategories.find((c) => c.name.toLowerCase().includes('belanja'))?.id ||
      expenseCategories[0]?.id ||
      ''
    setRealizeCategoryId(defaultCat)
    setRealizeAmountText(Number(g.allocated_amount > 0 ? g.allocated_amount : g.target_amount).toLocaleString('id-ID'))
    setRealizeDate(todayStr)
    setRealizeDescription(`Realisasi: ${g.name}`)
    setActivePanel('realize')
  }

  const toggleHistory = async (goalId: string) => {
    if (!activeFamily) return
    if (expandedGoalId === goalId) {
      setExpandedGoalId(null)
      setAllocHistory([])
      return
    }
    setExpandedGoalId(goalId)
    setLoadingHistory(true)
    try {
      const rows = await goalsService.getGoalAllocations(activeFamily.id, goalId)
      setAllocHistory(rows)
    } catch (err) {
      console.error('Failed to load allocation history:', err)
    } finally {
      setLoadingHistory(false)
    }
  }

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    const targetAmount = parseCurrencyInput(targetAmountText)
    if (targetAmount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal target harus lebih besar dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      if (selectedGoal) {
        await goalsService.updateGoal({
          goalId: selectedGoal.id,
          name,
          goalType,
          targetAmount,
          targetDate: targetDate || null,
          priority,
          linkedAccountId: linkedAccountId || null,
          color,
          notes,
        })
        setFeedback({ type: 'success', text: `Target "${name}" berhasil diperbarui.` })
      } else {
        await goalsService.createGoal({
          familyId: activeFamily.id,
          name,
          goalType,
          targetAmount,
          targetDate: targetDate || null,
          priority,
          linkedAccountId: linkedAccountId || null,
          color,
          notes,
        })
        setFeedback({ type: 'success', text: `Target "${name}" berhasil dibuat.` })
      }
      setActivePanel('none')
      setSelectedGoal(null)
      await loadData()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan target.' })
    } finally {
      setBusy(false)
    }
  }

  const handleAdjustAllocation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedGoal) return
    const amount = parseCurrencyInput(allocAmountText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal alokasi harus lebih besar dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      await goalsService.adjustAllocation({
        goalId: selectedGoal.id,
        direction: allocDirection,
        amount,
        allocationDate: allocDate,
        notes: allocNotes,
      })
      setActivePanel('none')
      await loadData()
      if (expandedGoalId === selectedGoal.id && activeFamily) {
        const rows = await goalsService.getGoalAllocations(activeFamily.id, selectedGoal.id)
        setAllocHistory(rows)
      }
      setFeedback({
        type: 'success',
        text:
          allocDirection === 'allocate'
            ? `Berhasil mengalokasikan ${formatCurrencyIDR(amount)} ke "${selectedGoal.name}" (hanya perencanaan, saldo rekening tidak berubah).`
            : `Berhasil melepas alokasi ${formatCurrencyIDR(amount)} dari "${selectedGoal.name}".`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal memperbarui alokasi.' })
    } finally {
      setBusy(false)
    }
  }

  const handleRealizePurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedGoal) return
    const amount = parseCurrencyInput(realizeAmountText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal pembelian harus lebih dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      await goalsService.realizeGoalPurchase({
        goalId: selectedGoal.id,
        accountId: realizeAccountId,
        categoryId: realizeCategoryId,
        amount,
        transactionDate: realizeDate,
        description: realizeDescription,
      })
      setActivePanel('none')
      setSelectedGoal(null)
      await loadData()
      setFeedback({
        type: 'success',
        text: `Pembelian "${selectedGoal.name}" sebesar ${formatCurrencyIDR(amount)} berhasil dicatat sebagai pengeluaran riil & target ditandai selesai!`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal merealisasikan pembelian.' })
    } finally {
      setBusy(false)
    }
  }

  const handleCompleteGoal = (g: SavingsGoalWithProgress) => {
    setCompletingGoal(g)
  }

  const executeCompleteGoal = async () => {
    if (!completingGoal) return
    setBusy(true)
    setFeedback(null)
    try {
      await goalsService.completeGoal(completingGoal.id)
      const doneName = completingGoal.name
      setCompletingGoal(null)
      await loadData()
      setFeedback({ type: 'success', text: `Selamat! Target "${doneName}" berhasil ditandai Tercapai.` })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyelesaikan target.' })
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteGoal = (g: SavingsGoalWithProgress) => {
    setDeletingGoal(g)
  }

  const executeDeleteGoal = async () => {
    if (!deletingGoal) return
    setBusy(true)
    setFeedback(null)
    try {
      await goalsService.deleteGoal(deletingGoal.id)
      const deletedName = deletingGoal.name
      setDeletingGoal(null)
      await loadData()
      setFeedback({ type: 'success', text: `Target "${deletedName}" berhasil dihapus.` })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menghapus target.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Wishlist &amp; Target Tabungan</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Alokasi perencanaan tujuan finansial <strong>{activeFamily?.name}</strong> tanpa mengurangi saldo rekening riil sebelum waktu pembelian.
          </p>
        </div>

        {canCreate && (
          <Button variant="primary" size="sm" onClick={openCreateGoal} className="gap-1.5 sm:gap-2 shrink-0">
            <PlusCircle className="h-4 w-4" />
            Target Baru
          </Button>
        )}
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

      {/* Over-Allocation Warning */}
      {summary.isOverAllocated && (
        <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs sm:text-sm flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>Perhatian Over-Alokasi:</strong> Total perencanaan alokasi ({formatCurrencyIDR(summary.totalActiveAllocated)}) melebihi total saldo likuid Anda saat ini ({formatCurrencyIDR(totalLiquidBalance)}).
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        <Card className="min-w-0">
          <CardHeader className="p-2.5 pb-0.5 sm:p-6 sm:pb-1">
            <CardDescription className="text-[11px] sm:text-sm truncate">
              Total Target Aktif
            </CardDescription>
            <CardTitle className="text-base sm:text-xl font-bold tracking-tight truncate tabular-nums">
              {formatCurrencyIDR(summary.totalActiveTarget)}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-6 sm:pt-0">
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">
              {summary.activeCount} target sedang berjalan
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="p-2.5 pb-0.5 sm:p-6 sm:pb-1">
            <CardDescription className="text-[11px] sm:text-sm truncate">
              Total Dialokasikan (Perencanaan)
            </CardDescription>
            <CardTitle className="text-base sm:text-xl font-bold tracking-tight truncate tabular-nums text-primary">
              {formatCurrencyIDR(summary.totalActiveAllocated)}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-6 sm:pt-0">
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">
              Bukan transaksi pengeluaran
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="p-2.5 pb-0.5 sm:p-6 sm:pb-1">
            <CardDescription className="text-[11px] sm:text-sm truncate">
              Saldo Likuid Belum Dialokasikan
            </CardDescription>
            <CardTitle
              className={`text-base sm:text-xl font-bold tracking-tight truncate tabular-nums ${
                summary.isOverAllocated
                  ? 'text-destructive'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatCurrencyIDR(summary.unallocatedLiquidBalance)}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-6 sm:pt-0">
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">
              Dari saldo likuid {formatCurrencyIDR(totalLiquidBalance)}
            </p>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="p-2.5 pb-0.5 sm:p-6 sm:pb-1">
            <CardDescription className="text-[11px] sm:text-sm truncate">
              Target Tercapai
            </CardDescription>
            <CardTitle className="text-base sm:text-xl font-bold tracking-tight truncate tabular-nums text-emerald-600 dark:text-emerald-400">
              {summary.completedCount} Target
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2.5 pt-0 sm:p-6 sm:pt-0">
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">
              Wishlist &amp; tabungan selesai
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Panel 1: Create / Edit Goal (Floating Modal) */}
      <Modal
        open={activePanel === 'goal' && canCreate}
        onClose={() => {
          setActivePanel('none')
          setSelectedGoal(null)
        }}
        disableClose={busy}
        maxWidthClassName="max-w-2xl"
        ariaLabel={selectedGoal ? `Edit Target ${selectedGoal.name}` : 'Buat Target Finansial Baru'}
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {selectedGoal ? `Edit Target: ${selectedGoal.name}` : 'Buat Target Finansial Baru'}
              </CardTitle>
              <CardDescription>
                Tetapkan nominal target dan tanggal capaian untuk melihat estimasi kontribusi bulanan otomatis.
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setActivePanel('none')
                setSelectedGoal(null)
              }}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveGoal} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nama Target *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Dana Darurat 6 Bulan, Laptop Baru, Liburan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nominal Target (IDR) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={targetAmountText}
                  onChange={(e) => {
                    const num = parseCurrencyInput(e.target.value)
                    setTargetAmountText(num ? num.toLocaleString('id-ID') : '')
                  }}
                  placeholder="Contoh: 15.000.000"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Jenis Target *</label>
                <select
                  value={goalType}
                  onChange={(e) => setGoalType(e.target.value as GoalType)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="purchase">Pembelian / Wishlist</option>
                  <option value="emergency_fund">Dana Darurat</option>
                  <option value="savings">Tabungan Impian</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Prioritas</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as GoalPriority)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="high">Tinggi</option>
                  <option value="medium">Sedang</option>
                  <option value="low">Rendah</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Tanggal Target (Opsional)</label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Rekening Penampung (Opsional)</label>
                <select
                  value={linkedAccountId}
                  onChange={(e) => setLinkedAccountId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="">-- Tanpa rekening khusus --</option>
                  {manageableAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatCurrencyIDR(a.current_balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Warna &amp; Catatan</label>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {PRESET_COLORS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setColor(p)}
                      className={`h-6 w-6 rounded-full border-2 ${
                        color.toLowerCase() === p.toLowerCase() ? 'border-foreground scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: p }}
                    />
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan rencana atau link referensi barang..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setActivePanel('none')
                    setSelectedGoal(null)
                  }}
                >
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Menyimpan...' : selectedGoal ? 'Simpan Perubahan' : 'Buat Target'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Panel 2: Adjust Planning Allocation (Floating Modal) */}
      <Modal
        open={activePanel === 'allocate' && !!selectedGoal && canCreate}
        onClose={() => {
          setActivePanel('none')
          setSelectedGoal(null)
        }}
        disableClose={busy}
        ariaLabel="Alokasi Perencanaan Target"
      >
        {selectedGoal && (
          <Card className="border-primary/40 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">
                  Alokasi Perencanaan — {selectedGoal.name}
                </CardTitle>
                <CardDescription>
                  Teralokasi saat ini: <strong>{formatCurrencyIDR(selectedGoal.allocated_amount)}</strong> dari {formatCurrencyIDR(selectedGoal.target_amount)}. Tidak mengurangi saldo rekening riil.
                </CardDescription>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setActivePanel('none')
                  setSelectedGoal(null)
                }}
                aria-label="Tutup"
                className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAdjustAllocation} className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAllocDirection('allocate')}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border ${
                      allocDirection === 'allocate'
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                        : 'bg-background border-input text-muted-foreground'
                    }`}
                  >
                    + Tambah Alokasi
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocDirection('release')}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold border ${
                      allocDirection === 'release'
                        ? 'bg-amber-500/15 border-amber-500 text-amber-600 dark:text-amber-400'
                        : 'bg-background border-input text-muted-foreground'
                    }`}
                  >
                    - Tarik Alokasi
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Nominal (IDR) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={allocAmountText}
                    onChange={(e) => {
                      const num = parseCurrencyInput(e.target.value)
                      setAllocAmountText(num ? num.toLocaleString('id-ID') : '')
                    }}
                    placeholder="Contoh: 1.000.000"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Tanggal *</label>
                  <input
                    type="date"
                    required
                    value={allocDate}
                    onChange={(e) => setAllocDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold">Catatan (Opsional)</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={allocNotes}
                    onChange={(e) => setAllocNotes(e.target.value)}
                    placeholder="Contoh: Sisihan gaji bulan ini"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                  />
                </div>

                <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setActivePanel('none')
                      setSelectedGoal(null)
                    }}
                  >
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy ? 'Memproses...' : allocDirection === 'allocate' ? 'Simpan Alokasi' : 'Tarik Alokasi'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Panel 3: Realize Purchase (Floating Modal) */}
      <Modal
        open={activePanel === 'realize' && !!selectedGoal && canCreate}
        onClose={() => {
          setActivePanel('none')
          setSelectedGoal(null)
        }}
        disableClose={busy}
        ariaLabel="Realisasikan Pembelian Target"
      >
        {selectedGoal && (
          <Card className="border-emerald-500/50 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">
                  Realisasikan Pembelian: {selectedGoal.name}
                </CardTitle>
                <CardDescription>
                  Operasi atomik ini akan mencatat <strong>transaksi pengeluaran riil</strong>, memotong saldo rekening yang dipilih, dan menandai target sebagai Tercapai.
                </CardDescription>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setActivePanel('none')
                  setSelectedGoal(null)
                }}
                aria-label="Tutup"
                className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              {manageableAccounts.length === 0 ? (
                <p className="text-sm text-destructive">
                  Anda memerlukan minimal 1 akun aktif yang dapat Anda kelola untuk merealisasikan pembelian.
                </p>
              ) : (
                <form onSubmit={handleRealizePurchase} className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Bayar dari Akun *</label>
                    <select
                      required
                      value={realizeAccountId}
                      onChange={(e) => setRealizeAccountId(e.target.value)}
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
                    <label className="text-xs font-semibold">Kategori Pengeluaran *</label>
                    <select
                      required
                      value={realizeCategoryId}
                      onChange={(e) => setRealizeCategoryId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Nominal Pembelian Aktual (IDR) *</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={realizeAmountText}
                      onChange={(e) => {
                        const num = parseCurrencyInput(e.target.value)
                        setRealizeAmountText(num ? num.toLocaleString('id-ID') : '')
                      }}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Tanggal Pembelian *</label>
                    <input
                      type="date"
                      required
                      value={realizeDate}
                      onChange={(e) => setRealizeDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-semibold">Deskripsi Transaksi</label>
                    <input
                      type="text"
                      maxLength={150}
                      value={realizeDescription}
                      onChange={(e) => setRealizeDescription(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setActivePanel('none')
                        setSelectedGoal(null)
                      }}
                    >
                      Batal
                    </Button>
                    <Button type="submit" variant="primary" disabled={busy}>
                      {busy ? 'Memproses...' : 'Catat Pengeluaran & Selesaikan'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['active', 'completed', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                statusFilter === tab
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {tab === 'active'
                ? `Aktif (${summary.activeCount})`
                : tab === 'completed'
                ? `Tercapai (${summary.completedCount})`
                : `Semua (${goals.length})`}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama target, rekening, catatan..."
            aria-label="Cari wishlist atau target tabungan"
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

      {/* Goals Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Memuat target tabungan...</span>
        </div>
      ) : visibleGoals.length === 0 ? (
        <Card className="text-center py-12 border-dashed">
          <CardContent className="space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <Sparkles className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                {searchQuery.trim()
                  ? `Tidak Ada Target untuk "${searchQuery.trim()}"`
                  : 'Belum Ada Target Finansial'}
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {searchQuery.trim()
                  ? 'Coba kata kunci lain atau hapus pencarian untuk melihat semua target.'
                  : 'Buat target Dana Darurat, Tabungan Impian, atau Wishlist pembelian dan pantau progres alokasi bulanannya.'}
              </p>
            </div>
            {searchQuery.trim() ? (
              <Button variant="outline" onClick={() => setSearchQuery('')}>
                Reset Pencarian
              </Button>
            ) : canCreate && statusFilter !== 'completed' && (
              <Button variant="primary" onClick={openCreateGoal} className="gap-2">
                <PlusCircle className="h-4 w-4" />
                Buat Target Pertama
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleGoals.map((g) => {
            const typeMeta = GOAL_TYPE_META[g.goal_type]
            const TypeIcon = typeMeta.icon
            const prioMeta = PRIORITY_META[g.priority]
            const canEditOrDelete = canMutateTransaction({
              role: activeRole,
              currentUserId: user?.id,
              createdBy: g.created_by,
              familyStatus: activeFamily?.lifecycle_status,
              creatorRole: resolveCreatorRole(members, g.created_by),
            })
            const creatorMember =
              isFamilyMode && !isMember && g.created_by
                ? members.find((m) => m.user_id === g.created_by)
                : null

            return (
              <Card key={g.id} className="overflow-hidden flex flex-col">
                <div className="h-1.5 w-full" style={{ backgroundColor: g.color }} />
                <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-white shrink-0 mt-0.5"
                      style={{ backgroundColor: g.color }}
                    >
                      <TypeIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <CardTitle className="text-base truncate">{g.name}</CardTitle>
                        {creatorMember && (
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {(creatorMember.profiles?.full_name || 'Anggota').split(' ')[0]} ({creatorMember.role})
                          </Badge>
                        )}
                      </div>
                      <CardDescription className="text-xs flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span>{typeMeta.label}</span>
                        {g.linked_account && (
                          <>
                            <span>•</span>
                            <span>{g.linked_account.name}</span>
                          </>
                        )}
                      </CardDescription>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {g.status === 'completed' ? (
                      <Badge variant="success">Tercapai</Badge>
                    ) : (
                      <Badge variant={prioMeta.variant}>{prioMeta.label}</Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-base font-bold text-foreground">
                        {formatCurrencyIDR(g.allocated_amount)}
                      </span>
                      <span className="text-muted-foreground">
                        dari {formatCurrencyIDR(g.target_amount)} ({g.progress.progressPct}%)
                      </span>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${g.progress.barWidthPct}%`,
                          backgroundColor: g.status === 'completed' ? '#10B981' : g.color,
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {g.progress.isFullyFunded
                          ? 'Target dana sudah terpenuhi!'
                          : `Kurang ${formatCurrencyIDR(g.progress.remainingAmount)}`}
                      </span>
                      {g.target_date && (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            g.progress.isOverdue && g.status === 'active' ? 'text-destructive font-medium' : ''
                          }`}
                        >
                          <Calendar className="h-3 w-3" />
                          {formatDateID(g.target_date)}
                        </span>
                      )}
                    </div>

                    {g.status === 'active' &&
                      g.progress.recommendedMonthlySaving !== null &&
                      g.progress.recommendedMonthlySaving > 0 && (
                        <div className="p-2 rounded-lg bg-muted/50 text-[11px] text-muted-foreground">
                          Estimasi kontribusi:{' '}
                          <strong className="text-foreground">
                            {formatCurrencyIDR(g.progress.recommendedMonthlySaving)} / bulan
                          </strong>
                          {g.progress.monthsRemaining && g.progress.monthsRemaining > 0
                            ? ` (${g.progress.monthsRemaining} bulan tersisa)`
                            : ' (melewati tanggal target)'}
                        </div>
                      )}

                    {g.notes && <p className="text-xs text-muted-foreground italic">{g.notes}</p>}
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {g.status === 'active' && canEditOrDelete && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAllocatePanel(g, 'allocate')}
                            className="h-7 px-2.5 text-xs gap-1"
                          >
                            <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-500" />
                            Alokasi
                          </Button>
                          {g.goal_type === 'purchase' && manageableAccounts.length > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openRealizePanel(g)}
                              className="h-7 px-2.5 text-xs gap-1"
                            >
                              <ShoppingBag className="h-3.5 w-3.5 text-primary" />
                              Beli
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => handleCompleteGoal(g)}
                              className="h-7 px-2.5 text-xs gap-1"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                              Selesai
                            </Button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleHistory(g.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Riwayat Alokasi"
                      >
                        <History className="h-3.5 w-3.5" />
                        Riwayat
                      </button>
                    </div>

                    {canEditOrDelete ? (
                      <div className="flex items-center gap-1">
                        {g.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => openEditGoal(g)}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Edit Target"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteGoal(g)}
                          className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                          title="Hapus Target"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : !isFamilyArchived && activeRole === 'admin' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60"
                        title="Admin hanya dapat melihat target milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Owner (Hanya Lihat)
                      </span>
                    ) : null}
                  </div>

                  {/* Expandable Allocation History */}
                  {expandedGoalId === g.id && (
                    <div className="mt-2 pt-2 border-t border-border/50 space-y-1.5">
                      <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                        Riwayat Alokasi Perencanaan
                      </p>
                      {loadingHistory ? (
                        <p className="text-xs text-muted-foreground">Memuat...</p>
                      ) : allocHistory.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Belum ada catatan alokasi.</p>
                      ) : (
                        <div className="space-y-1 max-h-36 overflow-y-auto">
                          {allocHistory.map((row) => (
                            <div
                              key={row.id}
                              className="flex items-center justify-between text-xs py-1 px-2 rounded bg-muted/40"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {row.direction === 'allocate' ? (
                                  <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <ArrowDownCircle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                                )}
                                <span className="truncate">
                                  {formatDateID(row.allocation_date)}
                                  {row.notes ? ` • ${row.notes}` : ''}
                                </span>
                              </div>
                              <span
                                className={`font-mono font-semibold shrink-0 ${
                                  row.direction === 'allocate'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {row.direction === 'allocate' ? '+' : '-'}
                                {formatCurrencyIDR(row.amount)}
                              </span>
                            </div>
                          ))}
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
        open={!!completingGoal}
        onClose={() => setCompletingGoal(null)}
        onConfirm={executeCompleteGoal}
        title="Tandai Target Tercapai?"
        description={
          completingGoal ? (
            <>
              Tandai target <strong>{completingGoal.name}</strong> sebagai Tercapai tanpa membuat
              transaksi pengeluaran? (Cocok untuk Dana Darurat atau Tabungan yang uangnya tetap di
              rekening.)
            </>
          ) : null
        }
        confirmLabel="Ya, Tandai Tercapai"
        cancelLabel="Batal"
        variant="primary"
        busy={busy}
        busyLabel="Memproses..."
      />

      <ConfirmModal
        open={!!deletingGoal}
        onClose={() => setDeletingGoal(null)}
        onConfirm={executeDeleteGoal}
        title="Hapus Target & Wishlist?"
        description={
          deletingGoal ? (
            <>
              Hapus target <strong>{deletingGoal.name}</strong> beserta riwayat alokasi
              perencanaannya?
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
