import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import {
  billsService,
  type BillWithEvaluation,
  type BillPaymentWithAccount,
} from '@/services/bills.service'
import { ledgerService, type Account } from '@/services/ledger.service'
import { summarizeBills, type BillReminderWindow } from '@/lib/bills/math'
import { canMutateTransaction, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { formatDateID, getTodayJakartaString } from '@/lib/formatters/date'
import type { BillFrequency } from '@/types/database.types'
import {
  CalendarClock,
  PlusCircle,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  History,
  Repeat,
  Loader2,
  X,
  Calendar,
  Lock,
  Search,
} from 'lucide-react'

const FREQUENCY_LABEL: Record<BillFrequency, string> = {
  once: 'Sekali Bayar',
  monthly: 'Bulanan',
  quarterly: 'Per 3 Bulan',
  yearly: 'Tahunan',
}

function getReminderBadge(
  window: BillReminderWindow,
  daysUntilDue: number
): { label: string; variant: 'success' | 'warning' | 'destructive' | 'outline' } {
  switch (window) {
    case 'paid':
      return { label: 'Lunas', variant: 'success' }
    case 'overdue':
      return { label: `Terlambat ${Math.abs(daysUntilDue)} hari`, variant: 'destructive' }
    case 'due_today':
      return { label: 'Hari H (Hari Ini)', variant: 'destructive' }
    case 'h_minus_1':
      return { label: 'H-1 (Besok)', variant: 'destructive' }
    case 'h_minus_3':
      return { label: `H-${daysUntilDue} (≤ H-3)`, variant: 'warning' }
    case 'h_minus_7':
      return { label: `H-${daysUntilDue} (≤ H-7)`, variant: 'warning' }
    default:
      return { label: `${daysUntilDue} hari lagi`, variant: 'outline' }
  }
}

export function BillsPage() {
  const { user } = useAuth()
  const { activeFamily, activeRole, members, categories } = useFamily()
  const todayStr = getTodayJakartaString()

  const [bills, setBills] = useState<BillWithEvaluation[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [filterTab, setFilterTab] = useState<'unpaid' | 'urgent' | 'paid' | 'all'>('unpaid')
  const [searchQuery, setSearchQuery] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Active Form: 'none' | 'bill' | 'pay'
  const [activePanel, setActivePanel] = useState<'none' | 'bill' | 'pay'>('none')
  const [selectedBill, setSelectedBill] = useState<BillWithEvaluation | null>(null)
  const [deletingBill, setDeletingBill] = useState<BillWithEvaluation | null>(null)

  // Bill Create/Edit Form State
  const [name, setName] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [amountText, setAmountText] = useState('')
  const [dueDate, setDueDate] = useState(todayStr)
  const [frequency, setFrequency] = useState<BillFrequency>('monthly')
  const [autoGenerateNext, setAutoGenerateNext] = useState(true)
  const [defaultAccountId, setDefaultAccountId] = useState('')
  const [notes, setNotes] = useState('')

  // Pay Bill Form State
  const [payAccountId, setPayAccountId] = useState('')
  const [payAmountText, setPayAmountText] = useState('')
  const [payDate, setPayDate] = useState(todayStr)
  const [payNotes, setPayNotes] = useState('')

  // Payment History Drawer
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null)
  const [payments, setPayments] = useState<BillPaymentWithAccount[]>([])
  const [loadingPayments, setLoadingPayments] = useState(false)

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
      setBills([])
      setAccounts([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const [billsData, accData] = await Promise.all([
        billsService.getBills(activeFamily.id),
        ledgerService.getAccounts(activeFamily.id, false),
      ])
      setBills(billsData)
      setAccounts(accData)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memuat tagihan. Pastikan Migrasi 14 & 15 sudah dijalankan di Supabase.',
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily])

  useEffect(() => {
    loadData()
  }, [loadData])

  const summary = useMemo(() => summarizeBills(bills), [bills])

  const visibleBills = useMemo(() => {
    const byTab = (() => {
      if (filterTab === 'unpaid') return bills.filter((b) => b.status !== 'paid')
      if (filterTab === 'urgent') return bills.filter((b) => b.evaluation.isUrgent)
      if (filterTab === 'paid') return bills.filter((b) => b.status === 'paid')
      return bills
    })()

    const q = searchQuery.trim().toLowerCase()
    if (!q) return byTab
    return byTab.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.notes && b.notes.toLowerCase().includes(q)) ||
        (b.category?.name && b.category.name.toLowerCase().includes(q))
    )
  }, [bills, filterTab, searchQuery])

  const openCreateBill = () => {
    setSelectedBill(null)
    setName('')
    const defaultCat =
      expenseCategories.find((c) => c.name.toLowerCase().includes('tagihan'))?.id ||
      expenseCategories[0]?.id ||
      ''
    setCategoryId(defaultCat)
    setAmountText('')
    setDueDate(todayStr)
    setFrequency('monthly')
    setAutoGenerateNext(true)
    setDefaultAccountId(manageableAccounts[0]?.id || '')
    setNotes('')
    setActivePanel('bill')
  }

  const openEditBill = (b: BillWithEvaluation) => {
    setSelectedBill(b)
    setName(b.name)
    setCategoryId(b.category_id)
    setAmountText(Number(b.amount).toLocaleString('id-ID'))
    setDueDate(b.due_date)
    setFrequency(b.frequency)
    setAutoGenerateNext(b.auto_generate_next)
    setDefaultAccountId(b.default_account_id || '')
    setNotes(b.notes || '')
    setActivePanel('bill')
  }

  const openPayPanel = (b: BillWithEvaluation) => {
    setSelectedBill(b)
    const preferredAccount =
      b.default_account_id && manageableAccounts.some((a) => a.id === b.default_account_id)
        ? b.default_account_id
        : manageableAccounts[0]?.id || ''
    setPayAccountId(preferredAccount)
    setPayAmountText(Number(b.evaluation.remainingAmount).toLocaleString('id-ID'))
    setPayDate(todayStr)
    setPayNotes('')
    setActivePanel('pay')
  }

  const togglePayments = async (billId: string) => {
    if (!activeFamily) return
    if (expandedBillId === billId) {
      setExpandedBillId(null)
      setPayments([])
      return
    }
    setExpandedBillId(billId)
    setLoadingPayments(true)
    try {
      const rows = await billsService.getBillPayments(activeFamily.id, billId)
      setPayments(rows)
    } catch (err) {
      console.error('Failed to load bill payments:', err)
    } finally {
      setLoadingPayments(false)
    }
  }

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    const amount = parseCurrencyInput(amountText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal tagihan harus lebih dari Rp 0.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      if (selectedBill) {
        await billsService.updateBill({
          billId: selectedBill.id,
          name,
          categoryId,
          amount,
          dueDate,
          frequency,
          autoGenerateNext,
          defaultAccountId: defaultAccountId || null,
          notes,
        })
        setFeedback({ type: 'success', text: `Tagihan "${name}" berhasil diperbarui.` })
      } else {
        await billsService.createBill({
          familyId: activeFamily.id,
          name,
          categoryId,
          amount,
          dueDate,
          frequency,
          autoGenerateNext,
          defaultAccountId: defaultAccountId || null,
          notes,
        })
        setFeedback({ type: 'success', text: `Tagihan "${name}" berhasil dijadwalkan.` })
      }
      setActivePanel('none')
      setSelectedBill(null)
      await loadData()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan tagihan.' })
    } finally {
      setBusy(false)
    }
  }

  const handlePayBill = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedBill) return
    const amount = parseCurrencyInput(payAmountText)
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Nominal pembayaran harus lebih dari Rp 0.' })
      return
    }
    if (amount > selectedBill.evaluation.remainingAmount) {
      setFeedback({
        type: 'error',
        text: `Nominal melebihi sisa tagihan (${formatCurrencyIDR(selectedBill.evaluation.remainingAmount)}).`,
      })
      return
    }

    setBusy(true)
    setFeedback(null)
    try {
      const res = await billsService.payBill({
        billId: selectedBill.id,
        accountId: payAccountId,
        amount,
        paymentDate: payDate,
        notes: payNotes,
      })
      setActivePanel('none')
      setSelectedBill(null)
      await loadData()
      const nextNote = res.next_bill_id
        ? ' Tagihan siklus berikutnya juga telah dibuat otomatis.'
        : ''
      setFeedback({
        type: 'success',
        text: `Pembayaran ${formatCurrencyIDR(amount)} berhasil dicatat sebagai pengeluaran & saldo akun telah disesuaikan.${nextNote}`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal memproses pembayaran tagihan.' })
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteBill = (b: BillWithEvaluation) => {
    setDeletingBill(b)
  }

  const executeDeleteBill = async () => {
    if (!deletingBill) return
    setBusy(true)
    setFeedback(null)
    try {
      await billsService.deleteBill(deletingBill.id)
      const deletedName = deletingBill.name
      setDeletingBill(null)
      await loadData()
      setFeedback({ type: 'success', text: `Tagihan "${deletedName}" berhasil dihapus.` })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menghapus tagihan.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Tagihan &amp; Pengingat</h2>
          <p className="text-sm text-muted-foreground">
            Jadwal tagihan berkala <strong>{activeFamily?.name}</strong> dengan pengingat H-7, H-3, H-1, Hari H, serta pelunasan parsial/penuh atomik.
          </p>
        </div>

        {canCreate && (
          <Button variant="primary" size="sm" onClick={openCreateBill} className="gap-2 self-start sm:self-auto">
            <PlusCircle className="h-4 w-4" />
            Tambah Tagihan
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

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Sisa Belum Dibayar</CardDescription>
            <CardTitle className="text-xl font-bold text-rose-600 dark:text-rose-400">
              {formatCurrencyIDR(summary.totalRemainingPayable)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary.unpaidCount + summary.partiallyPaidCount} tagihan aktif
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Jatuh Tempo Segera (≤ H-7)</CardDescription>
            <CardTitle className="text-xl font-bold text-amber-600 dark:text-amber-400">
              {summary.urgentCount} Tagihan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary.overdueCount > 0
                ? `${summary.overdueCount} di antaranya sudah terlambat`
                : 'Tidak ada tagihan terlambat'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Sudah Lunas</CardDescription>
            <CardTitle className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.paidCount} Tagihan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary.partiallyPaidCount} dibayar sebagian
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Terbayar</CardDescription>
            <CardTitle className="text-xl font-bold">{formatCurrencyIDR(summary.totalPaid)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Tercatat otomatis di buku besar</p>
          </CardContent>
        </Card>
      </div>

      {/* Form 1: Create / Edit Bill (Floating Modal) */}
      <Modal
        open={activePanel === 'bill' && canCreate}
        onClose={() => {
          setActivePanel('none')
          setSelectedBill(null)
        }}
        disableClose={busy}
        ariaLabel={selectedBill ? `Edit Tagihan ${selectedBill.name}` : 'Jadwalkan Tagihan Baru'}
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {selectedBill ? `Edit Tagihan: ${selectedBill.name}` : 'Jadwalkan Tagihan Baru'}
              </CardTitle>
              <CardDescription>
                Tagihan berkala otomatis membuat jadwal periode berikutnya saat dilunasi penuh.
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setActivePanel('none')
                setSelectedBill(null)
              }}
              aria-label="Tutup"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveBill} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nama Tagihan *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Listrik PLN, WiFi IndiHome, Sewa Rumah"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nominal Tagihan (IDR) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={amountText}
                  onChange={(e) => {
                    const num = parseCurrencyInput(e.target.value)
                    setAmountText(num ? num.toLocaleString('id-ID') : '')
                  }}
                  placeholder="Contoh: 450.000"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Tanggal Jatuh Tempo *</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Frekuensi *</label>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as BillFrequency)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="monthly">Bulanan</option>
                  <option value="quarterly">Per 3 Bulan</option>
                  <option value="yearly">Tahunan</option>
                  <option value="once">Sekali Bayar</option>
                </select>
              </div>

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

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Akun Pembayaran Default (Opsional)</label>
                <select
                  value={defaultAccountId}
                  onChange={(e) => setDefaultAccountId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                >
                  <option value="">-- Pilih saat bayar --</option>
                  {manageableAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatCurrencyIDR(a.current_balance)})
                    </option>
                  ))}
                </select>
              </div>

              {frequency !== 'once' && (
                <div className="sm:col-span-2 flex items-center gap-2">
                  <input
                    id="bill-autogen"
                    type="checkbox"
                    checked={autoGenerateNext}
                    onChange={(e) => setAutoGenerateNext(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <label htmlFor="bill-autogen" className="text-xs text-foreground">
                    Otomatis buat jadwal tagihan siklus berikutnya saat tagihan ini lunas penuh
                  </label>
                </div>
              )}

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Catatan (Opsional)</label>
                <input
                  type="text"
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Nomor pelanggan PLN / virtual account"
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
                    setSelectedBill(null)
                  }}
                >
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Menyimpan...' : selectedBill ? 'Simpan Perubahan' : 'Jadwalkan Tagihan'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Form 2: Atomic Pay Bill (Floating Modal) */}
      <Modal
        open={activePanel === 'pay' && !!selectedBill && canCreate}
        onClose={() => {
          setActivePanel('none')
          setSelectedBill(null)
        }}
        disableClose={busy}
        ariaLabel={selectedBill ? `Bayar Tagihan ${selectedBill.name}` : 'Bayar Tagihan'}
      >
        {selectedBill && (
          <Card className="border-emerald-500/50 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">Bayar Tagihan: {selectedBill.name}</CardTitle>
                <CardDescription>
                  Sisa tagihan: <strong>{formatCurrencyIDR(selectedBill.evaluation.remainingAmount)}</strong>. Pembayaran atomik memotong saldo akun &amp; mencatat pengeluaran riil.
                </CardDescription>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setActivePanel('none')
                  setSelectedBill(null)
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
                  Anda memerlukan minimal 1 akun aktif yang dapat Anda kelola untuk membayar tagihan.
                </p>
              ) : (
                <form onSubmit={handlePayBill} className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Bayar dari Akun *</label>
                    <select
                      required
                      value={payAccountId}
                      onChange={(e) => setPayAccountId(e.target.value)}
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
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Nominal Bayar (IDR) *</label>
                      <button
                        type="button"
                        onClick={() =>
                          setPayAmountText(
                            Number(selectedBill.evaluation.remainingAmount).toLocaleString('id-ID')
                          )
                        }
                        className="text-[11px] text-primary hover:underline font-medium"
                      >
                        Isi Penuh
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={payAmountText}
                      onChange={(e) => {
                        const num = parseCurrencyInput(e.target.value)
                        setPayAmountText(num ? num.toLocaleString('id-ID') : '')
                      }}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground font-mono"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Bisa bayar sebagian (parsial) atau penuh ({formatCurrencyIDR(selectedBill.evaluation.remainingAmount)})
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Tanggal Pembayaran *</label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Catatan Pembayaran (Opsional)</label>
                    <input
                      type="text"
                      maxLength={300}
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder="Contoh: Transfer via m-BCA / lunas tahap 1"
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
                        setSelectedBill(null)
                      }}
                    >
                      Batal
                    </Button>
                    <Button type="submit" variant="primary" disabled={busy}>
                      {busy ? 'Memproses...' : 'Konfirmasi Pembayaran'}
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
          {(
            [
              { key: 'unpaid', label: `Belum Lunas (${summary.unpaidCount + summary.partiallyPaidCount})` },
              { key: 'urgent', label: `Mendesak ≤ H-7 (${summary.urgentCount})` },
              { key: 'paid', label: `Lunas (${summary.paidCount})` },
              { key: 'all', label: `Semua (${bills.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterTab(tab.key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                filterTab === tab.key
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama tagihan, kategori, catatan..."
            aria-label="Cari tagihan"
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

      {/* Bills List */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Memuat daftar tagihan...</span>
        </div>
      ) : visibleBills.length === 0 ? (
        <Card className="text-center py-12 border-dashed">
          <CardContent className="space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <CalendarClock className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                {searchQuery.trim()
                  ? `Tidak Ada Tagihan untuk "${searchQuery.trim()}"`
                  : 'Tidak Ada Tagihan pada Tab Ini'}
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {searchQuery.trim()
                  ? 'Coba kata kunci lain atau hapus pencarian untuk melihat semua tagihan.'
                  : 'Jadwalkan tagihan rutin keluarga (listrik, internet, sewa, asuransi) agar selalu terpantau sebelum jatuh tempo.'}
              </p>
            </div>
            {searchQuery.trim() ? (
              <Button variant="outline" onClick={() => setSearchQuery('')}>
                Reset Pencarian
              </Button>
            ) : canCreate && filterTab !== 'paid' && (
              <Button variant="primary" onClick={openCreateBill} className="gap-2">
                <PlusCircle className="h-4 w-4" />
                Tambah Tagihan Pertama
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleBills.map((b) => {
            const reminder = getReminderBadge(b.evaluation.reminderWindow, b.evaluation.daysUntilDue)
            const creatorRole = resolveCreatorRole(members, b.created_by)
            const canEditOrDelete = canMutateTransaction({
              role: activeRole,
              currentUserId: user?.id,
              createdBy: b.created_by,
              familyStatus: activeFamily?.lifecycle_status,
              creatorRole,
            })
            const creatorMember =
              isFamilyMode && !isMember && b.created_by
                ? members.find((m) => m.user_id === b.created_by)
                : null

            return (
              <Card key={b.id} className="overflow-hidden">
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground truncate">{b.name}</h3>
                        <Badge variant={reminder.variant}>{reminder.label}</Badge>
                        {b.status === 'partially_paid' && (
                          <Badge variant="warning">Dibayar Sebagian</Badge>
                        )}
                        {creatorMember && (
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {(creatorMember.profiles?.full_name || 'Anggota').split(' ')[0]} ({creatorMember.role})
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          Jatuh tempo: <strong>{formatDateID(b.due_date)}</strong>
                        </span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <Repeat className="h-3.5 w-3.5" />
                          {FREQUENCY_LABEL[b.frequency]}
                        </span>
                        {b.category && (
                          <>
                            <span>•</span>
                            <span>{b.category.name}</span>
                          </>
                        )}
                      </div>

                      {b.notes && <p className="text-xs text-muted-foreground italic">{b.notes}</p>}
                    </div>

                    <div className="flex flex-col sm:items-end gap-1 shrink-0">
                      <span className="text-lg font-bold font-mono text-foreground">
                        {formatCurrencyIDR(b.amount)}
                      </span>
                      {b.status !== 'paid' && b.paid_amount > 0 && (
                        <span className="text-xs text-muted-foreground">
                          Sisa: <strong className="text-rose-600 dark:text-rose-400">{formatCurrencyIDR(b.evaluation.remainingAmount)}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Partial Payment Progress Bar */}
                  {b.paid_amount > 0 && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>Terbayar: {formatCurrencyIDR(b.paid_amount)}</span>
                        <span>{b.evaluation.paidPct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            b.status === 'paid' ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${b.evaluation.paidPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Action Bar */}
                  <div className="pt-2 border-t border-border/50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {b.status !== 'paid' && canEditOrDelete && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={manageableAccounts.length === 0}
                          onClick={() => openPayPanel(b)}
                          className="h-7 px-3 text-xs gap-1.5"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Bayar Tagihan
                        </Button>
                      )}

                      {b.paid_amount > 0 && (
                        <button
                          type="button"
                          onClick={() => togglePayments(b.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <History className="h-3.5 w-3.5" />
                          Riwayat Bayar
                        </button>
                      )}
                    </div>

                    {canEditOrDelete ? (
                      <div className="flex items-center gap-1">
                        {b.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => openEditBill(b)}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Edit Tagihan"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {b.paid_amount === 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteBill(b)}
                            className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                            title="Hapus Tagihan"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ) : !isFamilyArchived && activeRole === 'admin' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/60"
                        title="Admin hanya dapat melihat tagihan milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Owner (Hanya Lihat)
                      </span>
                    ) : null}
                  </div>

                  {/* Expandable Payment History */}
                  {expandedBillId === b.id && (
                    <div className="pt-2 border-t border-border/50 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Riwayat Pembayaran Tagihan
                      </p>
                      {loadingPayments ? (
                        <p className="text-xs text-muted-foreground">Memuat...</p>
                      ) : payments.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Belum ada catatan pembayaran.</p>
                      ) : (
                        <div className="space-y-1">
                          {payments.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded bg-muted/40"
                            >
                              <span>
                                {formatDateID(p.payment_date)} • {p.account?.name || 'Akun'}
                                {p.notes ? ` • ${p.notes}` : ''}
                              </span>
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                {formatCurrencyIDR(p.amount)}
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
        open={!!deletingBill}
        onClose={() => setDeletingBill(null)}
        onConfirm={executeDeleteBill}
        title="Hapus Tagihan?"
        description={
          deletingBill ? (
            <>
              Hapus jadwal tagihan <strong>{deletingBill.name}</strong>?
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
