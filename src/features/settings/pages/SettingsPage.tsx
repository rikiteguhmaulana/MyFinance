import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import { backupService } from '@/services/backup.service'
import {
  parseAndValidateBackupFile,
  RESTORE_CONFIRMATION_KEYWORD,
  type MyFinanceBackupEnvelope,
} from '@/lib/backup/schema'
import { formatDateID } from '@/lib/formatters/date'
import {
  Settings,
  Shield,
  ShieldCheck,
  HardDriveDownload,
  HardDriveUpload,
  CheckCircle,
  User,
  Users,
  LogOut,
  Save,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Mail,
  FileJson,
  Loader2,
  Lock,
  X,
} from 'lucide-react'

export function SettingsPage() {
  const navigate = useNavigate()
  const { user, profile, updateProfile, signOut } = useAuth()
  const { activeFamily, activeRole, members, categories, pendingInvitations, refreshFamilies } = useFamily()

  const [fullName, setFullName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [logoutModalOpen, setLogoutModalOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Backup & Restore state (Phase 8)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [restoreModalOpen, setRestoreModalOpen] = useState(false)
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null)
  const [validatingFile, setValidatingFile] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [validatedBackup, setValidatedBackup] = useState<MyFinanceBackupEnvelope | null>(null)
  const [confirmKeyword, setConfirmKeyword] = useState('')
  const [restoring, setRestoring] = useState(false)

  const isOwner = activeRole === 'owner'
  const isFamilyMode = activeFamily?.workspace_mode === 'family'
  const isArchived = activeFamily?.lifecycle_status === 'archived'

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '')
      setAvatarUrl(profile.avatar_url || '')
    }
  }, [profile])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    setSaveSuccess(null)
    try {
      await updateProfile(fullName, avatarUrl || null)
      setSaveSuccess('Profil Anda berhasil diperbarui.')
    } catch (err: any) {
      setSaveError(err?.message || 'Gagal memperbarui profil.')
    } finally {
      setSaving(false)
    }
  }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await signOut()
      setLogoutModalOpen(false)
      navigate('/login', { replace: true })
    } catch (err) {
      console.error('Failed to logout:', err)
    } finally {
      setLoggingOut(false)
    }
  }

  const handleDownloadBackup = async () => {
    if (!activeFamily || !isOwner) return
    setBackupBusy(true)
    setBackupFeedback(null)
    try {
      const exporterName = profile?.full_name || user?.email || 'Owner'
      const envelope = await backupService.exportWorkspaceBackup(activeFamily.id, exporterName)
      const filename = backupService.downloadBackupFile(envelope)
      const totalRecords = Object.values(envelope.counts).reduce((sum, n) => sum + n, 0)
      setBackupFeedback({
        type: 'success',
        text: `Backup "${filename}" berhasil diunduh (${totalRecords} total baris data • SHA-256: ${envelope.checksum_sha256.slice(0, 12)}...).`,
      })
    } catch (err: any) {
      const msg = err?.message || 'Gagal membuat cadangan data.'
      setBackupFeedback({
        type: 'error',
        text:
          msg.includes('export_family_backup') || msg.includes('schema cache')
            ? 'Fungsi backup belum tersedia di Supabase. Jalankan file migrasi 23 (20261201000023_backup_and_atomic_restore_rpc.sql) di SQL Editor Supabase terlebih dahulu.'
            : msg,
      })
    } finally {
      setBackupBusy(false)
    }
  }

  const openRestoreModal = () => {
    setRestoreFileName(null)
    setValidationError(null)
    setValidatedBackup(null)
    setConfirmKeyword('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    setRestoreModalOpen(true)
  }

  const closeRestoreModal = () => {
    if (restoring) return
    setRestoreModalOpen(false)
  }

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setValidationError(null)
    setValidatedBackup(null)
    setConfirmKeyword('')

    if (!file) {
      setRestoreFileName(null)
      return
    }

    setRestoreFileName(file.name)
    setValidatingFile(true)
    try {
      const text = await file.text()
      const result = await parseAndValidateBackupFile(text)
      if (!result.valid) {
        setValidationError(result.error)
      } else {
        setValidatedBackup(result.backup)
      }
    } catch {
      setValidationError('Gagal membaca file backup. Pastikan file dapat diakses dan berformat .json.')
    } finally {
      setValidatingFile(false)
    }
  }

  const handleExecuteRestore = async () => {
    if (!activeFamily || !validatedBackup || !isOwner) return
    if (confirmKeyword.trim().toUpperCase() !== RESTORE_CONFIRMATION_KEYWORD) return

    setRestoring(true)
    setValidationError(null)
    setBackupFeedback(null)
    try {
      const res = await backupService.restoreWorkspaceBackup(activeFamily.id, validatedBackup)
      await refreshFamilies()
      setRestoreModalOpen(false)
      setValidatedBackup(null)
      setConfirmKeyword('')
      setBackupFeedback({
        type: 'success',
        text: `Pemulihan data atomik selesai! Dipulihkan: ${res.counts.accounts} akun, ${res.counts.transactions} transaksi, ${res.counts.categories} kategori, ${res.counts.budgets} anggaran, ${res.counts.bills} tagihan, ${res.counts.debts} hutang/piutang, dan ${res.counts.savings_goals} target tabungan.`,
      })
    } catch (err: any) {
      const msg = err?.message || 'Gagal memulihkan data.'
      setValidationError(
        msg.includes('restore_family_backup') || msg.includes('schema cache')
          ? 'Fungsi restore belum tersedia di Supabase. Jalankan file migrasi 23 (20261201000023_backup_and_atomic_restore_rpc.sql) di SQL Editor Supabase terlebih dahulu.'
          : `Pemulihan dibatalkan secara atomik (data lama tetap utuh): ${msg}`
      )
    } finally {
      setRestoring(false)
    }
  }

  const providerLabel = user?.app_metadata?.provider === 'google' ? 'Google OAuth (PKCE)' : 'Email & Password'
  const initials = (profile?.full_name || user?.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Profil &amp; Pengaturan Akun</h2>
          <p className="text-sm text-muted-foreground">
            Kelola identitas akun, tampilan aplikasi, akses ruang keluarga, dan keamanan.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={loggingOut}
          onClick={() => setLogoutModalOpen(true)}
          className="gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive self-start sm:self-auto"
        >
          <LogOut className="h-4 w-4" />
          <span>{loggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Account & Profile Card */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <User className="h-4 w-4 text-primary" />
              Profil Akun Aktif
            </CardTitle>
            <CardDescription>
              Informasi akun yang sedang masuk saat ini. Perubahan nama dan avatar tersimpan langsung di database Supabase.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Active Identity Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl border border-border bg-muted/30">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.full_name}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="h-14 w-14 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-lg shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-base font-bold text-foreground truncate">
                    {profile?.full_name || 'Pengguna'}
                  </p>
                  {activeRole && (
                    <Badge variant="outline" className="capitalize">
                      {activeRole}
                    </Badge>
                  )}
                  <Badge variant="secondary">{providerLabel}</Badge>
                </div>
                <p className="text-sm text-muted-foreground flex items-center gap-1.5 truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{user?.email}</span>
                </p>
                <p className="text-[11px] text-muted-foreground font-mono">
                  User ID: {user?.id}
                </p>
              </div>
            </div>

            {saveError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-sm text-destructive flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {saveSuccess && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{saveSuccess}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground" htmlFor="profile-fullname">
                  Nama Lengkap
                </label>
                <input
                  id="profile-fullname"
                  type="text"
                  required
                  minLength={1}
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground" htmlFor="profile-avatar">
                  URL Foto Profil (Opsional)
                </label>
                <input
                  id="profile-avatar"
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" disabled={saving} className="gap-2">
                  <Save className="h-4 w-4" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan Profil'}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Family Quick Link Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              Ruang Keluarga Aktif
            </CardTitle>
            <CardDescription>
              Kelola anggota, undangan, peran, arsip keluarga, dan kategori transaksi.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between py-1 border-b border-border/50">
                <span className="text-muted-foreground">Keluarga Aktif</span>
                <span className="font-semibold truncate max-w-[180px]">{activeFamily?.name || '-'}</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-border/50">
                <span className="text-muted-foreground">Peran Anda</span>
                <Badge variant="outline" className="capitalize">{activeRole || '-'}</Badge>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-border/50">
                <span className="text-muted-foreground">Anggota &amp; Kategori</span>
                <span className="font-semibold">{members.length} anggota • {categories.length} kategori</span>
              </div>
              {pendingInvitations.length > 0 && (
                <div className="flex items-center justify-between py-1">
                  <span className="text-muted-foreground">Undangan Masuk</span>
                  <Badge variant="success">{pendingInvitations.length} menunggu</Badge>
                </div>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => navigate('/settings/family')}
              className="w-full justify-between"
            >
              <span>Buka Pengaturan Keluarga</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>

        {/* Appearance & Security Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" />
              Tampilan &amp; Keamanan
            </CardTitle>
            <CardDescription>
              Preferensi tema tersinkronisasi otomatis ke akun Anda.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border/50">
              <div>
                <p className="text-sm font-medium">Tema Antarmuka</p>
                <p className="text-xs text-muted-foreground">Terang, Gelap, atau Sistem</p>
              </div>
              <ThemeToggle />
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between py-0.5">
                <span className="text-muted-foreground">Versi Aplikasi</span>
                <Badge variant="success">v1.0.0</Badge>
              </div>
              <div className="flex items-center justify-between py-0.5">
                <span className="text-muted-foreground">Mata Uang &amp; Zona Waktu</span>
                <span className="font-medium">IDR • Asia/Jakarta</span>
              </div>
              <div className="flex items-center justify-between py-0.5">
                <span className="text-muted-foreground flex items-center gap-1">
                  <Shield className="h-3.5 w-3.5 text-primary" /> Row Level Security
                </span>
                <span className="text-emerald-500 font-medium flex items-center gap-1">
                  <CheckCircle className="h-3.5 w-3.5" /> Enforced
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Backup & Restore Policy (Phase 8) */}
        <Card className="md:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2">
                <HardDriveDownload className="h-4 w-4 text-primary" />
                Cadangan &amp; Pemulihan Data (Backup &amp; Restore)
              </CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="text-[10px]">
                  SHA-256 Verified
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  Atomic Full Replace
                </Badge>
              </div>
            </div>
            <CardDescription>
              Unduh cadangan lengkap seluruh data keuangan{' '}
              <strong>{activeFamily?.name || 'ruang aktif'}</strong> dalam format JSON bertanda tangan checksum SHA-256, atau pulihkan kembali secara atomik kapan saja.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {backupFeedback && (
              <div
                className={`p-3.5 rounded-xl border text-sm flex items-start justify-between gap-3 ${
                  backupFeedback.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-destructive/10 border-destructive/30 text-destructive'
                }`}
              >
                <div className="flex items-start gap-2">
                  {backupFeedback.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <span>{backupFeedback.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBackupFeedback(null)}
                  aria-label="Tutup pesan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="rounded-lg bg-muted/40 p-4 text-xs text-muted-foreground leading-relaxed space-y-1.5">
              <p className="font-semibold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Ketentuan Keamanan Backup &amp; Restore v1.0:
              </p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>
                  Mencakup 10 modul data: Kategori, Akun/Dompet, Transaksi &amp; Transfer, Anggaran, Target Tabungan &amp; Alokasi, Tagihan &amp; Pembayaran, serta Hutang/Piutang &amp; Pelunasan.
                </li>
                <li>
                  Validasi skema Zod penuh dan verifikasi <strong>Checksum SHA-256</strong> sebelum pemulihan dieksekusi (file yang diubah/rusak otomatis ditolak).
                </li>
                <li>
                  Operasi Restore berjalan <strong>atomik</strong> (1 transaksi database) dengan konfirmasi teks eksplisit <code>{RESTORE_CONFIRMATION_KEYWORD}</code>. Daftar anggota dan akun login tidak ikut terhapus.
                </li>
              </ul>
            </div>

            {!isOwner ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground flex items-center gap-2.5">
                <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
                <span>
                  Fitur Cadangan &amp; Pemulihan Penuh hanya tersedia untuk <strong>Owner</strong>{' '}
                  {isFamilyMode ? 'Ruang Keluarga' : 'ruang ini'} guna menjaga keamanan data seluruh anggota.
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="primary"
                  disabled={backupBusy || !activeFamily}
                  onClick={handleDownloadBackup}
                  className="gap-2"
                >
                  {backupBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <HardDriveDownload className="h-4 w-4" />
                  )}
                  {backupBusy ? 'Menyiapkan Backup...' : 'Unduh Backup JSON'}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={backupBusy || !activeFamily || isArchived}
                  onClick={openRestoreModal}
                  title={
                    isArchived
                      ? 'Aktifkan kembali ruang dari mode Arsip sebelum memulihkan data'
                      : undefined
                  }
                  className="gap-2 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                >
                  <HardDriveUpload className="h-4 w-4" />
                  Pulihkan Data (Restore JSON)
                </Button>

                {isArchived && (
                  <span className="text-xs text-amber-600 dark:text-amber-400">
                    Ruang berstatus Arsip — hanya Unduh Backup yang aktif.
                  </span>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Restore Verification & Atomic Execution Modal */}
      <Modal
        open={restoreModalOpen && isOwner && !isArchived}
        onClose={closeRestoreModal}
        disableClose={restoring}
        maxWidthClassName="max-w-xl"
        ariaLabel="Pulihkan Data dari File Backup JSON"
      >
        <Card className="border-amber-500/40 bg-card">
          <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                <HardDriveUpload className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base">Pulihkan Data (Manual Full Replace)</CardTitle>
                <CardDescription>
                  Target pemulihan: <strong className="text-foreground">{activeFamily?.name}</strong>
                </CardDescription>
              </div>
            </div>
            <button
              type="button"
              disabled={restoring}
              onClick={closeRestoreModal}
              aria-label="Tutup modal pemulihan"
              className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Step 1: Select Backup File */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                1. Pilih File Backup MyFinance (.json)
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  disabled={restoring || validatingFile}
                  onChange={handleBackupFileSelected}
                  className="block w-full text-xs text-muted-foreground file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:border-border file:text-xs file:font-semibold file:bg-muted file:text-foreground hover:file:bg-muted/80 cursor-pointer"
                />
              </div>
              {validatingFile && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  Memvalidasi skema dan memeriksa checksum SHA-256...
                </p>
              )}
            </div>

            {/* Validation / Restore Error */}
            {validationError && (
              <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Step 2: Verified Backup Preview */}
            {validatedBackup && (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Skema Valid &amp; Checksum SHA-256 Cocok
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {validatedBackup.checksum_sha256.slice(0, 16)}...
                    </span>
                  </div>

                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <p className="flex items-center gap-1.5">
                      <FileJson className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span>
                        File: <strong className="text-foreground">{restoreFileName}</strong>
                      </span>
                    </p>
                    <p>
                      Asal Ruang: <strong className="text-foreground">{validatedBackup.workspace.name}</strong> •
                      Diekspor: <strong className="text-foreground">{formatDateID(validatedBackup.exported_at)}</strong> oleh{' '}
                      <strong className="text-foreground">{validatedBackup.exported_by}</strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-emerald-500/20 text-[11px]">
                    {[
                      { label: 'Akun', val: validatedBackup.counts.accounts },
                      { label: 'Transaksi', val: validatedBackup.counts.transactions },
                      { label: 'Kategori', val: validatedBackup.counts.categories },
                      { label: 'Anggaran', val: validatedBackup.counts.budgets },
                      { label: 'Tagihan', val: validatedBackup.counts.bills },
                      { label: 'Bayar Tghn', val: validatedBackup.counts.bill_payments },
                      { label: 'Hutang/Ptg', val: validatedBackup.counts.debts },
                      { label: 'Pelunasan', val: validatedBackup.counts.debt_settlements },
                      { label: 'Wishlist', val: validatedBackup.counts.savings_goals },
                      { label: 'Alokasi', val: validatedBackup.counts.goal_allocations },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-lg bg-background/70 border border-border/60 px-2 py-1.5 text-center"
                      >
                        <p className="text-[10px] text-muted-foreground">{item.label}</p>
                        <p className="font-mono font-bold text-foreground">{item.val}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {validatedBackup.workspace.id !== activeFamily?.id && (
                  <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Backup ini berasal dari ruang <strong>{validatedBackup.workspace.name}</strong>. Seluruh data akan dipetakan secara aman ke ruang aktif{' '}
                      <strong>{activeFamily?.name}</strong>.
                    </span>
                  </div>
                )}

                {/* Step 3: Explicit Destructive Confirmation */}
                <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-destructive">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <p>
                      <strong>Peringatan Full Replace:</strong> Seluruh data keuangan saat ini di{' '}
                      <strong>{activeFamily?.name}</strong> akan diganti sepenuhnya dengan isi file backup ini dalam 1 transaksi atomik. Disarankan mengunduh backup terbaru terlebih dahulu sebelum melanjutkan.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="restore-confirm-input" className="text-xs font-semibold text-foreground block">
                      Ketik <code className="px-1.5 py-0.5 rounded bg-destructive/15 text-destructive font-mono">{RESTORE_CONFIRMATION_KEYWORD}</code> untuk mengonfirmasi:
                    </label>
                    <input
                      id="restore-confirm-input"
                      type="text"
                      disabled={restoring}
                      value={confirmKeyword}
                      onChange={(e) => setConfirmKeyword(e.target.value)}
                      placeholder={RESTORE_CONFIRMATION_KEYWORD}
                      autoComplete="off"
                      className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-destructive/40 bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-destructive"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={restoring}
                onClick={closeRestoreModal}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={
                  restoring ||
                  !validatedBackup ||
                  confirmKeyword.trim().toUpperCase() !== RESTORE_CONFIRMATION_KEYWORD
                }
                onClick={handleExecuteRestore}
                className="gap-1.5"
              >
                {restoring ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <HardDriveUpload className="h-3.5 w-3.5" />
                )}
                {restoring ? 'Memulihkan Data...' : 'Eksekusi Pemulihan Atomik'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </Modal>
      {/* Logout Confirmation Modal (Ya / Tidak) */}
      <ConfirmModal
        open={logoutModalOpen}
        onClose={() => setLogoutModalOpen(false)}
        onConfirm={handleLogout}
        title="Keluar dari Akun?"
        description={`Apakah Anda yakin ingin keluar dari akun ${user?.email || 'Anda'}?`}
        confirmLabel="Ya, Keluar"
        cancelLabel="Tidak"
        variant="destructive"
        busy={loggingOut}
        busyLabel="Sedang Keluar..."
      />
    </div>
  )
}
