import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import { ledgerService, type Account } from '@/services/ledger.service'
import { canMutateTransaction, computeTotalBalance, resolveCreatorRole } from '@/lib/ledger/math'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import type { AccountType } from '@/types/database.types'
import {
  Wallet,
  PlusCircle,
  Landmark,
  Smartphone,
  Banknote,
  TrendingUp,
  CreditCard,
  Pencil,
  Archive,
  RotateCcw,
  Trash2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
  Lock,
} from 'lucide-react'

const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  bank: { label: 'Rekening Bank', icon: Landmark },
  ewallet: { label: 'E-Wallet', icon: Smartphone },
  cash: { label: 'Uang Tunai', icon: Banknote },
  investment: { label: 'Investasi', icon: TrendingUp },
  other: { label: 'Lainnya', icon: CreditCard },
}

const PRESET_COLORS = [
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EF4444',
  '#14B8A6',
  '#EC4899',
  '#64748B',
]

function parseSignedCurrencyInput(value: string): number {
  const trimmed = value.trim()
  const isNegative = trimmed.startsWith('-')
  const clean = trimmed.replace(/[^0-9]/g, '')
  const abs = clean ? parseInt(clean, 10) : 0
  return isNegative && abs > 0 ? -abs : abs
}

function formatEditableNumber(num: number): string {
  if (num === 0) return '0'
  return num < 0 ? `-${Math.abs(num).toLocaleString('id-ID')}` : num.toLocaleString('id-ID')
}

export function AccountsPage() {
  const { user } = useAuth()
  const { activeFamily, activeRole, members } = useFamily()

  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Form panel state (create or edit)
  const [formOpen, setFormOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType>('bank')
  const [institution, setInstitution] = useState('')
  const [initialBalanceText, setInitialBalanceText] = useState('0')
  const [currentBalanceText, setCurrentBalanceText] = useState('0')
  const [color, setColor] = useState('#3B82F6')

  // Delete confirmation & impact state
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null)
  const [archivingAccount, setArchivingAccount] = useState<Account | null>(null)
  const [deleteUsage, setDeleteUsage] = useState<{
    transactionCount: number
    billPaymentCount: number
    debtSettlementCount: number
  } | null>(null)
  const [loadingUsage, setLoadingUsage] = useState(false)

  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isMember = isFamilyMode && activeRole === 'member'
  const canCreate = !!activeFamily && !isFamilyArchived

  const canManageAccount = useCallback(
    (acc: Account) =>
      canMutateTransaction({
        role: activeRole,
        currentUserId: user?.id,
        createdBy: acc.created_by,
        familyStatus: activeFamily?.lifecycle_status,
        creatorRole: resolveCreatorRole(members, acc.created_by),
      }),
    [activeRole, user?.id, activeFamily?.lifecycle_status, members]
  )

  const getAccountOwnerLabel = useCallback(
    (createdBy: string | null) => {
      if (!createdBy) return null
      const found = members.find((m) => m.user_id === createdBy)
      if (!found) return null
      return {
        name: found.profiles?.full_name || 'Anggota',
        role: found.role,
      }
    },
    [members]
  )

  const loadAccounts = useCallback(async () => {
    if (!activeFamily) {
      setAccounts([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const data = await ledgerService.getAccounts(activeFamily.id, showArchived)
      setAccounts(data)
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text:
          err?.message ||
          'Gagal memuat daftar akun. Pastikan Migrasi 08 & 09 sudah dijalankan di Supabase.',
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily, showArchived])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.is_archived), [accounts])
  const totalBalance = useMemo(
    () => computeTotalBalance(activeAccounts.map((a) => a.current_balance)),
    [activeAccounts]
  )

  const openCreateForm = () => {
    setDeletingAccount(null)
    setDeleteUsage(null)
    setEditingAccount(null)
    setName('')
    setType('bank')
    setInstitution('')
    setInitialBalanceText('0')
    setCurrentBalanceText('0')
    setColor('#3B82F6')
    setFormOpen(true)
  }

  const openEditForm = (acc: Account) => {
    setDeletingAccount(null)
    setDeleteUsage(null)
    setEditingAccount(acc)
    setName(acc.name)
    setType(acc.type)
    setInstitution(acc.institution || '')
    setInitialBalanceText(formatEditableNumber(acc.initial_balance))
    setCurrentBalanceText(formatEditableNumber(acc.current_balance))
    setColor(acc.color)
    setFormOpen(true)
  }

  const openDeleteConfirm = async (acc: Account) => {
    if (!activeFamily) return
    setFormOpen(false)
    setEditingAccount(null)
    setFeedback(null)
    setDeletingAccount(acc)
    setDeleteUsage(null)
    setLoadingUsage(true)
    try {
      const usage = await ledgerService.getAccountUsage(activeFamily.id, acc.id)
      setDeleteUsage(usage)
    } catch {
      setDeleteUsage({ transactionCount: 0, billPaymentCount: 0, debtSettlementCount: 0 })
    } finally {
      setLoadingUsage(false)
    }
  }

  const handleInitialBalanceChange = (raw: string) => {
    const num = parseCurrencyInput(raw)
    setInitialBalanceText(num ? num.toLocaleString('id-ID') : '0')
    if (editingAccount) {
      const delta = num - editingAccount.initial_balance
      const syncedCurrent = editingAccount.current_balance + delta
      setCurrentBalanceText(formatEditableNumber(syncedCurrent))
    }
  }

  const handleCurrentBalanceChange = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '-') {
      setCurrentBalanceText('-')
      return
    }
    const num = parseSignedCurrencyInput(raw)
    setCurrentBalanceText(formatEditableNumber(num))
    // Jika akun belum memiliki mutasi transaksi sama sekali dan nilai >= 0, sinkronkan saldo awal otomatis
    if (
      editingAccount &&
      editingAccount.current_balance === editingAccount.initial_balance &&
      num >= 0
    ) {
      setInitialBalanceText(num ? num.toLocaleString('id-ID') : '0')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily) return
    setBusy(true)
    setFeedback(null)

    try {
      if (editingAccount) {
        const parsedInitial = parseCurrencyInput(initialBalanceText)
        const parsedCurrent = parseSignedCurrencyInput(currentBalanceText)

        await ledgerService.updateAccount({
          accountId: editingAccount.id,
          name,
          type,
          institution,
          color,
          initialBalance: parsedInitial,
          currentBalance: parsedCurrent,
        })
        setFeedback({
          type: 'success',
          text: `Akun "${name}" berhasil diperbarui (Saldo Saat Ini: ${formatCurrencyIDR(parsedCurrent)}). Total saldo dan modul terkait telah tersinkronisasi.`,
        })
      } else {
        const parsedBalance = parseCurrencyInput(initialBalanceText)
        await ledgerService.createAccount({
          familyId: activeFamily.id,
          name,
          type,
          initialBalance: parsedBalance,
          institution,
          color,
        })
        setFeedback({ type: 'success', text: `Akun "${name}" berhasil ditambahkan.` })
      }
      setFormOpen(false)
      setEditingAccount(null)
      await loadAccounts()
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan akun.'
      setFeedback({
        type: 'error',
        text: msg.includes('p_initial_balance') || msg.includes('update_account')
          ? `${msg} — Pastikan Migrasi 18 (Edit Saldo & Hapus Akun) sudah dijalankan di Supabase SQL Editor.`
          : msg,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleArchiveToggle = (acc: Account) => {
    setArchivingAccount(acc)
  }

  const executeArchiveToggle = async () => {
    if (!archivingAccount) return
    const acc = archivingAccount
    setBusy(true)
    setFeedback(null)
    try {
      if (acc.is_archived) {
        await ledgerService.unarchiveAccount(acc.id)
        setFeedback({ type: 'success', text: `Akun "${acc.name}" diaktifkan kembali.` })
      } else {
        await ledgerService.archiveAccount(acc.id)
        setFeedback({ type: 'success', text: `Akun "${acc.name}" berhasil diarsipkan.` })
      }
      setArchivingAccount(null)
      setDeletingAccount(null)
      await loadAccounts()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal mengubah status akun.' })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async (deleteLinkedData: boolean) => {
    if (!deletingAccount) return
    setBusy(true)
    setFeedback(null)
    try {
      const res = await ledgerService.deleteAccount(deletingAccount.id, deleteLinkedData)
      const parts: string[] = []
      if (res.deleted_transactions > 0) parts.push(`${res.deleted_transactions} transaksi dihapus`)
      if (res.reverted_bill_payments > 0)
        parts.push(`${res.reverted_bill_payments} pembayaran tagihan disinkronkan`)
      if (res.reverted_debt_settlements > 0)
        parts.push(`${res.reverted_debt_settlements} pelunasan hutang/piutang disinkronkan`)

      const syncSummary = parts.length > 0 ? ` (${parts.join(', ')})` : ''
      setFeedback({
        type: 'success',
        text: `Akun "${deletingAccount.name}" berhasil dihapus permanen dan seluruh modul telah disinkronkan${syncSummary}.`,
      })
      setDeletingAccount(null)
      setDeleteUsage(null)
      await loadAccounts()
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghapus akun.'
      setFeedback({
        type: 'error',
        text: msg.includes('delete_account')
          ? `${msg} — Pastikan Migrasi 18 sudah dijalankan di Supabase SQL Editor.`
          : msg,
      })
    } finally {
      setBusy(false)
    }
  }

  const linkedTotal =
    (deleteUsage?.transactionCount || 0) +
    (deleteUsage?.billPaymentCount || 0) +
    (deleteUsage?.debtSettlementCount || 0)

  const editNetMutation = editingAccount
    ? editingAccount.current_balance - editingAccount.initial_balance
    : 0

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">
            {isMember ? 'Dompet & Akun Pribadi Saya' : 'Daftar Akun Keuangan'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isMember ? (
              <>
                Kelola rekening bank, e-wallet, dan dompet tunai pribadi Anda. Akun pribadi Anda terpisah dan tidak tercampur dengan dompet Owner maupun Admin.
              </>
            ) : (
              <>
                Kelola rekening bank, e-wallet, uang tunai, dan instrumen lainnya milik{' '}
                <strong>{activeFamily?.name}</strong>.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowArchived((prev) => !prev)}
          >
            {showArchived ? 'Sembunyikan Arsip' : 'Tampilkan Arsip'}
          </Button>
          {canCreate && (
            <Button variant="primary" size="sm" onClick={openCreateForm} className="gap-2">
              <PlusCircle className="h-4 w-4" />
              {isMember ? 'Tambah Dompet Pribadi' : 'Tambah Akun'}
            </Button>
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

      {/* Total Balance KPI Card */}
      <Card className="border-primary/20 bg-primary/[0.02]">
        <CardHeader className="pb-2">
          <CardDescription>Total Saldo Likuid ({activeAccounts.length} Akun Aktif)</CardDescription>
          <CardTitle className="text-3xl font-bold tracking-tight text-foreground">
            {formatCurrencyIDR(totalBalance)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Saldo diperbarui secara atomik melalui database RPC setiap kali pemasukan, pengeluaran,
            transfer, atau koreksi saldo dicatat.
          </p>
        </CardContent>
      </Card>

      {/* Delete Account Synchronized Confirmation Modal */}
      <Modal
        open={!!deletingAccount && canManageAccount(deletingAccount)}
        onClose={() => {
          setDeletingAccount(null)
          setDeleteUsage(null)
        }}
        disableClose={busy}
        ariaLabel="Hapus Permanen Akun"
      >
        {deletingAccount && (
          <Card className="border-destructive/50 bg-card">
            <CardHeader className="flex flex-row items-start justify-between pb-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-destructive/15 text-destructive shrink-0 mt-0.5">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base text-destructive">
                    Hapus Permanen Akun: {deletingAccount.name}
                  </CardTitle>
                  <CardDescription>
                    Saldo saat ini: <strong>{formatCurrencyIDR(deletingAccount.current_balance)}</strong>
                  </CardDescription>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeletingAccount(null)
                  setDeleteUsage(null)
                }}
                aria-label="Tutup konfirmasi hapus"
                className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {loadingUsage ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memeriksa keterkaitan akun dengan transaksi, tagihan, dan hutang...
                </div>
              ) : linkedTotal === 0 ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Akun ini belum memiliki transaksi, pembayaran tagihan, atau pelunasan
                    hutang/piutang. Menghapus akun ini aman dan akan langsung menyinkronkan Total
                    Saldo Likuid, Dashboard, Wishlist, Tagihan, dan Estimasi Kekayaan Bersih.
                  </p>
                  <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setDeletingAccount(null)
                        setDeleteUsage(null)
                      }}
                    >
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleConfirmDelete(false)}
                      className="gap-1.5"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Hapus Permanen Akun
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg border border-destructive/30 bg-muted/30 p-3.5 text-xs space-y-1.5">
                    <p className="font-semibold text-foreground">
                      Akun ini masih terhubung dengan data berikut:
                    </p>
                    <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
                      <li>
                        <strong>{deleteUsage?.transactionCount || 0}</strong> transaksi (pemasukan,
                        pengeluaran, atau transfer)
                      </li>
                      <li>
                        <strong>{deleteUsage?.billPaymentCount || 0}</strong> riwayat pembayaran
                        tagihan
                      </li>
                      <li>
                        <strong>{deleteUsage?.debtSettlementCount || 0}</strong> riwayat pelunasan
                        hutang/piutang
                      </li>
                    </ul>
                    <p className="text-muted-foreground pt-1">
                      Jika Anda memilih <strong>Hapus Permanen &amp; Sinkronkan Semua</strong>, sistem
                      akan secara atomik: menghapus transaksi terkait, mengembalikan saldo akun lawan
                      pada transfer/biaya admin, memperbarui ulang status tagihan &amp; hutang, serta
                      menyinkronkan Anggaran, Dashboard, dan Net Worth.
                    </p>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setDeletingAccount(null)
                        setDeleteUsage(null)
                      }}
                    >
                      Batal
                    </Button>
                    {!deletingAccount.is_archived && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleArchiveToggle(deletingAccount)}
                        className="gap-1.5"
                      >
                        <Archive className="h-3.5 w-3.5 text-amber-500" />
                        Arsipkan Saja (Disarankan)
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleConfirmDelete(true)}
                      className="gap-1.5"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Hapus Permanen &amp; Sinkronkan Semua
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Create / Edit Account Floating Modal */}
      <Modal
        open={formOpen && (editingAccount ? canManageAccount(editingAccount) : canCreate)}
        onClose={() => {
          setFormOpen(false)
          setEditingAccount(null)
        }}
        disableClose={busy}
        ariaLabel={editingAccount ? `Edit Akun ${editingAccount.name}` : 'Tambah Akun Keuangan Baru'}
      >
        <Card className="border-primary/40 bg-card">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                {editingAccount
                  ? `Edit Akun: ${editingAccount.name}`
                  : 'Tambah Akun Keuangan Baru'}
              </CardTitle>
              <CardDescription>
                {editingAccount
                  ? 'Anda dapat mengoreksi informasi akun serta Saldo Awal / Saldo Saat Ini jika ada kesalahan input. Semua total saldo akan otomatis tersinkronisasi.'
                  : 'Masukkan saldo awal dalam Rupiah penuh (tanpa desimal sen).'}
              </CardDescription>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setFormOpen(false)
                setEditingAccount(null)
              }}
              aria-label="Tutup form"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Nama Akun *</label>
                <input
                  type="text"
                  required
                  minLength={1}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: BCA Utama, GoPay, Dompet Tunai"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Tipe Akun *</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as AccountType)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="bank">Rekening Bank</option>
                  <option value="ewallet">E-Wallet</option>
                  <option value="cash">Uang Tunai (Cash)</option>
                  <option value="investment">Investasi</option>
                  <option value="other">Lainnya</option>
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Institusi / Penerbit (Opsional)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Contoh: Bank BCA, Mandiri, OVO, Bibit"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {/* Balance Fields */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Saldo Awal (IDR) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={initialBalanceText}
                  onChange={(e) => handleInitialBalanceChange(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Terbaca:{' '}
                  <strong>{formatCurrencyIDR(parseCurrencyInput(initialBalanceText))}</strong>
                </p>
              </div>

              {editingAccount && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Saldo Saat Ini (IDR) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={currentBalanceText}
                    onChange={(e) => handleCurrentBalanceChange(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Terbaca:{' '}
                    <strong>
                      {formatCurrencyIDR(parseSignedCurrencyInput(currentBalanceText))}
                    </strong>
                    {editNetMutation !== 0 && (
                      <span>
                        {' '}
                        (Mutasi transaksi: {editNetMutation > 0 ? '+' : ''}
                        {formatCurrencyIDR(editNetMutation)})
                      </span>
                    )}
                  </p>
                </div>
              )}

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Warna Identitas</label>
                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_COLORS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setColor(preset)}
                      className={`h-7 w-7 rounded-full border-2 transition-transform ${
                        color.toLowerCase() === preset.toLowerCase()
                          ? 'border-foreground scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: preset }}
                      aria-label={`Pilih warna ${preset}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-7 w-8 cursor-pointer rounded border border-input bg-transparent"
                  />
                </div>
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setFormOpen(false)
                    setEditingAccount(null)
                  }}
                >
                  Batal
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Menyimpan...' : editingAccount ? 'Simpan Perubahan' : 'Buat Akun'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </Modal>

      {/* Accounts Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm">Memuat daftar akun...</span>
        </div>
      ) : accounts.length === 0 ? (
        <Card className="text-center py-12 border-dashed">
          <CardContent className="space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <Wallet className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold text-lg">
                {isMember ? 'Belum Ada Dompet Pribadi' : 'Belum Ada Akun Keuangan'}
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {canCreate
                  ? 'Tambahkan rekening bank, e-wallet, atau dompet tunai pertama Anda untuk mulai mencatat transaksi.'
                  : 'Ruang ini sedang diarsipkan (mode baca saja).'}
              </p>
            </div>
            {canCreate && (
              <Button variant="primary" onClick={openCreateForm} className="gap-2">
                <PlusCircle className="h-4 w-4" />
                {isMember ? 'Tambah Dompet Pertama' : 'Tambah Akun Pertama'}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((acc) => {
            const meta = ACCOUNT_TYPE_META[acc.type] || ACCOUNT_TYPE_META.other
            const Icon = meta.icon
            const isNegative = acc.current_balance < 0
            const allowed = canManageAccount(acc)
            const ownerInfo = isFamilyMode && !isMember ? getAccountOwnerLabel(acc.created_by) : null

            return (
              <Card
                key={acc.id}
                className={`relative overflow-hidden transition-shadow hover:shadow-md ${
                  acc.is_archived ? 'opacity-65' : ''
                }`}
              >
                <div className="h-1.5 w-full" style={{ backgroundColor: acc.color }} />
                <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: acc.color }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-base truncate">{acc.name}</CardTitle>
                      <CardDescription className="text-xs truncate">
                        {acc.institution ? `${acc.institution} • ${meta.label}` : meta.label}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {ownerInfo && (
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {ownerInfo.name.split(' ')[0]} ({ownerInfo.role})
                      </Badge>
                    )}
                    {acc.is_archived && <Badge variant="secondary">Arsip</Badge>}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">Saldo Saat Ini</p>
                    <p
                      className={`text-xl font-bold tracking-tight ${
                        isNegative ? 'text-destructive' : 'text-foreground'
                      }`}
                    >
                      {formatCurrencyIDR(acc.current_balance)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs text-muted-foreground">
                    <span>Saldo awal: {formatCurrencyIDR(acc.initial_balance)}</span>

                    {allowed ? (
                      <div className="flex items-center gap-1">
                        {!acc.is_archived && (
                          <button
                            type="button"
                            onClick={() => openEditForm(acc)}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Edit Akun & Koreksi Saldo"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleArchiveToggle(acc)}
                          className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                          title={acc.is_archived ? 'Aktifkan Kembali' : 'Arsipkan Akun'}
                        >
                          {acc.is_archived ? (
                            <RotateCcw className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Archive className="h-3.5 w-3.5 text-amber-500" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openDeleteConfirm(acc)}
                          className="p-1.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                          title="Hapus Akun Permanen"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : !isFamilyArchived ? (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                        title="Admin hanya dapat melihat akun milik Owner"
                      >
                        <Lock className="h-3 w-3" />
                        Hanya Lihat
                      </span>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <ConfirmModal
        open={!!archivingAccount}
        onClose={() => setArchivingAccount(null)}
        onConfirm={executeArchiveToggle}
        title={archivingAccount?.is_archived ? 'Aktifkan Kembali Akun?' : 'Arsipkan Akun?'}
        description={
          archivingAccount ? (
            <>
              Yakin ingin{' '}
              {archivingAccount.is_archived ? 'mengaktifkan kembali' : 'mengarsipkan'} akun{' '}
              <strong>{archivingAccount.name}</strong>?
            </>
          ) : null
        }
        confirmLabel={archivingAccount?.is_archived ? 'Ya, Aktifkan' : 'Ya, Arsipkan'}
        cancelLabel="Batal"
        variant="warning"
        busy={busy}
        busyLabel="Memproses..."
      />
    </div>
  )
}
