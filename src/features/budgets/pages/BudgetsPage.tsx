import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  budgetService,
  type BudgetWithProgress,
  type UnbudgetedCategorySpend,
} from '@/services/budget.service'
import {
  getPreviousMonthString,
  summarizeBudgets,
  type BudgetHealthStatus,
} from '@/lib/budgets/math'
import { canMutateTransaction, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { getTodayJakartaString } from '@/lib/formatters/date'
import {
  PieChart,
  PlusCircle,
  Copy,
  Pencil,
  Trash2,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
  ShieldCheck,
  Lock,
} from 'lucide-react'

const STATUS_STYLE: Record<
  BudgetHealthStatus,
  { label: string; badgeVariant: 'success' | 'warning' | 'destructive'; barColor: string }
> = {
  safe: {
    label: 'Aman',
    badgeVariant: 'success',
    barColor: 'bg-emerald-500',
  },
  warning: {
    label: 'Waspada',
    badgeVariant: 'warning',
    barColor: 'bg-amber-500',
  },
  reached: {
    label: '100% Terpenuhi',
    badgeVariant: 'warning',
    barColor: 'bg-orange-500',
  },
  exceeded: {
    label: 'Melebihi Batas',
    badgeVariant: 'destructive',
    barColor: 'bg-rose-500',
  },
}

function formatMonthLabelID(periodMonth: string): string {
  const [y, m] = periodMonth.split('-').map(Number)
  if (!y || !m) return periodMonth
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
    new Date(y, m - 1, 1)
  )
}

export function BudgetsPage() {
  const { user } = useAuth()
  const { activeFamily, activeRole, members, categories } = useFamily()

  const currentMonth = getTodayJakartaString().slice(0, 7)
  const [periodMonth, setPeriodMonth] = useState(currentMonth)
  const [budgets, setBudgets] = useState<BudgetWithProgress[]>([])
  const [unbudgeted, setUnbudgeted] = useState<UnbudgetedCategorySpend[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Form state (create / edit)
  const [formOpen, setFormOpen] = useState(false)
  const [editingBudget, setEditingBudget] = useState<BudgetWithProgress | null>(null)
  const [categoryId, setCategoryId] = useState('')
  const [limitText, setLimitText] = useState('')
  const [thresholdPct, setThresholdPct] = useState(80)
  const [notes, setNotes] = useState('')
  const [deletingBudget, setDeletingBudget] = useState<BudgetWithProgress | null>(null)
  const [copyConfirmOpen, setCopyConfirmOpen] = useState(false)

  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isMember = isFamilyMode && activeRole === 'member'
  const canCreate = !!activeFamily && !isFamilyArchived

  const canManageBudget = useCallback(
    (b: BudgetWithProgress) =>
      canMutateTransaction({
        role: activeRole,
        currentUserId: user?.id,
        createdBy: b.created_by,
        familyStatus: activeFamily?.lifecycle_status,
        creatorRole: resolveCreatorRole(members, b.created_by),
      }),
    [activeRole, user?.id, activeFamily?.lifecycle_status, members]
  )

  const getCreatorBadge = useCallback(
    (createdBy: string | null) => {
      if (!isFamilyMode || isMember || !createdBy) return null
      const found = members.find((m) => m.user_id === createdBy)
      if (!found) return null
      return `${(found.profiles?.full_name || 'Anggota').split(' ')[0]} (${found.role})`
    },
    [isFamilyMode, isMember, members]
  )

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' && !c.is_archived),
    [categories]
  )

  const loadSnapshot = useCallback(async () => {
    if (!activeFamily) {
      setBudgets([])
      setUnbudgeted([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const snap = await budgetService.getMonthlySnapshot(activeFamily.id, periodMonth)
      setBudgets(snap.budgets)
      setUnbudgeted(snap.unbudgetedSpending)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memuat anggaran. Pastikan Migrasi 10 & 11 sudah dijalankan di Supabase.',
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily, periodMonth])

  useEffect(() => {
    loadSnapshot()
  }, [loadSnapshot])

  const summary = useMemo(
    () => summarizeBudgets(budgets.map((b) => b.progress)),
    [budgets]
  )

  const openCreateForm = (preselectedCategoryId?: string) => {
    setEditingBudget(null)
    const budgetedIds = new Set(budgets.map((b) => b.category_id))
    const fallbackCat =
      preselectedCategoryId ||
      expenseCategories.find((c) => !budgetedIds.has(c.id))?.id ||
      expenseCategories[0]?.id ||
      ''
    setCategoryId(fallbackCat)
    setLimitText('')
    setThresholdPct(80)
    setNotes('')
    setFormOpen(true)
  }

  const openEditForm = (b: BudgetWithProgress) => {
    setEditingBudget(b)
    setCategoryId(b.category_id)
    setLimitText(Number(b.limit_amount).toLocaleString('id-ID'))
    setThresholdPct(b.alert_threshold_pct)
    setNotes(b.notes || '')
    setFormOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    const limitAmount = parseCurrencyInput(limitText)
    if (limitAmount <= 0) {
      setFeedback({ type: 'error', text: 'Batas anggaran harus lebih besar dari Rp 0.' })
      return
    }

    setBusy(true)
    setFeedback(null)
    try {
      if (editingBudget) {
        await budgetService.updateBudget({
          budgetId: editingBudget.id,
          limitAmount,
          alertThresholdPct: thresholdPct,
          notes,
        })
        setFeedback({ type: 'success', text: 'Batas anggaran berhasil diperbarui.' })
      } else {
        await budgetService.upsertBudget({
          familyId: activeFamily.id,
          categoryId,
          periodMonth,
          limitAmount,
          alertThresholdPct: thresholdPct,
          notes,
        })
        setFeedback({ type: 'success', text: 'Anggaran kategori berhasil disimpan.' })
      }
      setFormOpen(false)
      setEditingBudget(null)
      await loadSnapshot()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan anggaran.' })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = (b: BudgetWithProgress) => {
    setDeletingBudget(b)
  }

  const executeDeleteBudget = async () => {
    if (!deletingBudget) return
    setBusy(true)
    setFeedback(null)
    try {
      await budgetService.deleteBudget(deletingBudget.id)
      setDeletingBudget(null)
      await loadSnapshot()
      setFeedback({ type: 'success', text: 'Anggaran berhasil dihapus.' })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menghapus anggaran.' })
    } finally {
      setBusy(false)
    }
  }

  const handleCopyPreviousMonth = () => {
    if (!activeFamily) return
    setCopyConfirmOpen(true)
  }

  const executeCopyPreviousMonth = async () => {
    if (!activeFamily) return
    const prevMonth = getPreviousMonthString(periodMonth)
    setBusy(true)
    setFeedback(null)
    try {
      const res = await budgetService.copyBudgetsFromMonth(activeFamily.id, prevMonth, periodMonth)
      setCopyConfirmOpen(false)
      await loadSnapshot()
      if (res.copied_count > 0) {
        setFeedback({
          type: 'success',
          text: `${res.copied_count} anggaran berhasil disalin dari ${formatMonthLabelID(prevMonth)}.`,
        })
      } else {
        setFeedback({
          type: 'error',
          text: `Tidak ada anggaran baru yang disalin dari ${formatMonthLabelID(prevMonth)} (mungkin kosong atau semua kategori sudah diatur).`,
        })
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyalin anggaran.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Anggaran &amp; Batas Kategori</h2>
          <p className="text-sm text-muted-foreground">
            Kendalikan pengeluaran bulanan <strong>{activeFamily?.name}</strong> dengan peringatan ambang batas (80%, 100%, &gt;100%).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value || currentMonth)}
            className="px-3 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
            aria-label="Pilih periode bulan anggaran"
          />
          {canCreate && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={handleCopyPreviousMonth}
                className="gap-1.5"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Bulan Lalu
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={expenseCategories.length === 0}
                onClick={() => openCreateForm()}
                className="gap-1.5"
              >
                <PlusCircle className="h-4 w-4" />
                Buat Anggaran
              </Button>
            </>
          )}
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

      {/* Summary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Anggaran ({formatMonthLabelID(periodMonth)})</CardDescription>
            <CardTitle className="text-xl font-bold">{formatCurrencyIDR(summary.totalLimit)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">{budgets.length} kategori terpantau</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Terpakai</CardDescription>
            <CardTitle className="text-xl font-bold text-rose-600 dark:text-rose-400">
              {formatCurrencyIDR(summary.totalSpent)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">{summary.overallUsagePct}% dari total anggaran</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Sisa Anggaran</CardDescription>
            <CardTitle
              className={`text-xl font-bold ${
                summary.totalRemaining < 0
                  ? 'text-destructive'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatCurrencyIDR(summary.totalRemaining)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary.totalRemaining < 0 ? 'Melebihi total anggaran' : 'Tersisa untuk bulan ini'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Kesehatan Anggaran</CardDescription>
            <CardTitle className="text-base font-bold flex flex-wrap items-center gap-1.5 pt-1">
              <Badge variant="success">{summary.safeCount} Aman</Badge>
              {(summary.warningCount + summary.reachedCount) > 0 && (
                <Badge variant="warning">{summary.warningCount + summary.reachedCount} Waspada</Badge>
              )}
              {summary.exceededCount > 0 && (
                <Badge variant="destructive">{summary.exceededCount} Lebih</Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Hanya menghitung transaksi Expense
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Create / Edit Budget Floating Modal */}
      <Modal
        open={formOpen && (editingBudget ? canManageBudget(editingBudget) : canCreate)}
        onClose={() => {
          setFormOpen(false)
          setEditingBudget(null)
        }}
        disableClose={busy}
        ariaLabel={editingBudget ? `Edit Anggaran ${editingBudget.category?.name}` : 'Atur Anggaran'}
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {editingBudget
                  ? `Edit Anggaran: ${editingBudget.category?.name}`
                  : `Atur Anggaran — ${formatMonthLabelID(periodMonth)}`}
              </CardTitle>
              <CardDescription>
                Anggaran berlaku khusus untuk kategori pengeluaran (Expense). Transfer dan pemasukan tidak mengurangi anggaran.
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setFormOpen(false)
                setEditingBudget(null)
              }}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
              {!editingBudget && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Kategori Pengeluaran *</label>
                  <select
                    required
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                  >
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Batas Maksimal (IDR) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={limitText}
                  onChange={(e) => {
                    const num = parseCurrencyInput(e.target.value)
                    setLimitText(num ? num.toLocaleString('id-ID') : '')
                  }}
                  placeholder="Contoh: 2.000.000"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {formatCurrencyIDR(parseCurrencyInput(limitText))}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Ambang Peringatan Waspada (%)</label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  required
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
                <p className="text-[11px] text-muted-foreground">Default: 80% (rentang 50% – 100%)</p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Catatan (Opsional)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Termasuk makan siang kerja & jajan akhir pekan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setFormOpen(false)
                    setEditingBudget(null)
                  }}
                >
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Menyimpan...' : editingBudget ? 'Simpan Perubahan' : 'Simpan Anggaran'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Budgets List */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Memuat data anggaran...</span>
        </div>
      ) : budgets.length === 0 ? (
        <Card className="text-center py-12 border-dashed">
          <CardContent className="space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <PieChart className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                Belum Ada Anggaran pada {formatMonthLabelID(periodMonth)}
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {canCreate
                  ? 'Tetapkan batas pengeluaran per kategori atau salin anggaran dari bulan sebelumnya untuk mulai memantau progres.'
                  : 'Ruang ini sedang diarsipkan (mode baca saja).'}
              </p>
            </div>
            {canCreate && (
              <div className="flex justify-center gap-2 pt-1">
                <Button variant="primary" onClick={() => openCreateForm()} className="gap-1.5">
                  <PlusCircle className="h-4 w-4" />
                  Buat Anggaran Pertama
                </Button>
                <Button variant="outline" onClick={handleCopyPreviousMonth} className="gap-1.5">
                  <Copy className="h-4 w-4" />
                  Salin Bulan Lalu
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {budgets.map((b) => {
            const style = STATUS_STYLE[b.progress.status]
            const isOver = b.progress.remainingAmount < 0
            const allowed = canManageBudget(b)
            const creatorLabel = getCreatorBadge(b.created_by)

            return (
              <Card key={b.id} className="overflow-hidden">
                <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3.5 w-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: b.category?.color || '#64748B' }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <CardTitle className="text-base truncate">
                          {b.category?.name || 'Kategori'}
                        </CardTitle>
                        {creatorLabel && (
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {creatorLabel}
                          </Badge>
                        )}
                      </div>
                      {b.notes && (
                        <CardDescription className="text-xs truncate">{b.notes}</CardDescription>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant={style.badgeVariant}>{style.label}</Badge>
                    {allowed ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(b)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                          title="Edit Anggaran"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDelete(b)}
                          className="p-1 rounded hover:bg-destructive/10 text-destructive"
                          title="Hapus Anggaran"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : !isFamilyArchived && activeRole === 'admin' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60"
                        title="Admin hanya dapat melihat anggaran milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Owner
                      </span>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-foreground">
                        {formatCurrencyIDR(b.progress.spentAmount)}
                      </span>
                      <span className="text-muted-foreground">
                        dari {formatCurrencyIDR(b.progress.limitAmount)} ({b.progress.usagePct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${style.barColor}`}
                        style={{ width: `${b.progress.barWidthPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/50">
                    <span className="text-muted-foreground">
                      Peringatan: ≥{b.alert_threshold_pct}%
                    </span>
                    <span
                      className={`font-semibold ${
                        isOver ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {isOver
                        ? `Lebih ${formatCurrencyIDR(Math.abs(b.progress.remainingAmount))}`
                        : `Sisa ${formatCurrencyIDR(b.progress.remainingAmount)}`}
                    </span>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Unbudgeted Spending Section */}
      {!loading && unbudgeted.length > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/[0.03]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Pengeluaran Tanpa Batas Anggaran ({formatMonthLabelID(periodMonth)})
            </CardTitle>
            <CardDescription>
              Kategori berikut memiliki pengeluaran bulan ini namun belum memiliki batas anggaran.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {unbudgeted.map((u) => (
              <div key={u.categoryId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: u.categoryColor }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{u.categoryName}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {u.transactionCount} transaksi • Terpakai {formatCurrencyIDR(u.spentAmount)}
                    </p>
                  </div>
                </div>
                {canCreate && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openCreateForm(u.categoryId)}
                    className="shrink-0 text-xs"
                  >
                    Atur Batas
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <ConfirmModal
        open={!!deletingBudget}
        onClose={() => setDeletingBudget(null)}
        onConfirm={executeDeleteBudget}
        title="Hapus Anggaran?"
        description={
          deletingBudget ? (
            <>
              Hapus anggaran kategori <strong>{deletingBudget.category?.name || 'ini'}</strong>{' '}
              untuk periode <strong>{formatMonthLabelID(periodMonth)}</strong>?
            </>
          ) : null
        }
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        variant="destructive"
        busy={busy}
        busyLabel="Menghapus..."
      />

      <ConfirmModal
        open={copyConfirmOpen}
        onClose={() => setCopyConfirmOpen(false)}
        onConfirm={executeCopyPreviousMonth}
        title="Salin Anggaran Bulan Lalu?"
        description={
          <>
            Salin seluruh anggaran dari{' '}
            <strong>{formatMonthLabelID(getPreviousMonthString(periodMonth))}</strong> ke{' '}
            <strong>{formatMonthLabelID(periodMonth)}</strong>? Kategori yang sudah ada tidak akan
            ditimpa.
          </>
        }
        confirmLabel="Ya, Salin"
        cancelLabel="Batal"
        variant="primary"
        busy={busy}
        busyLabel="Menyalin..."
      />
    </div>
  )
}
